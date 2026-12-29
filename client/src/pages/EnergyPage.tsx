import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  FileSpreadsheet,
  Link2,
  Plus,
  RefreshCw,
  Sliders,
  Trash2,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  EnergyAnalytics,
  EnergyApiConfig,
  EnergyLoadCurve,
  EnergyTariff,
  LoadCurvePoint,
  TariffHistoryEntry,
  ToastAction,
} from '../types';

interface EnergyPageProps {
  onToast: (msg: string, action?: ToastAction) => void;
}

type EnergySubTab = 'curve' | 'profitability' | 'market' | 'tariffs';

const HC_PRESETS = [
  { label: '22h00 – 06h00 (standard)', value: '22:00-06:00' },
  { label: '22h30 – 06h30', value: '22:30-06:30' },
  { label: '23h00 – 07h00', value: '23:00-07:00' },
  { label: '23h30 – 07h30', value: '23:30-07:30' },
  { label: 'Méridiennes (00h30–06h30 + 12h30–14h30)', value: '00:30-06:30,12:30-14:30' },
];

const KVA_OPTIONS = [3, 6, 9, 12];

const MONTH_FR = [
  'Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin',
  'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.',
];

function formatShortFrDate(iso: string | null): string {
  if (!iso) return '—';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0].slice(2)}`;
}

function formatFullFrDate(iso: string | null): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNames = ['Dim.', 'Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.'];
  return `${dayNames[dt.getUTCDay()]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

function formatMonthFr(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return ym;
  return `${MONTH_FR[m - 1]} ${y}`;
}

function formatEur(val: number, decimals = 2): string {
  return `${val.toLocaleString('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} €`;
}

function formatSignedEur(val: number, decimals = 2): string {
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toLocaleString('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} €`;
}

function formatSyncTimestamp(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// ==================== EXPLICIT SVG LOAD CURVE (30-MIN) ====================
function ExplicitLoadCurveChart({
  curve,
  subscribedKva,
  selectedIdx,
  onSelectIdx,
}: {
  curve: EnergyLoadCurve;
  subscribedKva: number;
  selectedIdx: number | null;
  onSelectIdx: (idx: number | null) => void;
}) {
  const pts = curve.points;
  const W = 820;
  const H = 250;
  const padL = 46;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxKwData = Math.max(0.5, ...pts.map((p) => p.powerKw));
  const rawMax = Math.max(maxKwData * 1.12, 1.0);
  const yStep = rawMax <= 2 ? 0.5 : rawMax <= 5 ? 1 : 2;
  const yMax = Math.ceil(rawMax / yStep) * yStep;
  const yTicks: number[] = [];
  for (let v = 0; v <= yMax + 0.001; v += yStep) yTicks.push(Number(v.toFixed(2)));

  const xOf = (i: number) =>
    pts.length <= 1 ? padL : padL + (i / (pts.length - 1)) * plotW;
  const yOf = (kw: number) => padT + plotH - Math.min(1, Math.max(0, kw / yMax)) * plotH;

  // Build HC background bands
  const hcBands: Array<{ startIdx: number; endIdx: number }> = [];
  let bandStart: number | null = null;
  pts.forEach((p, idx) => {
    if (p.isHc && bandStart === null) bandStart = idx;
    if (!p.isHc && bandStart !== null) {
      hcBands.push({ startIdx: bandStart, endIdx: idx });
      bandStart = null;
    }
  });
  if (bandStart !== null) hcBands.push({ startIdx: bandStart, endIdx: pts.length - 1 });

  const polyPoints = pts.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.powerKw).toFixed(1)}`).join(' ');
  const areaPath =
    pts.length > 1
      ? `M ${xOf(0).toFixed(1)},${(padT + plotH).toFixed(1)} ` +
        pts.map((p, i) => `L ${xOf(i).toFixed(1)},${yOf(p.powerKw).toFixed(1)}`).join(' ') +
        ` L ${xOf(pts.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)} Z`
      : '';

  const p10Kw = curve.stats.p10PowerW / 1000;
  const peakIdx = pts.reduce(
    (best, p, i) => (p.powerW > (pts[best]?.powerW ?? -1) ? i : best),
    0
  );

  // X-axis ticks
  const xTicks: Array<{ idx: number; label: string }> = [];
  if (curve.spanDays === 1) {
    pts.forEach((p, i) => {
      if (p.minute === 0 && p.hour % 3 === 0) {
        xTicks.push({ idx: i, label: `${String(p.hour).padStart(2, '0')}h` });
      }
    });
  } else {
    let lastDate = '';
    pts.forEach((p, i) => {
      if (p.date !== lastDate) {
        lastDate = p.date;
        xTicks.push({ idx: i, label: formatShortFrDate(p.date).slice(0, 5) });
      }
    });
  }

  const activePoint: LoadCurvePoint | null =
    selectedIdx !== null && pts[selectedIdx] ? pts[selectedIdx] : pts[peakIdx] || null;
  const activeIdx = selectedIdx !== null && pts[selectedIdx] ? selectedIdx : peakIdx;

  return (
    <div className="space-y-2.5">
      {/* Precision Readout Bar */}
      {activePoint && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#F7F5F1] border border-[#E6E1D9] text-xs tabular-nums">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[#1F2421]">
            <span className="font-semibold">
              {selectedIdx !== null ? 'Point sélectionné' : 'Pic de la période'} :{' '}
              {formatShortFrDate(activePoint.date)}{' '}
              {String(activePoint.hour).padStart(2, '0')}h
              {String(activePoint.minute).padStart(2, '0')}
            </span>
            <span className="font-bold text-[#1F5B43]">
              {activePoint.powerKw.toFixed(2)} kW ({activePoint.powerW} W)
            </span>
            <span className="text-[#525B55]">{activePoint.kwh.toFixed(3)} kWh</span>
            <span className="text-[#525B55]">
              {activePoint.isHc ? 'HC' : 'HP'}
              {activePoint.isWeekend ? ' · WE' : ''}
              {' · '}Tempo{' '}
              {activePoint.tempoColor === 'RED'
                ? 'Rouge'
                : activePoint.tempoColor === 'WHITE'
                  ? 'Blanc'
                  : 'Bleu'}
            </span>
          </div>
          <span className="text-[#525B55]">
            Coût tranche : <strong className="text-[#1F2421]">{formatEur(activePoint.estCostEur)}</strong>
          </span>
        </div>
      )}

      {/* SVG Plot */}
      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full min-w-[540px] h-auto select-none"
          role="img"
          aria-label="Courbe de charge électrique en kilowatts"
        >
          {/* HC shaded bands */}
          {hcBands.map((b, i) => {
            const x1 = xOf(b.startIdx);
            const x2 = xOf(b.endIdx);
            return (
              <rect
                key={i}
                x={x1}
                y={padT}
                width={Math.max(1, x2 - x1)}
                height={plotH}
                fill="#EDF4F0"
              />
            );
          })}

          {/* Horizontal Y gridlines & labels */}
          {yTicks.map((val) => {
            const y = yOf(val);
            return (
              <g key={val}>
                <line
                  x1={padL}
                  x2={W - padR}
                  y1={y}
                  y2={y}
                  stroke={val === 0 ? '#CFC9BF' : '#EDE9E2'}
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fontSize="10"
                  fill="#6B746E"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {val.toFixed(1)} kW
                </text>
              </g>
            );
          })}

          {/* Base load P10 dashed line */}
          {p10Kw > 0.02 && p10Kw < yMax && (
            <g>
              <line
                x1={padL}
                x2={W - padR}
                y1={yOf(p10Kw)}
                y2={yOf(p10Kw)}
                stroke="#335C81"
                strokeDasharray="4 4"
                strokeWidth={1}
                opacity={0.7}
              />
              <text
                x={W - padR - 2}
                y={yOf(p10Kw) - 4}
                textAnchor="end"
                fontSize="9"
                fill="#335C81"
              >
                Talon P10 ({curve.stats.p10PowerW} W)
              </text>
            </g>
          )}

          {/* Subscribed power line if visible within chart scale */}
          {subscribedKva > 0 && subscribedKva <= yMax && (
            <g>
              <line
                x1={padL}
                x2={W - padR}
                y1={yOf(subscribedKva)}
                y2={yOf(subscribedKva)}
                stroke="#B23A3A"
                strokeDasharray="5 3"
                strokeWidth={1}
                opacity={0.7}
              />
              <text
                x={W - padR - 2}
                y={yOf(subscribedKva) + 11}
                textAnchor="end"
                fontSize="9"
                fill="#B23A3A"
              >
                Palier {subscribedKva} kVA
              </text>
            </g>
          )}

          {/* Area fill & crisp load curve */}
          {areaPath && <path d={areaPath} fill="rgba(31, 91, 67, 0.10)" />}
          {pts.length > 1 && (
            <polyline
              points={polyPoints}
              fill="none"
              stroke="#1F5B43"
              strokeWidth={curve.spanDays === 7 ? 1.4 : 2}
              strokeLinejoin="round"
            />
          )}

          {/* Selected vertical hairline & marker */}
          {activePoint && (
            <g>
              <line
                x1={xOf(activeIdx)}
                x2={xOf(activeIdx)}
                y1={padT}
                y2={padT + plotH}
                stroke="#181C19"
                strokeWidth={1}
                strokeDasharray="2 2"
                opacity={0.45}
              />
              <circle
                cx={xOf(activeIdx)}
                cy={yOf(activePoint.powerKw)}
                r={4}
                fill="#1F5B43"
                stroke="#FFFFFF"
                strokeWidth={1.5}
              />
            </g>
          )}

          {/* X-axis ticks */}
          {xTicks.map((tk) => (
            <g key={`${tk.idx}-${tk.label}`}>
              <line
                x1={xOf(tk.idx)}
                x2={xOf(tk.idx)}
                y1={padT + plotH}
                y2={padT + plotH + 4}
                stroke="#B8B1A6"
              />
              <text
                x={xOf(tk.idx)}
                y={H - 8}
                textAnchor="middle"
                fontSize="10"
                fill="#5D6660"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {tk.label}
              </text>
            </g>
          ))}

          {/* Interactive hit targets */}
          {pts.map((_, i) => {
            const stepW = pts.length > 1 ? plotW / (pts.length - 1) : plotW;
            const x = Math.max(padL, xOf(i) - stepW / 2);
            return (
              <rect
                key={i}
                x={x}
                y={padT}
                width={Math.max(2, stepW)}
                height={plotH}
                fill="transparent"
                className="cursor-crosshair"
                onMouseEnter={() => onSelectIdx(i)}
                onClick={() => onSelectIdx(selectedIdx === i ? null : i)}
              />
            );
          })}
        </svg>
      </div>

      {/* Subtle legend */}
      <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#5D6660]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-0.5 bg-[#1F5B43] inline-block" /> Puissance moyenne 30 min (kW)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-2.5 bg-[#EDF4F0] border border-[#CFE0D6] inline-block" /> Tranches Heures Creuses
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 border-t border-dashed border-[#335C81] inline-block" /> Talon P10
        </span>
      </div>
    </div>
  );
}

// ==================== HOURLY AVERAGE PROFILE SVG CHART ====================
function HourlyProfileChart({
  hourlyProfile,
}: {
  hourlyProfile: EnergyAnalytics['hourlyProfile'];
}) {
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);
  if (hourlyProfile.length === 0) return null;

  const W = 520;
  const H = 178;
  const padL = 44;
  const padR = 10;
  const padT = 14;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxW = Math.max(200, ...hourlyProfile.map((h) => h.avgPowerW));
  const stepW = maxW <= 500 ? 100 : maxW <= 1200 ? 250 : maxW <= 2500 ? 500 : 1000;
  const yMax = Math.ceil((maxW * 1.1) / stepW) * stepW;
  const yTicks: number[] = [];
  for (let v = 0; v <= yMax; v += stepW) yTicks.push(v);

  const slotW = plotW / 24;
  const barW = Math.max(6, slotW - 4);
  const yOf = (w: number) => padT + plotH - Math.min(1, Math.max(0, w / yMax)) * plotH;

  const peakItem = hourlyProfile.reduce(
    (best, h) => (h.avgPowerW > best.avgPowerW ? h : best),
    hourlyProfile[0]
  );
  const active =
    hoveredHour !== null
      ? hourlyProfile.find((h) => h.hour === hoveredHour) || peakItem
      : peakItem;

  return (
    <div className="space-y-2">
      {active && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#F7F5F1] border border-[#E6E1D9] text-[11px] tabular-nums">
          <span className="font-semibold text-[#181C19]">
            {hoveredHour !== null ? 'Tranche' : 'Heure la plus chargée'} :{' '}
            {String(active.hour).padStart(2, '0')}h–{String((active.hour + 1) % 24).padStart(2, '0')}h (
            {active.isHc ? 'HC' : 'HP'})
          </span>
          <span className="text-[#4E5751]">
            Moy. <strong className="text-[#181C19]">{active.avgPowerW} W</strong> · Pic{' '}
            <strong className="text-[#181C19]">{active.maxPowerW} W</strong>
          </span>
        </div>
      )}

      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[380px] h-auto select-none">
          {yTicks.map((v) => {
            const y = yOf(v);
            return (
              <g key={v}>
                <line
                  x1={padL}
                  x2={W - padR}
                  y1={y}
                  y2={y}
                  stroke={v === 0 ? '#CFC9BF' : '#EFECE6'}
                  strokeWidth={1}
                />
                <text
                  x={padL - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9"
                  fill="#6B746E"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${v}`}
                </text>
              </g>
            );
          })}

          {hourlyProfile.map((h) => {
            const x = padL + h.hour * slotW + (slotW - barW) / 2;
            const y = yOf(h.avgPowerW);
            const barH = Math.max(1, padT + plotH - y);
            const isSel = hoveredHour === h.hour;
            return (
              <g
                key={h.hour}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredHour(h.hour)}
                onMouseLeave={() => setHoveredHour(null)}
                onClick={() => setHoveredHour(isSel ? null : h.hour)}
              >
                <rect
                  x={padL + h.hour * slotW}
                  y={padT}
                  width={slotW}
                  height={plotH}
                  fill={isSel ? 'rgba(24,28,25,0.04)' : 'transparent'}
                />
                <rect
                  x={x}
                  y={y}
                  width={barW}
                  height={barH}
                  rx={1.5}
                  fill={h.isHc ? '#1F5B43' : '#8F9C94'}
                  opacity={hoveredHour === null || isSel ? 1 : 0.65}
                />
                {h.hour % 2 === 0 && (
                  <text
                    x={padL + h.hour * slotW + slotW / 2}
                    y={H - 8}
                    textAnchor="middle"
                    fontSize="9"
                    fill="#5D6660"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {String(h.hour).padStart(2, '0')}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

// ==================== HISTORICAL TARIFF EVOLUTION SVG CHART ====================
function TariffHistoryChart({ history }: { history: TariffHistoryEntry[] }) {
  if (history.length < 2) return null;
  const W = 740;
  const H = 220;
  const padL = 54;
  const padR = 20;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const series = [
    { key: 'baseKwh' as const, label: 'TRV Base', color: '#181C19', dash: '' },
    { key: 'zenOnlineBase' as const, label: 'Zen Online Base', color: '#1F5B43', dash: '' },
    { key: 'zenFixeBase' as const, label: 'Zen Fixe Base', color: '#B23A3A', dash: '5 3' },
    { key: 'hcKwh' as const, label: 'TRV HC', color: '#335C81', dash: '' },
    { key: 'tempoBlueHp' as const, label: 'Tempo Bleu HP', color: '#6E7F91', dash: '3 3' },
  ];

  const yMin = 0.12;
  const yMax = 0.27;
  const yTicks = [0.12, 0.15, 0.18, 0.21, 0.24, 0.27];
  const xOf = (i: number) => padL + (i / (history.length - 1)) * plotW;
  const yOf = (val: number) => padT + plotH - ((val - yMin) / (yMax - yMin)) * plotH;

  return (
    <div className="space-y-3">
      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[500px] h-auto">
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={padL} x2={W - padR} y1={yOf(v)} y2={yOf(v)} stroke="#EDE9E2" strokeWidth={1} />
              <text
                x={padL - 8}
                y={yOf(v) + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="#6B746E"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {v.toFixed(2)} €
              </text>
            </g>
          ))}

          {history.map((h, i) => (
            <g key={h.id}>
              <line x1={xOf(i)} x2={xOf(i)} y1={padT} y2={padT + plotH} stroke="#F3F0EA" />
              <text
                x={xOf(i)}
                y={H - 8}
                textAnchor="middle"
                fontSize="10"
                fill="#4E5751"
                fontWeight="600"
              >
                {h.label}
              </text>
            </g>
          ))}

          {series.map((s) => (
            <g key={s.key}>
              <polyline
                points={history.map((h, i) => `${xOf(i).toFixed(1)},${yOf(h[s.key]).toFixed(1)}`).join(' ')}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeDasharray={s.dash || undefined}
              />
              {history.map((h, i) => (
                <circle
                  key={h.id}
                  cx={xOf(i)}
                  cy={yOf(h[s.key])}
                  r={3}
                  fill={s.color}
                  stroke="#FFFFFF"
                  strokeWidth={1}
                />
              ))}
            </g>
          ))}
        </svg>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[#4E5751]">
        {series.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span
              className="w-4 border-t-2 inline-block"
              style={{ borderColor: s.color, borderStyle: s.dash ? 'dashed' : 'solid' }}
            />
            {s.label}
          </span>
        ))}
      </div>
    </div>
  );
}

// ==================== MAIN PAGE ====================
export function EnergyPage({ onToast }: EnergyPageProps) {
  const [subTab, setSubTab] = useState<EnergySubTab>('curve');
  const [analytics, setAnalytics] = useState<EnergyAnalytics | null>(null);
  const [loadCurve, setLoadCurve] = useState<EnergyLoadCurve | null>(null);
  const [tariffs, setTariffs] = useState<EnergyTariff[]>([]);
  const [apiConfig, setApiConfig] = useState<EnergyApiConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Explicit load curve controls
  const [curveDate, setCurveDate] = useState<string>('');
  const [curveSpan, setCurveSpan] = useState<1 | 7>(1);
  const [selectedCurveIdx, setSelectedCurveIdx] = useState<number | null>(null);

  // Analytical parameters
  const [pricingMode, setPricingMode] = useState<'current' | 'historical'>('current');
  const [hcRanges, setHcRanges] = useState('22:00-06:00');
  const [powerKva, setPowerKva] = useState<number>(6);
  const [bonusDay, setBonusDay] = useState<number>(3);
  const [shiftPct, setShiftPct] = useState<number>(0);
  const [redReductionPct, setRedReductionPct] = useState<number>(0);
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  // Profitability focus offer (for month-by-month comparison vs current contract)
  const [compareOfferId, setCompareOfferId] = useState<number | null>(null);
  const [expandedOfferIds, setExpandedOfferIds] = useState<Record<number, boolean>>({});
  const [showAllOffers, setShowAllOffers] = useState(false);

  // Drawers
  const [showDataPanel, setShowDataPanel] = useState(false);
  const [drawerMode, setDrawerMode] = useState<'linky' | 'csv'>('linky');
  const [showSimulator, setShowSimulator] = useState(false);

  // Linky auto-sync form
  const [apiProvider, setApiProvider] = useState<'conso_api' | 'myelectricaldata'>('conso_api');
  const [apiPrm, setApiPrm] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [apiDays, setApiDays] = useState<number>(730);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(true);
  const [syncingLinky, setSyncingLinky] = useState(false);
  const [syncingTempo, setSyncingTempo] = useState(false);

  // Custom tariff form
  const [showAddTariff, setShowAddTariff] = useState(false);
  const [tName, setTName] = useState('');
  const [tProvider, setTProvider] = useState('');
  const [tType, setTType] = useState<'base' | 'hphc' | 'tempo' | 'weekend'>('base');
  const [tKva, setTKva] = useState(6);
  const [tSub, setTSub] = useState('15.86');
  const [tBase, setTBase] = useState('0.1950');
  const [tHp, setTHp] = useState('0.2100');
  const [tHc, setTHc] = useState('0.1580');
  const [tWeekend, setTWeekend] = useState('0.1550');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [an, tf, cfg] = await Promise.all([
        api.getEnergyAnalytics({
          from: dateFrom || undefined,
          to: dateTo || undefined,
          hcRanges,
          shiftPct,
          redReductionPct,
          powerKva,
          bonusDay,
          pricingMode,
        }),
        api.getEnergyTariffs(),
        api.getEnergyApiConfig(),
      ]);
      setAnalytics(an);
      setTariffs(tf.tariffs);
      setApiConfig(cfg);
      setApiProvider(cfg.provider || 'conso_api');
      setApiPrm((prev) => prev || cfg.prm || '');
      setAutoSyncEnabled(cfg.autoSync !== false);

      // Default comparison offer for monthly profitability table: best alternative vs current
      if (an.tariffs.length > 0) {
        setCompareOfferId((prev) => {
          if (prev && an.tariffs.some((t) => t.tariffId === prev)) return prev;
          const bestAlt = an.tariffs.find((t) => !t.isCurrent) || an.tariffs[0];
          return bestAlt ? bestAlt.tariffId : null;
        });
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur chargement énergie');
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, hcRanges, shiftPct, redReductionPct, powerKva, bonusDay, pricingMode, onToast]);

  const loadExplicitCurve = useCallback(async () => {
    try {
      const res = await api.getEnergyLoadCurve({
        date: curveDate || undefined,
        span: curveSpan,
        hcRanges,
      });
      setLoadCurve(res);
      setSelectedCurveIdx(null);
      if (!curveDate && res.dateTo) {
        setCurveDate(res.dateTo);
      }
    } catch {
      setLoadCurve(null);
    }
  }, [curveDate, curveSpan, hcRanges]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (analytics?.hasLoadCurve) {
      void loadExplicitCurve();
    } else {
      setLoadCurve(null);
    }
  }, [analytics?.hasLoadCurve, loadExplicitCurve]);

  async function handleLinkySync(e?: FormEvent, quickDays?: number) {
    if (e) e.preventDefault();
    const prmClean = (apiPrm || apiConfig?.prm || '').replace(/\s+/g, '');
    const tokenClean = apiToken.trim();
    if (!prmClean || (!tokenClean && !apiConfig?.tokenConfigured)) {
      onToast('Renseigne ton PRM (14 chiffres) et ton token API.');
      setDrawerMode('linky');
      setShowDataPanel(true);
      return;
    }
    setSyncingLinky(true);
    try {
      const res = await api.syncEnergyApi({
        provider: apiProvider,
        prm: prmClean,
        token: tokenClean || undefined,
        days: quickDays ?? apiDays,
        autoSync: autoSyncEnabled,
      });
      setApiToken('');
      setCurveDate('');
      setShowDataPanel(false);
      onToast(
        res.result.partial
          ? `${res.result.loadCurvePoints.toLocaleString('fr-FR')} points 30 min archivés (limite API atteinte — recliquez pour poursuivre l’historique plus ancien).`
          : `Archivé : ${res.result.loadCurvePoints.toLocaleString('fr-FR')} nouveaux points (30 min), ${res.result.dailyDays} j.`
      );
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur de synchronisation Linky');
      await loadAll();
    } finally {
      setSyncingLinky(false);
    }
  }

  async function handleToggleAutoSync(next: boolean) {
    setAutoSyncEnabled(next);
    try {
      await api.saveEnergyApiConfig({ autoSync: next });
      onToast(next ? 'Synchronisation quotidienne (08h00) activée.' : 'Synchronisation automatique désactivée.');
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const text = await file.text();
      const res = await api.importEnergyData(text);
      const s = res.summary;
      onToast(
        s.kind === 'load_curve'
          ? `Importé : ${s.insertedReadings.toLocaleString('fr-FR')} points (${s.insertedDays} j, unité ${s.detectedUnit}).`
          : `Importé : ${s.insertedDays} jours (${s.kind}).`
      );
      setCurveDate('');
      setShowDataPanel(false);
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Échec de l’import CSV');
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleClearData() {
    if (!window.confirm('Remettre à zéro toutes les données de consommation enregistrées ?')) return;
    setBusy(true);
    try {
      await api.clearEnergyData(false);
      setCurveDate('');
      setLoadCurve(null);
      setShowDataPanel(false);
      onToast('Données de consommation remises à zéro.');
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncTempo() {
    setSyncingTempo(true);
    try {
      const res = await api.syncTempoCalendar();
      onToast(`Calendrier EDF Tempo mis à jour (${res.result.synced} jours).`);
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur synchro Tempo');
    } finally {
      setSyncingTempo(false);
    }
  }

  async function handleSetCurrentTariff(id: number) {
    try {
      await api.setCurrentEnergyTariff(id);
      onToast('Contrat de référence mis à jour.');
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleCreateTariff(e: FormEvent) {
    e.preventDefault();
    if (!tName.trim()) return;
    try {
      await api.createEnergyTariff({
        name: tName.trim(),
        provider: tProvider.trim() || 'Personnalisé',
        type: tType,
        power_kva: tKva,
        subscription_monthly: Number(tSub.replace(',', '.')) || 15.86,
        price_base: tType === 'base' ? Number(tBase.replace(',', '.')) : null,
        price_hp: tType === 'hphc' || tType === 'weekend' ? Number(tHp.replace(',', '.')) : null,
        price_hc: tType === 'hphc' ? Number(tHc.replace(',', '.')) : null,
        price_weekend: tType === 'weekend' ? Number(tWeekend.replace(',', '.')) : null,
        hc_ranges: hcRanges,
      });
      setTName('');
      setTProvider('');
      setShowAddTariff(false);
      onToast('Contrat ajouté.');
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur création contrat');
    }
  }

  async function handleDeleteTariff(id: number) {
    try {
      await api.deleteEnergyTariff(id);
      onToast('Contrat supprimé.');
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  function stepCurveDate(delta: number) {
    const dates = loadCurve?.availableDates || [];
    if (dates.length === 0) return;
    const idx = dates.indexOf(curveDate || loadCurve?.dateTo || '');
    const cur = idx >= 0 ? idx : dates.length - 1;
    const nextIdx = Math.min(dates.length - 1, Math.max(0, cur + delta));
    setCurveDate(dates[nextIdx]);
  }

  const hasData = Boolean(analytics?.hasData);
  const linkyConnected = Boolean(apiConfig?.tokenConfigured && apiConfig?.prm);
  const rankedOffers = analytics?.tariffs || [];
  const visibleOffers = showAllOffers
    ? rankedOffers
    : rankedOffers.filter((t, idx) => idx < 6 || t.isCurrent);

  const selectedCompareOffer = useMemo(
    () => rankedOffers.find((t) => t.tariffId === compareOfferId) || rankedOffers.find((t) => !t.isCurrent) || rankedOffers[0] || null,
    [rankedOffers, compareOfferId]
  );

  const maxDailyKwh = Math.max(1, ...(analytics?.dailySeries.map((d) => d.kwh) || [1]));
  const simModified =
    shiftPct > 0 || redReductionPct > 0 || Boolean(dateFrom) || Boolean(dateTo) || powerKva !== 6;

  return (
    <div className="space-y-4 sm:space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.txt,.json"
        onChange={(e) => void handleFileUpload(e)}
        className="hidden"
      />

      {/* Sober Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="hidden lg:block font-serif-display text-2xl sm:text-3xl font-bold text-[#181C19]">
            Suivi Énergie
          </h1>
          <p className="text-xs sm:text-sm text-[#525B55] lg:mt-0.5 truncate tabular-nums">
            {hasData && analytics
              ? `${analytics.summary.totalDays} j (${formatShortFrDate(analytics.summary.dateFrom)} – ${formatShortFrDate(analytics.summary.dateTo)}) · ${analytics.summary.totalKwh.toLocaleString('fr-FR')} kWh${linkyConnected && autoSyncEnabled ? ' · Synchro auto 08h00' : ''}`
              : 'Aucune donnée enregistrée — connectez Linky ou importez un export Enedis'}
          </p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowDataPanel((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition cursor-pointer ${
              showDataPanel
                ? 'bg-[#181C19] border-[#181C19] text-white'
                : 'bg-white border-[#DDD7CE] text-[#2E3530] hover:border-[#1F5B43]'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Données &amp; Linky</span>
          </button>

          {linkyConnected && (
            <button
              type="button"
              disabled={syncingLinky}
              onClick={() => void handleLinkySync(undefined, 14)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1F5B43] hover:bg-[#174634] text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingLinky ? 'animate-spin' : ''}`} />
              <span>{syncingLinky ? 'Synchro…' : 'Actualiser'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Data & Linky Connection Drawer */}
      {showDataPanel && (
        <div className="bg-white rounded-xl border border-[#DDD7CE] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EFEBE4]">
            <div className="inline-flex p-0.5 rounded-lg bg-[#F5F2EC] border border-[#E5E0D8]">
              <button
                type="button"
                onClick={() => setDrawerMode('linky')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                  drawerMode === 'linky' ? 'bg-white text-[#181C19] shadow-2xs' : 'text-[#5D6660]'
                }`}
              >
                Connexion Linky (auto)
              </button>
              <button
                type="button"
                onClick={() => setDrawerMode('csv')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                  drawerMode === 'csv' ? 'bg-white text-[#181C19] shadow-2xs' : 'text-[#5D6660]'
                }`}
              >
                CSV / Réinitialisation
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowDataPanel(false)}
              aria-label="Fermer"
              className="p-1.5 rounded-lg text-[#6B746E] hover:bg-[#F5F2EC] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {drawerMode === 'linky' ? (
            <form onSubmit={(e) => void handleLinkySync(e)} className="space-y-3.5">
              <p className="text-xs text-[#4E5751] leading-relaxed">
                Générez un token personnel gratuit via{' '}
                <a
                  href="https://conso.boris.sh"
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-[#1F5B43] underline inline-flex items-center gap-0.5"
                >
                  conso.boris.sh
                  <ExternalLink className="w-3 h-3" />
                </a>{' '}
                (consentement OAuth2 Enedis, sans SIRET ni extension Chrome), puis renseignez votre PRM
                (14 chiffres). La collecte récupère la courbe de charge 30 min, la consommation
                journalière, la Pmax et les jours Tempo.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#4E5751] mb-1">
                    N° PRM / PDL (14 chiffres)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={apiPrm}
                    onChange={(e) => setApiPrm(e.target.value)}
                    placeholder="21362952201297"
                    className="w-full px-3 py-2 rounded-lg border border-[#D8D2C8] text-sm tabular-nums"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#4E5751] mb-1">
                    Token API {apiConfig?.tokenConfigured ? '(enregistré)' : '*'}
                  </label>
                  <input
                    type="password"
                    value={apiToken}
                    onChange={(e) => setApiToken(e.target.value)}
                    placeholder={
                      apiConfig?.tokenConfigured ? 'Laisser vide pour conserver' : 'Token conso.boris.sh'
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#D8D2C8] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#4E5751] mb-1">
                    Rattrapage d’historique (30 min archivé sans limite)
                  </label>
                  <select
                    value={apiDays}
                    onChange={(e) => setApiDays(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8D2C8] text-sm bg-white"
                  >
                    <option value={730}>Tout l’historique Enedis (jusqu’à 2 ans en 30 min)</option>
                    <option value={365}>1 an complet (365 j en 30 min)</option>
                    <option value={90}>90 derniers jours (30 min)</option>
                    <option value={14}>14 derniers jours (rapide)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#4E5751] mb-1">
                    Passerelle
                  </label>
                  <select
                    value={apiProvider}
                    onChange={(e) =>
                      setApiProvider(e.target.value as 'conso_api' | 'myelectricaldata')
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#D8D2C8] text-sm bg-white"
                  >
                    <option value="conso_api">Conso API (conso.boris.sh)</option>
                    <option value="myelectricaldata">MyElectricalData</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-[#2E3530] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSyncEnabled}
                    onChange={(e) => void handleToggleAutoSync(e.target.checked)}
                    className="w-4 h-4 accent-[#1F5B43]"
                  />
                  Synchronisation automatique quotidienne (08h00, rattrapage toutes les 2 h)
                </label>

                <button
                  type="submit"
                  disabled={syncingLinky}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1F5B43] hover:bg-[#174634] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingLinky ? 'animate-spin' : ''}`} />
                  {syncingLinky ? 'Synchronisation…' : 'Enregistrer et synchroniser'}
                </button>
              </div>

              {apiConfig?.lastSyncAt && (
                <div
                  className={`px-3 py-2 rounded-lg text-xs flex flex-wrap items-center justify-between gap-2 tabular-nums ${
                    apiConfig.lastSyncStatus?.startsWith('error:')
                      ? 'bg-[#FDF1F1] text-[#A13030] border border-[#F2CCCC]'
                      : 'bg-[#F7F5F1] text-[#4E5751] border border-[#E6E1D9]'
                  }`}
                >
                  <span>Dernière synchro : {formatSyncTimestamp(apiConfig.lastSyncAt)}</span>
                  <span>
                    {apiConfig.lastSyncStatus?.startsWith('error:')
                      ? apiConfig.lastSyncStatus.replace(/^error:\s*/i, '')
                      : apiConfig.lastSyncSummary || 'OK'}
                  </span>
                </div>
              )}
            </form>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1F5B43] hover:bg-[#174634] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Importer un fichier CSV / JSON
                </button>
                <button
                  type="button"
                  disabled={syncingTempo}
                  onClick={() => void handleSyncTempo()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-[#D8D2C8] hover:border-[#1F5B43] text-xs font-semibold text-[#2E3530] cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingTempo ? 'animate-spin' : ''}`} />
                  Actualiser calendrier Tempo
                </button>
              </div>

              <button
                type="button"
                disabled={busy || !hasData}
                onClick={() => void handleClearData()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#ECCACA] bg-[#FDF5F5] text-[#A13030] hover:bg-[#FAEAEA] text-xs font-semibold cursor-pointer disabled:opacity-40"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remettre à zéro les consommations
              </button>
            </div>
          )}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1 border-b border-[#E5E0D8] overflow-x-auto no-scrollbar">
        {(
          [
            { id: 'curve' as const, label: 'Courbe de charge', icon: Activity, needData: true },
            { id: 'profitability' as const, label: 'Rentabilité & Périodes', icon: Sliders, needData: true },
            { id: 'market' as const, label: 'Évolutions & Marché', icon: TrendingUp, needData: false },
            { id: 'tariffs' as const, label: `Contrats (${tariffs.length})`, icon: FileSpreadsheet, needData: false },
          ] as const
        ).map((t) => {
          if (t.needData && !hasData && subTab !== t.id) return null;
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 -mb-px shrink-0 transition cursor-pointer ${
                active
                  ? 'border-[#181C19] text-[#181C19]'
                  : 'border-transparent text-[#656E68] hover:text-[#181C19]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Loading */}
      {loading && !analytics && (
        <div className="py-16 flex items-center justify-center text-xs text-[#656E68] gap-2">
          <RefreshCw className="w-4 h-4 animate-spin" />
          Chargement des données…
        </div>
      )}

      {/* Empty State (zero data): Clean direct Linky connection */}
      {!loading && analytics && !hasData && (subTab === 'curve' || subTab === 'profitability') && (
        <div className="bg-white rounded-xl border border-[#E4DFD7] p-5 sm:p-7 max-w-2xl space-y-5">
          <div className="space-y-1">
            <h2 className="font-serif-display text-lg sm:text-xl font-bold text-[#181C19]">
              Aucune donnée de consommation enregistrée
            </h2>
            <p className="text-xs sm:text-sm text-[#525B55]">
              Connectez votre compteur Linky via Conso API pour rapatrier la courbe de charge au pas
              30 min et activer la synchronisation automatique quotidienne, ou importez un fichier CSV.
            </p>
          </div>

          <form onSubmit={(e) => void handleLinkySync(e)} className="space-y-3.5">
            <div className="p-3.5 rounded-lg bg-[#F7F5F1] border border-[#E6E1D9] text-xs text-[#3D4540] space-y-1">
              <div>
                <strong>1.</strong> Récupérez votre token personnel gratuit sur{' '}
                <a
                  href="https://conso.boris.sh"
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-[#1F5B43] underline inline-flex items-center gap-0.5"
                >
                  conso.boris.sh
                  <ExternalLink className="w-3 h-3" />
                </a>{' '}
                (consentement officiel Enedis).
              </div>
              <div>
                <strong>2.</strong> Renseignez le n° PRM (14 chiffres) du compteur souhaité et le token :
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                inputMode="numeric"
                value={apiPrm}
                onChange={(e) => setApiPrm(e.target.value)}
                placeholder="N° PRM / PDL (14 chiffres)"
                className="px-3.5 py-2.5 rounded-lg border border-[#D8D2C8] text-sm tabular-nums"
                required
              />
              <input
                type="password"
                value={apiToken}
                onChange={(e) => setApiToken(e.target.value)}
                placeholder="Token conso.boris.sh"
                className="px-3.5 py-2.5 rounded-lg border border-[#D8D2C8] text-sm"
                required={!apiConfig?.tokenConfigured}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                disabled={syncingLinky}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#1F5B43] hover:bg-[#174634] text-white text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${syncingLinky ? 'animate-spin' : ''}`} />
                {syncingLinky ? 'Récupération en cours…' : 'Connecter et archiver tout l’historique (30 min)'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-[#D8D2C8] hover:border-[#181C19] text-xs sm:text-sm font-semibold text-[#2E3530] cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Importer un CSV
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== TAB 1: COURBE DE CHARGE EXPLICITE ==================== */}
      {subTab === 'curve' && analytics && hasData && (
        <div className="space-y-4">
          {/* Explicit 30-min Load Curve Card */}
          <div className="bg-white rounded-xl border border-[#E4DFD7] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-serif-display text-base sm:text-lg font-bold text-[#181C19]">
                  Courbe de charge explicite (pas {loadCurve?.stepMinutes || 30} min)
                </h2>
                <p className="text-xs text-[#5D6660] tabular-nums">
                  {loadCurve?.dateFrom && loadCurve?.dateTo
                    ? curveSpan === 1
                      ? formatFullFrDate(loadCurve.dateTo)
                      : `Du ${formatShortFrDate(loadCurve.dateFrom)} au ${formatShortFrDate(loadCurve.dateTo)} (${loadCurve.points.length} mesures)`
                    : 'Importez une courbe 30 min (Linky ou CSV) pour afficher le détail demi-heure par demi-heure.'}
                </p>
              </div>

              {loadCurve && loadCurve.availableDates.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex p-0.5 rounded-lg bg-[#F5F2EC] border border-[#E5E0D8] text-xs">
                    <button
                      type="button"
                      onClick={() => setCurveSpan(1)}
                      className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                        curveSpan === 1 ? 'bg-white text-[#181C19] shadow-2xs' : 'text-[#5D6660]'
                      }`}
                    >
                      Jour
                    </button>
                    <button
                      type="button"
                      onClick={() => setCurveSpan(7)}
                      className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                        curveSpan === 7 ? 'bg-white text-[#181C19] shadow-2xs' : 'text-[#5D6660]'
                      }`}
                    >
                      7 jours
                    </button>
                  </div>

                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => stepCurveDate(curveSpan === 7 ? -7 : -1)}
                      aria-label="Période précédente"
                      className="p-1.5 rounded-lg border border-[#DDD7CE] hover:bg-[#F5F2EC] text-[#2E3530] cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <select
                      value={curveDate || loadCurve.dateTo || ''}
                      onChange={(e) => setCurveDate(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DDD7CE] bg-white text-xs font-semibold text-[#181C19] tabular-nums"
                    >
                      {[...loadCurve.availableDates].reverse().map((d) => (
                        <option key={d} value={d}>
                          {formatShortFrDate(d)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => stepCurveDate(curveSpan === 7 ? 7 : 1)}
                      aria-label="Période suivante"
                      className="p-1.5 rounded-lg border border-[#DDD7CE] hover:bg-[#F5F2EC] text-[#2E3530] cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {loadCurve && loadCurve.points.length > 0 ? (
              <>
                <ExplicitLoadCurveChart
                  curve={loadCurve}
                  subscribedKva={powerKva}
                  selectedIdx={selectedCurveIdx}
                  onSelectIdx={setSelectedCurveIdx}
                />

                {/* 5-column quantitative strip for the selected window */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-3 border-t border-[#EFEBE4] tabular-nums">
                  <div>
                    <div className="text-[11px] text-[#656E68]">Énergie</div>
                    <div className="text-sm font-bold text-[#181C19]">{loadCurve.stats.totalKwh} kWh</div>
                    <div className="text-[11px] text-[#656E68]">
                      HC {loadCurve.stats.hcKwh} · HP {loadCurve.stats.hpKwh}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#656E68]">Part Heures Creuses</div>
                    <div className="text-sm font-bold text-[#1F5B43]">{loadCurve.stats.hcSharePct} %</div>
                    <div className="text-[11px] text-[#656E68]">Plage {hcRanges}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#656E68]">Puissance moy. / P95</div>
                    <div className="text-sm font-bold text-[#181C19]">
                      {(loadCurve.stats.avgPowerW / 1000).toFixed(2)} kW
                    </div>
                    <div className="text-[11px] text-[#656E68]">
                      P95 : {(loadCurve.stats.p95PowerW / 1000).toFixed(2)} kW
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#656E68]">Pic max (30 min)</div>
                    <div className="text-sm font-bold text-[#181C19]">
                      {(loadCurve.stats.maxPowerW / 1000).toFixed(2)} kW
                    </div>
                    <div className="text-[11px] text-[#656E68]">
                      {loadCurve.stats.maxPowerTs
                        ? `${formatShortFrDate(loadCurve.stats.maxPowerTs.slice(0, 10))} ${loadCurve.stats.maxPowerTs.slice(11, 16)}`
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#656E68]">Coût énergie estimé</div>
                    <div className="text-sm font-bold text-[#181C19]">
                      {formatEur(loadCurve.stats.estimatedEnergyCostCurrent)}
                    </div>
                    <div className="text-[11px] text-[#656E68]">Hors abonnement</div>
                  </div>
                </div>
              </>
            ) : (
              <div className="py-8 text-center text-xs text-[#656E68] border border-dashed border-[#DDD7CE] rounded-lg">
                Seules des données journalières sont présentes sur cette période. Synchronisez via
                Linky (Conso API) ou importez une courbe de charge 30 min pour afficher le tracé horaire.
              </div>
            )}
          </div>

          {/* Period-wide Key Structural Indicators (4 crisp cards) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
            <div className="bg-white rounded-xl border border-[#E4DFD7] p-3.5">
              <div className="text-[11px] text-[#656E68]">Moyenne journalière</div>
              <div className="mt-1 text-lg font-bold text-[#181C19]">
                {analytics.summary.avgDailyKwh} kWh/j
              </div>
              <div className="text-[11px] text-[#656E68] mt-0.5">
                Projeté : {analytics.summary.annualProjectedKwh.toLocaleString('fr-FR')} kWh/an
              </div>
            </div>
            <div className="bg-white rounded-xl border border-[#E4DFD7] p-3.5">
              <div className="text-[11px] text-[#656E68]">Répartition temporelle</div>
              <div className="mt-1 text-lg font-bold text-[#1F5B43]">
                {analytics.summary.hcSharePct} % HC
              </div>
              <div className="text-[11px] text-[#656E68] mt-0.5">
                Week-end &amp; fériés : {analytics.summary.weekendSharePct} %
              </div>
            </div>
            <div className="bg-white rounded-xl border border-[#E4DFD7] p-3.5">
              <div className="text-[11px] text-[#656E68]">Talon de fond (P5 01h–05h)</div>
              <div className="mt-1 text-lg font-bold text-[#181C19]">{analytics.baseLoad.watts} W</div>
              <div className="text-[11px] text-[#656E68] mt-0.5">
                {analytics.baseLoad.annualKwh} kWh/an (~{analytics.baseLoad.annualCostEur} €/an)
              </div>
            </div>
            <div className="bg-white rounded-xl border border-[#E4DFD7] p-3.5">
              <div className="text-[11px] text-[#656E68]">Puissance max (Pmax)</div>
              <div className="mt-1 text-lg font-bold text-[#181C19]">
                {analytics.powerAnalysis.maxPowerKw.toFixed(2)} kVA
              </div>
              <div className="text-[11px] text-[#656E68] mt-0.5">
                Palier adapté : <strong className="text-[#181C19]">{analytics.powerAnalysis.recommendedKva} kVA</strong>
              </div>
            </div>
          </div>

          {/* Daily Evolution (click a day to jump explicit load curve to that exact day!) */}
          <div className="bg-white rounded-xl border border-[#E4DFD7] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-serif-display text-base font-bold text-[#181C19]">
                  Consommation quotidienne ({Math.min(60, analytics.dailySeries.length)} derniers jours)
                </h3>
                <p className="text-[11px] text-[#656E68]">
                  Cliquez sur une barre pour afficher la courbe 30 min de cette journée ci-dessus.
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-[#5D6660]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#1F5B43]" /> HC
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#9CA8A1]" /> HP
                </span>
              </div>
            </div>

            <div className="flex items-end gap-1 h-32 overflow-x-auto no-scrollbar pb-1">
              {analytics.dailySeries.slice(-60).map((d) => {
                const totalPct = Math.max(4, Math.round((d.kwh / maxDailyKwh) * 100));
                const hcRatio = d.kwh > 0 ? (d.hcKwh / d.kwh) * 100 : 0;
                const isSelected = d.date === (curveDate || loadCurve?.dateTo);
                return (
                  <button
                    key={d.date}
                    type="button"
                    title={`${formatShortFrDate(d.date)} : ${d.kwh} kWh (HC ${d.hcKwh} / HP ${d.hpKwh})`}
                    onClick={() => {
                      setCurveDate(d.date);
                      setCurveSpan(1);
                    }}
                    className="flex-1 min-w-[8px] h-full flex flex-col justify-end items-center gap-0.5 cursor-pointer focus:outline-none"
                  >
                    {d.isAnomaly && <span className="w-1.5 h-1.5 rounded-full bg-[#B23A3A]" />}
                    <div
                      className={`w-full rounded-t-xs overflow-hidden flex flex-col justify-end bg-[#B8C2BC] ${
                        isSelected ? 'ring-2 ring-[#181C19]' : ''
                      }`}
                      style={{ height: `${totalPct}%` }}
                    >
                      <div className="w-full bg-[#1F5B43]" style={{ height: `${hcRatio}%` }} />
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="flex justify-between text-[10px] text-[#656E68] tabular-nums">
              <span>{formatShortFrDate(analytics.dailySeries.slice(-60)[0]?.date || null)}</span>
              <span>{formatShortFrDate(analytics.dailySeries[analytics.dailySeries.length - 1]?.date || null)}</span>
            </div>
          </div>

          {/* Hourly Average Profile + Top Peaks & Optimal HC Windows */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl border border-[#E4DFD7] p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-serif-display text-base font-bold text-[#181C19]">
                  Profil horaire moyen (24 h)
                </h3>
                <span className="text-[11px] text-[#656E68]">Puissance moyenne (W)</span>
              </div>
              <HourlyProfileChart hourlyProfile={analytics.hourlyProfile} />
            </div>

            <div className="bg-white rounded-xl border border-[#E4DFD7] p-4 sm:p-5 space-y-3">
              <h3 className="font-serif-display text-base font-bold text-[#181C19]">
                Plages HC Enedis &amp; pics notables
              </h3>
              <div className="space-y-2">
                {analytics.optimalHcWindows.slice(0, 4).map((w, i) => (
                  <div key={w.range} className="flex items-center justify-between text-xs tabular-nums">
                    <span className={i === 0 ? 'font-semibold text-[#181C19]' : 'text-[#525B55]'}>
                      {w.label}
                    </span>
                    <span className="font-semibold text-[#1F5B43]">{w.hcSharePct} % HC</span>
                  </div>
                ))}
              </div>
              {analytics.topPeaks.length > 0 && (
                <div className="pt-2.5 border-t border-[#EFEBE4] space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#656E68]">
                    Appels de puissance maximaux (pas 30 min)
                  </div>
                  <div className="divide-y divide-[#F3F0EA] text-xs tabular-nums">
                    {analytics.topPeaks.slice(0, 4).map((pk) => (
                      <button
                        key={pk.ts}
                        type="button"
                        onClick={() => {
                          setCurveDate(pk.date);
                          setCurveSpan(1);
                        }}
                        className="w-full py-1.5 flex items-center justify-between text-left hover:bg-[#FAF8F5] cursor-pointer"
                      >
                        <span className="text-[#3F4842]">
                          {formatShortFrDate(pk.date)} à {String(pk.hour).padStart(2, '0')}h
                          {String(pk.minute).padStart(2, '0')}
                        </span>
                        <span className="font-semibold text-[#181C19]">
                          {(pk.powerW / 1000).toFixed(2)} kW
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: RENTABILITÉ & PÉRIODES ==================== */}
      {subTab === 'profitability' && analytics && hasData && (
        <div className="space-y-4">
          {/* Coverage & Pricing Mode Bar */}
          <div className="bg-white rounded-xl border border-[#E4DFD7] p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-[#4E5751] leading-relaxed">
              <span
                className={`inline-block mr-2 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${
                  analytics.dataCoverage.reliability === 'high'
                    ? 'bg-[#EAF3EE] text-[#1F5B43]'
                    : analytics.dataCoverage.reliability === 'medium'
                      ? 'bg-[#F5F2EC] text-[#4E5751]'
                      : 'bg-[#FDF4E7] text-[#8E5B0E]'
                }`}
              >
                {analytics.dataCoverage.reliability === 'high'
                  ? 'Échantillon annuel'
                  : analytics.dataCoverage.reliability === 'medium'
                    ? 'Échantillon partiel'
                    : 'Biais saisonnier'}
              </span>
              {analytics.dataCoverage.note}
            </div>

            <div className="inline-flex p-0.5 rounded-lg bg-[#F5F2EC] border border-[#E5E0D8] text-xs shrink-0 self-start sm:self-center">
              <button
                type="button"
                onClick={() => setPricingMode('current')}
                className={`px-2.5 py-1.5 rounded-md font-semibold cursor-pointer ${
                  pricingMode === 'current' ? 'bg-white text-[#181C19] shadow-2xs' : 'text-[#5D6660]'
                }`}
              >
                Grille actuelle
              </button>
              <button
                type="button"
                onClick={() => setPricingMode('historical')}
                className={`px-2.5 py-1.5 rounded-md font-semibold cursor-pointer ${
                  pricingMode === 'historical' ? 'bg-white text-[#181C19] shadow-2xs' : 'text-[#5D6660]'
                }`}
              >
                Grilles historiques
              </button>
            </div>
          </div>

          {/* Collapsible Simulation Controls */}
          <div className="bg-white rounded-xl border border-[#E4DFD7] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowSimulator((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#FAF8F5] cursor-pointer"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[#181C19]">
                <Sliders className="w-3.5 h-3.5 text-[#525B55]" />
                <span>Paramètres de calcul</span>
                <span className="font-normal text-[#656E68] tabular-nums">
                  ({powerKva} kVA · {hcRanges}
                  {shiftPct > 0 ? ` · report HC +${shiftPct}%` : ''}
                  {redReductionPct > 0 ? ` · effacement Rouge -${redReductionPct}%` : ''})
                </span>
                {simModified && (
                  <span className="px-1.5 py-0.5 rounded bg-[#EDF4F0] text-[#1F5B43] text-[10px] font-bold">
                    Simulé
                  </span>
                )}
              </div>
              {showSimulator ? (
                <ChevronUp className="w-4 h-4 text-[#656E68]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#656E68]" />
              )}
            </button>

            {showSimulator && (
              <div className="px-4 pb-4 pt-3 border-t border-[#EFEBE4] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-xs">
                <div>
                  <label className="block font-semibold text-[#4E5751] mb-1.5">Puissance (kVA)</label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {KVA_OPTIONS.map((kva) => (
                      <button
                        key={kva}
                        type="button"
                        onClick={() => setPowerKva(kva)}
                        className={`py-1.5 rounded-lg font-semibold border cursor-pointer tabular-nums ${
                          powerKva === kva
                            ? 'bg-[#181C19] text-white border-[#181C19]'
                            : 'bg-white text-[#4E5751] border-[#DDD7CE]'
                        }`}
                      >
                        {kva}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-[#4E5751] mb-1.5">Plage Heures Creuses</label>
                  <select
                    value={hcRanges}
                    onChange={(e) => setHcRanges(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-[#D8D2C8] bg-white text-xs"
                  >
                    {HC_PRESETS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#4E5751] mb-1.5">Jour bonus Zen WE+</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { dow: 1, label: 'Lundi' },
                      { dow: 3, label: 'Mercredi' },
                      { dow: 5, label: 'Vendredi' },
                    ].map((d) => (
                      <button
                        key={d.dow}
                        type="button"
                        onClick={() => setBonusDay(d.dow)}
                        className={`py-1.5 rounded-lg font-semibold border cursor-pointer ${
                          bonusDay === d.dow
                            ? 'bg-[#181C19] text-white border-[#181C19]'
                            : 'bg-white text-[#4E5751] border-[#DDD7CE]'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex justify-between font-semibold text-[#4E5751] mb-1">
                    <span>Report HP → HC simulé</span>
                    <span className="tabular-nums text-[#1F5B43]">+{shiftPct} %</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={50}
                    step={5}
                    value={shiftPct}
                    onChange={(e) => setShiftPct(Number(e.target.value))}
                    className="w-full accent-[#1F5B43] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between font-semibold text-[#4E5751] mb-1">
                    <span>Effacement HP Rouge / Sobriété</span>
                    <span className="tabular-nums text-[#B23A3A]">-{redReductionPct} %</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={60}
                    step={5}
                    value={redReductionPct}
                    onChange={(e) => setRedReductionPct(Number(e.target.value))}
                    className="w-full accent-[#B23A3A] cursor-pointer"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#4E5751] mb-1.5">Filtrer les dates</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                      className="compact-input flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-[#D8D2C8] text-xs"
                    />
                    <span className="text-[#757E78]">–</span>
                    <input
                      type="date"
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                      className="compact-input flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-[#D8D2C8] text-xs"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 1. Comparative Financial Table (Constaté vs Projeté) */}
          <div className="bg-white rounded-xl border border-[#E4DFD7] overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#EFEBE4] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-serif-display text-base sm:text-lg font-bold text-[#181C19]">
                  Comparatif financier ({powerKva} kVA · {pricingMode === 'historical' ? 'grilles historiques' : 'grille actuelle'})
                </h2>
                <p className="text-[11px] text-[#656E68]">
                  Classement par coût constaté sur la période ({analytics.summary.totalDays} j). Cliquez une ligne pour le détail par tranche.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="bg-[#F9F7F4] border-b border-[#E8E3DB] text-[11px] text-[#5D6660] font-semibold">
                    <th className="py-2.5 px-4">Offre &amp; régime</th>
                    <th className="py-2.5 px-3 text-right">Constaté ({analytics.summary.totalDays} j)</th>
                    <th className="py-2.5 px-3 text-right">Écart période</th>
                    <th className="py-2.5 px-3 text-right">Projeté / an</th>
                    <th className="py-2.5 px-3 text-right hidden md:table-cell">€/kWh eff.</th>
                    <th className="py-2.5 px-3 text-center hidden sm:table-cell">Mois rentables</th>
                    <th className="py-2.5 px-3 text-right hidden lg:table-cell">Hiver / Été</th>
                    <th className="py-2.5 px-4 text-right">Contrat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1EDE6]">
                  {visibleOffers.map((t, idx) => {
                    const isExpanded = Boolean(expandedOfferIds[t.tariffId]);
                    return (
                      <Fragment key={t.tariffId}>
                        <tr
                          onClick={() =>
                            setExpandedOfferIds((prev) => ({ ...prev, [t.tariffId]: !prev[t.tariffId] }))
                          }
                          className={`hover:bg-[#FAF8F5] cursor-pointer transition ${
                            idx === 0 ? 'bg-[#F5FAF7]/60' : ''
                          }`}
                        >
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-[#181C19]">{t.name}</span>
                              {t.isCurrent && (
                                <span className="px-1.5 py-0.5 rounded bg-[#181C19] text-white text-[10px] font-semibold">
                                  Actuel
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#656E68] mt-0.5">{t.regimeLabel}</div>
                          </td>
                          <td className="py-3 px-3 text-right font-bold text-[#181C19]">
                            {formatEur(t.periodTotalCost)}
                          </td>
                          <td
                            className={`py-3 px-3 text-right font-semibold ${
                              t.isCurrent
                                ? 'text-[#757E78]'
                                : t.savingsVsCurrentPeriod > 0.05
                                  ? 'text-[#1F5B43]'
                                  : t.savingsVsCurrentPeriod < -0.05
                                    ? 'text-[#B23A3A]'
                                    : 'text-[#656E68]'
                            }`}
                          >
                            {t.isCurrent ? 'Réf.' : formatSignedEur(t.savingsVsCurrentPeriod)}
                          </td>
                          <td className="py-3 px-3 text-right font-semibold text-[#2E3530]">
                            {formatEur(t.annualProjectedCost, 0)}
                          </td>
                          <td className="py-3 px-3 text-right text-[#525B55] hidden md:table-cell">
                            {t.effectivePricePerKwh.toFixed(4)} €
                          </td>
                          <td className="py-3 px-3 text-center hidden sm:table-cell">
                            {t.isCurrent ? (
                              <span className="text-[#757E78]">—</span>
                            ) : (
                              <span
                                className={`font-semibold ${
                                  t.periodSummary.profitableMonths > t.periodSummary.losingMonths
                                    ? 'text-[#1F5B43]'
                                    : 'text-[#B23A3A]'
                                }`}
                              >
                                {t.periodSummary.profitableMonths}/{t.periodSummary.totalMonths}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right hidden lg:table-cell">
                            {t.isCurrent ? (
                              <span className="text-[#757E78]">—</span>
                            ) : (
                              <span className="text-[11px]">
                                <span
                                  className={
                                    t.periodSummary.winterDeltaEur >= 0 ? 'text-[#1F5B43]' : 'text-[#B23A3A]'
                                  }
                                >
                                  H {formatSignedEur(t.periodSummary.winterDeltaEur, 1)}
                                </span>
                                {' / '}
                                <span
                                  className={
                                    t.periodSummary.summerDeltaEur >= 0 ? 'text-[#1F5B43]' : 'text-[#B23A3A]'
                                  }
                                >
                                  É {formatSignedEur(t.periodSummary.summerDeltaEur, 1)}
                                </span>
                              </span>
                            )}
                          </td>
                          <td
                            className="py-3 px-4 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {!t.isCurrent ? (
                              <button
                                type="button"
                                onClick={() => void handleSetCurrentTariff(t.tariffId)}
                                className="px-2 py-1 rounded border border-[#D8D2C8] hover:border-[#181C19] text-[11px] font-medium text-[#2E3530] cursor-pointer"
                              >
                                Définir
                              </button>
                            ) : (
                              <span className="text-[11px] text-[#757E78]">Réf.</span>
                            )}
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-[#FAF8F5]">
                            <td colSpan={8} className="px-4 py-3 text-xs space-y-2">
                              <div className="flex flex-wrap gap-x-5 gap-y-1 text-[#4E5751]">
                                <span>
                                  Abonnement : <strong>{formatEur(t.subscriptionMonthly)}/mois</strong> ({formatEur(t.periodSubscriptionCost)} sur la période)
                                </span>
                                <span>
                                  Énergie : <strong>{formatEur(t.periodEnergyCost)}</strong>
                                </span>
                                <span>
                                  Révision : <strong>{t.revisionRule}</strong>
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {Object.entries(t.breakdown).map(([k, v]) => (
                                  <span
                                    key={k}
                                    className="px-2 py-0.5 rounded bg-white border border-[#E4DFD7] text-[11px] text-[#2E3530]"
                                  >
                                    {k} : {v.kwh} kWh ({formatEur(v.cost)})
                                  </span>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {rankedOffers.length > 6 && (
              <button
                type="button"
                onClick={() => setShowAllOffers((v) => !v)}
                className="w-full py-2.5 border-t border-[#EFEBE4] text-xs font-semibold text-[#4E5751] hover:bg-[#FAF8F5] cursor-pointer"
              >
                {showAllOffers
                  ? 'Réduire au Top 6'
                  : `Afficher toutes les offres (${rankedOffers.length})`}
              </button>
            )}
          </div>

          {/* 2. Month-by-Month Profitability Matrix (Rentable vs Perdante par période!) */}
          {analytics.monthlyProfitability.length > 0 && selectedCompareOffer && (
            <div className="bg-white rounded-xl border border-[#E4DFD7] overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-[#EFEBE4] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif-display text-base sm:text-lg font-bold text-[#181C19]">
                    Rentabilité par période (mois par mois)
                  </h2>
                  <p className="text-[11px] text-[#656E68]">
                    Écart mensuel exact face à votre contrat actuel ({analytics.currentTariff?.name || 'référence'}).
                  </p>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <label className="text-[#5D6660] font-medium">Offre comparée :</label>
                  <select
                    value={selectedCompareOffer.tariffId}
                    onChange={(e) => setCompareOfferId(Number(e.target.value))}
                    className="px-2.5 py-1.5 rounded-lg border border-[#D8D2C8] bg-white text-xs font-semibold text-[#181C19]"
                  >
                    {rankedOffers.map((t) => (
                      <option key={t.tariffId} value={t.tariffId}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="bg-[#F9F7F4] border-b border-[#E8E3DB] text-[11px] text-[#5D6660] font-semibold">
                      <th className="py-2.5 px-4">Mois</th>
                      <th className="py-2.5 px-3 text-right">Conso</th>
                      <th className="py-2.5 px-3 text-right hidden sm:table-cell">HC / WE</th>
                      <th className="py-2.5 px-3 text-right">Actuel</th>
                      <th className="py-2.5 px-3 text-right">{selectedCompareOffer.name.split('—')[0].trim()}</th>
                      <th className="py-2.5 px-3 text-right">Gain / Perte</th>
                      <th className="py-2.5 px-3 text-center">Statut</th>
                      <th className="py-2.5 px-4 hidden md:table-cell">Meilleure offre du mois</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1EDE6]">
                    {analytics.monthlyProfitability.map((mp) => {
                      const entry = mp.byTariff.find((x) => x.tariffId === selectedCompareOffer.tariffId);
                      const delta = entry?.deltaVsCurrent ?? 0;
                      const isGain = delta > 0.05;
                      const isLoss = delta < -0.05;
                      return (
                        <tr key={mp.month} className="hover:bg-[#FAF8F5]">
                          <td className="py-2.5 px-4">
                            <div className="font-semibold text-[#181C19]">{formatMonthFr(mp.month)}</div>
                            <div className="text-[10px] text-[#656E68]">
                              {mp.days} j · {mp.season === 'winter' ? 'Hiver' : 'Été'}
                              {mp.tempoRedDays > 0 ? ` · ${mp.tempoRedDays} j Rouge` : ''}
                              {pricingMode === 'historical' ? ` · ${mp.tariffPeriodLabel}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-medium text-[#2E3530]">
                            {mp.kwh} kWh
                          </td>
                          <td className="py-2.5 px-3 text-right text-[#5D6660] hidden sm:table-cell">
                            {mp.hcSharePct}% / {mp.weekendSharePct}%
                          </td>
                          <td className="py-2.5 px-3 text-right text-[#4E5751]">
                            {formatEur(mp.currentCost)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold text-[#181C19]">
                            {formatEur(entry?.cost ?? 0)}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-bold ${
                              isGain ? 'text-[#1F5B43]' : isLoss ? 'text-[#B23A3A]' : 'text-[#656E68]'
                            }`}
                          >
                            {formatSignedEur(delta)}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold ${
                                isGain
                                  ? 'bg-[#EAF3EE] text-[#1F5B43]'
                                  : isLoss
                                    ? 'bg-[#FDF1F1] text-[#B23A3A]'
                                    : 'bg-[#F3F0EA] text-[#656E68]'
                              }`}
                            >
                              {isGain ? 'Rentable' : isLoss ? 'Perdante' : 'Neutre'}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-[#4E5751] hidden md:table-cell">
                            <span className="font-medium text-[#181C19]">{mp.bestOfferName}</span>{' '}
                            <span className="text-[#656E68]">({formatEur(mp.bestCost)})</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#F7F5F1] border-t border-[#DDD7CE] font-bold text-[#181C19]">
                      <td className="py-2.5 px-4">
                        Total ({analytics.monthlyProfitability.length} mois)
                      </td>
                      <td className="py-2.5 px-3 text-right">{analytics.summary.totalKwh} kWh</td>
                      <td className="py-2.5 px-3 hidden sm:table-cell" />
                      <td className="py-2.5 px-3 text-right">
                        {formatEur(analytics.currentTariff?.periodTotalCost ?? 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {formatEur(selectedCompareOffer.periodTotalCost)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right ${
                          selectedCompareOffer.savingsVsCurrentPeriod >= 0
                            ? 'text-[#1F5B43]'
                            : 'text-[#B23A3A]'
                        }`}
                      >
                        {formatSignedEur(selectedCompareOffer.savingsVsCurrentPeriod)}
                      </td>
                      <td colSpan={2} className="py-2.5 px-4 text-[11px] font-medium text-[#4E5751]">
                        Hiver : {formatSignedEur(selectedCompareOffer.periodSummary.winterDeltaEur)} · Été :{' '}
                        {formatSignedEur(selectedCompareOffer.periodSummary.summerDeltaEur)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {/* 3. Mathematical Breakeven Thresholds */}
          {analytics.breakevens.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="font-serif-display text-base font-bold text-[#181C19]">
                Seuils de rentabilité (grille {powerKva} kVA)
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {analytics.breakevens.map((bk) => (
                  <div
                    key={bk.id}
                    className="bg-white rounded-xl border border-[#E4DFD7] p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-[#181C19]">{bk.label}</div>
                        <div className="text-[11px] text-[#656E68]">{bk.comparison}</div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-bold tabular-nums shrink-0 ${
                          bk.isProfitable
                            ? 'bg-[#EAF3EE] text-[#1F5B43]'
                            : 'bg-[#FDF1F1] text-[#B23A3A]'
                        }`}
                      >
                        {bk.marginLabel}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
                      <span className="text-[#525B55]">
                        Seuil : <strong className="text-[#181C19]">{bk.thresholdLabel}</strong>
                      </span>
                      <span className="text-[#525B55]">
                        Constaté : <strong className="text-[#181C19]">{bk.measuredLabel}</strong>
                      </span>
                    </div>
                    <p className="text-[11px] text-[#5D6660] leading-relaxed">{bk.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 3: ÉVOLUTIONS TARIFAIRES & MARCHÉ ==================== */}
      {subTab === 'market' && analytics && (
        <div className="space-y-4">
          {/* Historical Price Chart (2024 - 2026) */}
          <div className="bg-white rounded-xl border border-[#E4DFD7] p-4 sm:p-5 space-y-3">
            <div>
              <h2 className="font-serif-display text-base sm:text-lg font-bold text-[#181C19]">
                Évolution des prix TTC du kWh (2024 – 2026 · repère 6 kVA)
              </h2>
              <p className="text-xs text-[#656E68]">
                Comparaison des révisions réglementées (TRV CRE) et des offres de marché EDF Zen.
              </p>
            </div>
            <TariffHistoryChart history={analytics.tariffHistory} />
          </div>

          {/* Chronological Table of Revisions */}
          <div className="bg-white rounded-xl border border-[#E4DFD7] overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#EFEBE4]">
              <h3 className="font-serif-display text-base font-bold text-[#181C19]">
                Historique des grilles tarifaires (6 kVA TTC)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="bg-[#F9F7F4] border-b border-[#E8E3DB] text-[11px] text-[#5D6660] font-semibold">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-3 text-right">Abo / mois</th>
                    <th className="py-2.5 px-3 text-right">TRV Base</th>
                    <th className="py-2.5 px-3 text-right">TRV HP / HC</th>
                    <th className="py-2.5 px-3 text-right">Seuil HC</th>
                    <th className="py-2.5 px-3 text-right">Tempo B / R HP</th>
                    <th className="py-2.5 px-3 text-right">Zen Online</th>
                    <th className="py-2.5 px-3 text-right">Zen Fixe</th>
                    <th className="py-2.5 px-4 hidden lg:table-cell">Fait marquant</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1EDE6]">
                  {analytics.tariffHistory.map((h) => (
                    <tr key={h.id} className="hover:bg-[#FAF8F5]">
                      <td className="py-2.5 px-4 font-semibold text-[#181C19] whitespace-nowrap">
                        {h.label}
                      </td>
                      <td className="py-2.5 px-3 text-right">{h.sub6Monthly.toFixed(2)} €</td>
                      <td className="py-2.5 px-3 text-right font-semibold">{h.baseKwh.toFixed(4)} €</td>
                      <td className="py-2.5 px-3 text-right">
                        {h.hpKwh.toFixed(4)} / {h.hcKwh.toFixed(4)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-[#1F5B43] font-medium">
                        {h.hphcBreakevenPct.toFixed(1)} %
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {h.tempoBlueHp.toFixed(4)} / {h.tempoRedHp.toFixed(4)}
                      </td>
                      <td className="py-2.5 px-3 text-right">{h.zenOnlineBase.toFixed(4)} €</td>
                      <td className="py-2.5 px-3 text-right">{h.zenFixeBase.toFixed(4)} €</td>
                      <td className="py-2.5 px-4 text-[11px] text-[#525B55] hidden lg:table-cell">
                        {h.event}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Market Sensitivity Stress-Test (±10% kWh revision) */}
          {hasData && analytics.tariffs.length > 0 && (
            <div className="bg-white rounded-xl border border-[#E4DFD7] overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-[#EFEBE4]">
                <h3 className="font-serif-display text-base font-bold text-[#181C19]">
                  Exposition aux révisions tarifaires — test de sensibilité (±10 % sur le kWh)
                </h3>
                <p className="text-[11px] text-[#656E68]">
                  Impact annuel estimé sur votre profil ({analytics.summary.annualProjectedKwh.toLocaleString('fr-FR')} kWh/an projetés). Sur un prix fixe HT, seuls l’acheminement et les taxes (~35 % du kWh TTC) varient.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="bg-[#F9F7F4] border-b border-[#E8E3DB] text-[11px] text-[#5D6660] font-semibold">
                      <th className="py-2.5 px-4">Offre</th>
                      <th className="py-2.5 px-3">Régime contractuel</th>
                      <th className="py-2.5 px-3 text-right">Actuel / an</th>
                      <th className="py-2.5 px-3 text-right">Scénario -10 %</th>
                      <th className="py-2.5 px-3 text-right">Scénario +10 %</th>
                      <th className="py-2.5 px-4 hidden md:table-cell">Mécanisme de révision</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1EDE6]">
                    {analytics.tariffs.slice(0, 8).map((t) => (
                      <tr key={t.tariffId} className="hover:bg-[#FAF8F5]">
                        <td className="py-2.5 px-4 font-semibold text-[#181C19]">{t.name}</td>
                        <td className="py-2.5 px-3 text-[#4E5751]">{t.regimeLabel}</td>
                        <td className="py-2.5 px-3 text-right font-semibold">
                          {formatEur(t.annualProjectedCost, 0)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-[#1F5B43]">
                          {formatEur(t.annualProjectedCost + t.sensitivityMinus10Eur, 0)} (
                          {formatSignedEur(t.sensitivityMinus10Eur, 0)})
                        </td>
                        <td className="py-2.5 px-3 text-right text-[#B23A3A]">
                          {formatEur(t.annualProjectedCost + t.sensitivityPlus10Eur, 0)} (
                          {formatSignedEur(t.sensitivityPlus10Eur, 0)})
                        </td>
                        <td className="py-2.5 px-4 text-[11px] text-[#525B55] hidden md:table-cell">
                          {t.revisionRule}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 4: CONTRATS ==================== */}
      {subTab === 'tariffs' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs sm:text-sm text-[#525B55]">
              Grilles TTC 2026 (repère 6 kVA, ajustement automatique selon la puissance choisie).
            </p>
            <button
              type="button"
              onClick={() => setShowAddTariff((v) => !v)}
              className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#181C19] text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Ajouter un contrat
            </button>
          </div>

          {showAddTariff && (
            <form
              onSubmit={(e) => void handleCreateTariff(e)}
              className="bg-white rounded-xl border border-[#CFC9BF] p-4 sm:p-5 space-y-3"
            >
              <div className="text-sm font-bold text-[#181C19]">Nouveau contrat personnalisé</div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={tName}
                  onChange={(e) => setTName(e.target.value)}
                  placeholder="Nom de l’offre"
                  className="sm:col-span-2 px-3 py-2 rounded-lg border border-[#D8D2C8] text-sm"
                  required
                />
                <input
                  type="text"
                  value={tProvider}
                  onChange={(e) => setTProvider(e.target.value)}
                  placeholder="Fournisseur"
                  className="px-3 py-2 rounded-lg border border-[#D8D2C8] text-sm"
                />
                <select
                  value={tType}
                  onChange={(e) =>
                    setTType(e.target.value as 'base' | 'hphc' | 'tempo' | 'weekend')
                  }
                  className="px-3 py-2 rounded-lg border border-[#D8D2C8] text-sm bg-white"
                >
                  <option value="base">Base (prix unique)</option>
                  <option value="hphc">HP / HC</option>
                  <option value="weekend">Week-End</option>
                  <option value="tempo">Tempo</option>
                </select>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] text-[#656E68] mb-1">Puissance (kVA)</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={tKva}
                    onChange={(e) => setTKva(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8D2C8] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#656E68] mb-1">Abo €/mois TTC</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={tSub}
                    onChange={(e) => setTSub(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D8D2C8] text-sm"
                  />
                </div>
                {tType === 'base' && (
                  <div>
                    <label className="block text-[11px] text-[#656E68] mb-1">Prix €/kWh TTC</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={tBase}
                      onChange={(e) => setTBase(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#D8D2C8] text-sm"
                    />
                  </div>
                )}
                {(tType === 'hphc' || tType === 'weekend') && (
                  <div>
                    <label className="block text-[11px] text-[#656E68] mb-1">
                      {tType === 'weekend' ? 'Semaine €/kWh' : 'HP €/kWh'}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={tHp}
                      onChange={(e) => setTHp(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#D8D2C8] text-sm"
                    />
                  </div>
                )}
                {tType === 'hphc' && (
                  <div>
                    <label className="block text-[11px] text-[#656E68] mb-1">HC €/kWh</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={tHc}
                      onChange={(e) => setTHc(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#D8D2C8] text-sm"
                    />
                  </div>
                )}
                {tType === 'weekend' && (
                  <div>
                    <label className="block text-[11px] text-[#656E68] mb-1">Week-End €/kWh</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={tWeekend}
                      onChange={(e) => setTWeekend(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#D8D2C8] text-sm"
                    />
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddTariff(false)}
                  className="px-3 py-2 rounded-lg text-xs text-[#656E68] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#1F5B43] text-white cursor-pointer"
                >
                  Enregistrer
                </button>
              </div>
            </form>
          )}

          <div className="bg-white rounded-xl border border-[#E4DFD7] divide-y divide-[#F1EDE6]">
            {tariffs.map((t) => (
              <div
                key={t.id}
                className="p-3.5 sm:p-4 flex items-center justify-between gap-3 tabular-nums"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-semibold text-[#181C19]">{t.name}</span>
                    {t.is_current === 1 && (
                      <span className="px-1.5 py-0.5 rounded bg-[#181C19] text-white text-[10px] font-semibold">
                        Actuel
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[#525B55] mt-0.5">
                    {t.subscription_monthly.toFixed(2)} €/mois
                    {t.price_base ? ` · ${t.price_base.toFixed(4)} €/kWh` : ''}
                    {t.price_hp ? ` · HP ${t.price_hp.toFixed(4)} €` : ''}
                    {t.price_hc ? ` / HC ${t.price_hc.toFixed(4)} €` : ''}
                    {t.price_weekend ? ` / WE ${t.price_weekend.toFixed(4)} €` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {t.is_current !== 1 && (
                    <button
                      type="button"
                      onClick={() => void handleSetCurrentTariff(t.id)}
                      className="px-3 py-1.5 rounded-lg border border-[#D8D2C8] hover:border-[#181C19] text-xs font-semibold text-[#2E3530] cursor-pointer"
                    >
                      Définir actuel
                    </button>
                  )}
                  {!t.code && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteTariff(t.id)}
                      aria-label={`Supprimer ${t.name}`}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-[#8B938D] hover:text-[#B23A3A] hover:bg-[#FDF1F1] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default EnergyPage;
