import { db, getSetting, setSetting } from '../db.js';
import { addDays, getTodayDateStr } from '../utils/dates.js';

export type EnergyTariffType =
  | 'base'
  | 'hphc'
  | 'tempo'
  | 'weekend'
  | 'weekend_hc'
  | 'weekend_plus'
  | 'weekend_plus_hc'
  | 'zen_flex';

export interface EnergyTariffRow {
  id: number;
  code: string | null;
  name: string;
  provider: string;
  type: EnergyTariffType;
  power_kva: number;
  subscription_monthly: number;
  price_base: number | null;
  price_hp: number | null;
  price_hc: number | null;
  price_tempo_blue_hc: number | null;
  price_tempo_blue_hp: number | null;
  price_tempo_white_hc: number | null;
  price_tempo_white_hp: number | null;
  price_tempo_red_hc: number | null;
  price_tempo_red_hp: number | null;
  price_weekend: number | null;
  hc_ranges: string;
  is_current: number;
  enabled: number;
  notes: string;
}

export interface ReadingRow {
  ts: string;
  date: string;
  hour: number;
  minute: number;
  dow: number; // 0 = Sun, 1 = Mon ... 6 = Sat
  kwh: number;
  power_w: number;
  step_minutes: number;
  source: string;
}

export interface DailyRow {
  date: string;
  kwh: number;
  max_power_va: number | null;
  source: string;
}

// Monthly subscription reference deltas by kVA relative to 6 kVA (TTC EUR/month, EDF grilles fin 2026)
const KVA_SUBSCRIPTION_DELTA: Record<number, number> = {
  3: -3.46,
  6: 0,
  9: 4.02,
  12: 7.90,
  15: 11.54,
};

function adjustedMonthlySubscription(baseSubAtTariffKva: number, tariffKva: number, targetKva: number): number {
  const fromDelta = KVA_SUBSCRIPTION_DELTA[tariffKva] ?? 0;
  const toDelta = KVA_SUBSCRIPTION_DELTA[targetKva] ?? 0;
  return Math.max(8, Number((baseSubAtTariffKva - fromDelta + toDelta).toFixed(2)));
}

/**
 * Parses HC range string like "22:00-06:00" or "00:30-06:30,12:30-14:30"
 */
export function parseHcRanges(rangesStr: string): Array<[number, number]> {
  const result: Array<[number, number]> = [];
  for (const part of (rangesStr || '22:00-06:00').split(/[,;+/]+/)) {
    const m = part.trim().match(/^(\d{1,2})[:h](\d{2})\s*-\s*(\d{1,2})[:h](\d{2})$/);
    if (!m) continue;
    const startMin = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    const endMin = parseInt(m[3], 10) * 60 + parseInt(m[4], 10);
    result.push([startMin, endMin]);
  }
  return result.length > 0 ? result : [[22 * 60, 6 * 60]];
}

export function isMinuteInRanges(minuteOfDay: number, ranges: Array<[number, number]>): boolean {
  for (const [start, end] of ranges) {
    if (start < end) {
      if (minuteOfDay >= start && minuteOfDay < end) return true;
    } else {
      // Crosses midnight (e.g. 22:00-06:00)
      if (minuteOfDay >= start || minuteOfDay < end) return true;
    }
  }
  return false;
}

// Fixed French public holidays (MM-DD) for Zen Week-End estimation
const FIXED_FR_HOLIDAYS = new Set([
  '01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25',
]);

function isWeekendOrHoliday(dateStr: string, dow: number): boolean {
  if (dow === 0 || dow === 6) return true;
  return FIXED_FR_HOLIDAYS.has(dateStr.slice(5));
}

/**
 * Deterministic seasonal fallback for Tempo color when not yet synced from api-couleur-tempo.fr
 */
function fallbackTempoColor(dateStr: string, dow: number): 'BLUE' | 'WHITE' | 'RED' {
  const month = parseInt(dateStr.slice(5, 7), 10);
  const day = parseInt(dateStr.slice(8, 10), 10);
  // Tempo Red never occurs on Sundays or weekends
  if (dow === 0) return 'BLUE';
  // Winter peak (Dec, Jan, Feb): ~22 Red days on weekdays
  if ((month === 1 || month === 2 || month === 12) && dow >= 1 && dow <= 5) {
    const hash = (month * 31 + day * 7) % 10;
    if (hash <= 2) return 'RED';
    if (hash <= 6) return 'WHITE';
    return 'BLUE';
  }
  // Shoulder winter (Nov, Mar): ~white days
  if ((month === 11 || month === 3) && dow !== 0) {
    const hash = (month * 17 + day * 5) % 10;
    if (hash <= 3) return 'WHITE';
  }
  return 'BLUE';
}

export async function syncTempoCalendar(): Promise<{ synced: number; source: string }> {
  const url = 'https://www.api-couleur-tempo.fr/api/joursTempo';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as Array<{ dateJour?: string; codeJour?: number }>;
    if (!Array.isArray(data)) throw new Error('Format Tempo inattendu');

    const upsert = db.prepare(
      'INSERT INTO energy_tempo_days (date, color) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET color = excluded.color'
    );
    let synced = 0;
    const tx = db.transaction(() => {
      for (const item of data) {
        if (!item.dateJour || !/^\d{4}-\d{2}-\d{2}$/.test(item.dateJour)) continue;
        const color =
          item.codeJour === 1 ? 'BLUE' : item.codeJour === 2 ? 'WHITE' : item.codeJour === 3 ? 'RED' : null;
        if (!color) continue;
        upsert.run(item.dateJour, color);
        synced++;
      }
    });
    tx();
    return { synced, source: 'api-couleur-tempo.fr' };
  } finally {
    clearTimeout(timeout);
  }
}

function parseFrenchNumber(raw: string): number {
  const cleaned = raw.trim().replace(/\s/g, '').replace(',', '.');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

function parseTimestamp(raw: string): { ts: string; date: string; hour: number; minute: number; dow: number } | null {
  const s = raw.trim().replace(/^"|"$/g, '');
  if (!s) return null;

  // ISO-like: 2025-11-15T08:30:00+01:00 or 2025-11-15 08:30:00
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})/);
  if (m) {
    const [, y, mo, d, h, mi] = m;
    const date = `${y}-${mo}-${d}`;
    const hour = parseInt(h, 10);
    const minute = parseInt(mi, 10);
    const dow = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d))).getUTCDay();
    return { ts: `${date}T${h}:${mi}:00`, date, hour, minute, dow };
  }

  // French DD/MM/YYYY HH:mm(:ss)
  m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})/);
  if (m) {
    const [, d, mo, y, h, mi] = m;
    const date = `${y}-${mo}-${d}`;
    const hour = parseInt(h, 10);
    const minute = parseInt(mi, 10);
    const dow = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d))).getUTCDay();
    return { ts: `${date}T${h}:${mi}:00`, date, hour, minute, dow };
  }

  return null;
}

function parseDateOnly(raw: string): string | null {
  const s = raw.trim().replace(/^"|"$/g, '');
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

export interface ImportSummary {
  kind: 'load_curve' | 'daily' | 'pmax';
  insertedReadings: number;
  insertedDays: number;
  dateFrom: string | null;
  dateTo: string | null;
  detectedUnit: string;
  stepMinutes: number;
}

/**
 * Parses and stores Enedis CSV (load curve, daily consumption, or Pmax) or JSON export.
 */
export function importEnergyText(rawText: string, source = 'csv'): ImportSummary {
  const text = rawText.replace(/^\uFEFF/, '').trim();
  if (!text) throw new Error('Le fichier ou contenu est vide.');

  // 1. JSON format (Conso API v2 grandeur[].points[], MyElectricalData / Enedis v5 interval_reading)
  if (text.startsWith('{') || text.startsWith('[')) {
    const json = JSON.parse(text) as {
      pas?: string;
      grandeur?: Array<{
        unite?: string;
        grandeurPhysique?: string;
        points?: Array<{ d?: string; v?: string | number }>;
      }>;
      meter_reading?: {
        interval_reading?: Array<{ date: string; value: string | number; interval_length?: string }>;
        reading_type?: { unit?: string };
      };
      interval_reading?: Array<{ date: string; value: string | number; interval_length?: string }>;
      reading_type?: { unit?: string };
    } | Array<{ date?: string; ts?: string; d?: string; value?: string | number; v?: string | number; kwh?: number; power_w?: number }>;

    // Conso API v2 (Enedis Mesure Synchrone V2): { pas, grandeur: [{ unite, points: [{ d, v }] }] }
    if (!Array.isArray(json) && Array.isArray(json.grandeur) && json.grandeur.length > 0) {
      const g = json.grandeur.find((item) => Array.isArray(item.points) && item.points.length > 0);
      if (g && g.points && g.points.length > 0) {
        const unitHint = (g.unite || '').toLowerCase();
        return storeStructuredPoints(
          g.points.map((pt) => ({
            rawDate: String(pt.d || ''),
            rawValue: Number(pt.v),
            intervalLength: json.pas,
          })),
          unitHint,
          source
        );
      }
    }

    const readingsArr = Array.isArray(json)
      ? json
      : json.meter_reading?.interval_reading || json.interval_reading || [];
    const unitHint = Array.isArray(json)
      ? ''
      : (json.meter_reading?.reading_type?.unit || json.reading_type?.unit || '').toLowerCase();

    if (readingsArr.length === 0) {
      throw new Error('Aucune donnée de consommation trouvée dans ce JSON.');
    }
    return storeStructuredPoints(
      readingsArr.map((r) => ({
        rawDate: String((r as { date?: string; ts?: string; d?: string }).date || (r as { ts?: string }).ts || (r as { d?: string }).d || ''),
        rawValue: Number((r as { value?: string | number; v?: string | number; kwh?: number; power_w?: number }).value ?? (r as { v?: string | number }).v ?? (r as { kwh?: number }).kwh ?? (r as { power_w?: number }).power_w),
        intervalLength: (r as { interval_length?: string }).interval_length,
      })),
      unitHint,
      source
    );
  }

  // 2. CSV / TSV format (Enedis exports)
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) {
    throw new Error('Fichier CSV trop court (au moins 2 lignes attendues).');
  }

  // Detect delimiter (; or , or \t) from an actual data row containing both a date and a delimiter
  const firstDataLineIdx = lines.findIndex(
    (l) => /[;\t,]/.test(l) && /\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4}/.test(l)
  );
  const sampleLine =
    (firstDataLineIdx >= 0 ? lines[firstDataLineIdx] : undefined) ||
    lines.find((l) => /[;\t]/.test(l)) ||
    lines[1] ||
    lines[0];
  const delimiter = sampleLine.includes(';') ? ';' : sampleLine.includes('\t') ? '\t' : ',';

  // Inspect header line immediately before data first, then top metadata (excluding subscribed power)
  const headerLine = firstDataLineIdx > 0 ? lines[firstDataLineIdx - 1].toLowerCase() : lines[0].toLowerCase();
  const firstFewClean = lines
    .slice(0, 12)
    .filter((l) => !/puissance\s+souscrite/i.test(l))
    .join('\n')
    .toLowerCase();
  const isPmaxFile =
    headerLine.includes('puissance max') ||
    headerLine.includes('pmax') ||
    firstFewClean.includes('puissance max') ||
    firstFewClean.includes('pmax') ||
    headerLine.includes('(va)') ||
    headerLine.includes('(kva)');

  const detectUnit = (scope: string): string => {
    if (scope.includes('(kwh)') || /\bkwh\b/.test(scope)) return 'kwh';
    if (scope.includes('(wh)') || /\bwh\b/.test(scope)) return 'wh';
    if (scope.includes('(kva)') || /\bkva\b/.test(scope)) return 'kva';
    if (scope.includes('(va)') || /\bva\b/.test(scope)) return 'va';
    if (scope.includes('(kw)') || /\bkw\b/.test(scope) || scope.includes('courbe de charge')) return 'kw';
    if (scope.includes('(w)') || /\bw\b/.test(scope) || scope.includes('puissance')) return 'w';
    return '';
  };
  const unitHint = detectUnit(headerLine) || detectUnit(firstFewClean);

  const points: Array<{ rawDate: string; rawValue: number }> = [];
  for (const line of lines) {
    const cols = line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ''));
    if (cols.length < 2) continue;
    // Find all columns holding a date or timestamp
    const dateCols: number[] = [];
    for (let i = 0; i < cols.length; i++) {
      if (/^\d{4}-\d{2}-\d{2}/.test(cols[i]) || /^\d{2}\/\d{2}\/\d{4}/.test(cols[i])) {
        dateCols.push(i);
      }
    }
    if (dateCols.length === 0) continue;

    // Skip Enedis metadata rows like "PRM;Date début;Date fin;6 kVA" (2+ date-only columns, no timestamps)
    const allDateOnly = dateCols.length >= 2 && dateCols.every((idx) => parseTimestamp(cols[idx]) === null);
    if (allDateOnly) continue;

    const dateIdx = dateCols[0];
    let rawDate = cols[dateIdx];
    let valueStartIdx = dateCols[dateCols.length - 1] + 1;

    // Handle split Date + Time columns (e.g. "01/12/2026;00:30;1,42")
    if (
      dateCols.length === 1 &&
      parseTimestamp(rawDate) === null &&
      cols[dateIdx + 1] &&
      /^\d{1,2}:\d{2}(:\d{2})?$/.test(cols[dateIdx + 1])
    ) {
      rawDate = `${rawDate} ${cols[dateIdx + 1].padStart(5, '0')}`;
      valueStartIdx = dateIdx + 2;
    }

    // Prefer numeric value columns AFTER date/time columns (avoid picking up a 14-digit PRM in col 0!)
    let val = NaN;
    const tryCol = (rawCol: string) => {
      const cleaned = rawCol.replace(/\s+/g, '');
      // Ignore 14-digit Enedis PRM identifiers
      if (/^\d{13,15}$/.test(cleaned)) return false;
      const n = parseFrenchNumber(rawCol);
      if (Number.isFinite(n) && n >= 0 && n < 1e9) {
        val = n;
        return true;
      }
      return false;
    };
    for (let i = valueStartIdx; i < cols.length; i++) {
      if (tryCol(cols[i])) break;
    }
    if (!Number.isFinite(val)) {
      for (let i = 0; i < dateIdx; i++) {
        if (tryCol(cols[i])) break;
      }
    }
    if (!Number.isFinite(val)) continue;
    points.push({ rawDate, rawValue: val });
  }

  if (points.length === 0) {
    throw new Error(
      'Aucune ligne exploitable détectée. Format attendu : CSV Enedis (Horodate;Valeur) ou Date;Valeur.'
    );
  }

  return storeStructuredPoints(points, isPmaxFile ? (unitHint === 'kva' ? 'kva' : 'va') : unitHint, source);
}

function storeStructuredPoints(
  points: Array<{ rawDate: string; rawValue: number; intervalLength?: string }>,
  unitHint: string,
  source: string
): ImportSummary {
  // Check if points have timestamps (load curve) or date-only (daily / pmax)
  const tsPoints = points
    .map((p) => ({ parsed: parseTimestamp(p.rawDate), val: p.rawValue, intervalLength: p.intervalLength }))
    .filter(
      (p): p is { parsed: NonNullable<ReturnType<typeof parseTimestamp>>; val: number; intervalLength: string | undefined } =>
        p.parsed !== null
    );

  if (tsPoints.length >= points.length * 0.5 && tsPoints.length > 0) {
    // Infer step_minutes from consecutive timestamps (default 30)
    let stepMinutes = 30;
    if (tsPoints[0].intervalLength === 'PT15M') stepMinutes = 15;
    else if (tsPoints[0].intervalLength === 'PT60M' || tsPoints[0].intervalLength === 'PT1H') stepMinutes = 60;
    else if (tsPoints.length >= 2) {
      const sortedTs = [...tsPoints].sort((a, b) => a.parsed.ts.localeCompare(b.parsed.ts));
      const diffs: number[] = [];
      for (let i = 1; i < Math.min(sortedTs.length, 40); i++) {
        const d1 = Date.parse(sortedTs[i - 1].parsed.ts + 'Z');
        const d2 = Date.parse(sortedTs[i].parsed.ts + 'Z');
        const diffMin = Math.round((d2 - d1) / 60000);
        if (diffMin > 0 && diffMin <= 120) diffs.push(diffMin);
      }
      if (diffs.length > 0) {
        diffs.sort((a, b) => a - b);
        stepMinutes = diffs[Math.floor(diffs.length / 2)] || 30;
      }
    }

    // Determine unit: W (average power during interval) vs Wh vs kWh
    let unit = unitHint;
    if (!unit) {
      const medianVal = [...tsPoints].map((p) => p.val).sort((a, b) => a - b)[Math.floor(tsPoints.length / 2)];
      // Enedis load curve CSV is in W (average power, typically 100..6000 W). If < 20, likely kWh per step.
      unit = medianVal > 25 ? 'w' : 'kwh';
    }

    const upsertReading = db.prepare(`
      INSERT INTO energy_readings (ts, date, hour, minute, dow, kwh, power_w, step_minutes, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(ts) DO UPDATE SET
        kwh = excluded.kwh,
        power_w = excluded.power_w,
        step_minutes = excluded.step_minutes,
        source = excluded.source
    `);

    const touchedDates = new Set<string>();
    const tx = db.transaction(() => {
      for (const p of tsPoints) {
        let kwh = 0;
        let powerW = 0;
        const hours = stepMinutes / 60;
        if (unit === 'kwh') {
          kwh = Math.max(0, p.val);
          powerW = hours > 0 ? (kwh * 1000) / hours : 0;
        } else if (unit === 'wh') {
          kwh = Math.max(0, p.val) / 1000;
          powerW = hours > 0 ? p.val / hours : 0;
        } else if (unit === 'kw') {
          powerW = Math.max(0, p.val) * 1000;
          kwh = Math.max(0, p.val) * hours;
        } else {
          // 'w' (Enedis standard load curve: average power in Watts over step_minutes)
          powerW = Math.max(0, p.val);
          kwh = (powerW * hours) / 1000;
        }
        upsertReading.run(
          p.parsed.ts,
          p.parsed.date,
          p.parsed.hour,
          p.parsed.minute,
          p.parsed.dow,
          Number(kwh.toFixed(5)),
          Math.round(powerW),
          stepMinutes,
          source
        );
        touchedDates.add(p.parsed.date);
      }

      // Sync daily aggregates for touched dates (preserving existing max_power_va if higher)
      const aggStmt = db.prepare(`
        SELECT SUM(kwh) as total_kwh, MAX(power_w) as max_w
        FROM energy_readings WHERE date = ?
      `);
      const upsertDaily = db.prepare(`
        INSERT INTO energy_daily (date, kwh, max_power_va, source)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(date) DO UPDATE SET
          kwh = excluded.kwh,
          max_power_va = COALESCE(MAX(energy_daily.max_power_va, excluded.max_power_va), excluded.max_power_va),
          source = excluded.source
      `);
      for (const d of touchedDates) {
        const agg = aggStmt.get(d) as { total_kwh: number; max_w: number } | undefined;
        if (agg) {
          upsertDaily.run(d, Number((agg.total_kwh || 0).toFixed(3)), Math.round(agg.max_w || 0), source);
        }
      }
    });
    tx();

    const sortedDates = [...touchedDates].sort();
    return {
      kind: 'load_curve',
      insertedReadings: tsPoints.length,
      insertedDays: sortedDates.length,
      dateFrom: sortedDates[0] || null,
      dateTo: sortedDates[sortedDates.length - 1] || null,
      detectedUnit: unit.toUpperCase(),
      stepMinutes,
    };
  }

  // Otherwise date-only (daily kWh or daily Pmax VA)
  const dayPoints = points
    .map((p) => ({ date: parseDateOnly(p.rawDate), val: p.rawValue }))
    .filter((p): p is { date: string; val: number } => p.date !== null);

  if (dayPoints.length === 0) {
    throw new Error('Format de date non reconnu dans le fichier.');
  }

  const isPmax = unitHint === 'va' || unitHint === 'kva';
  const tx = db.transaction(() => {
    if (isPmax) {
      const stmt = db.prepare(`
        INSERT INTO energy_daily (date, kwh, max_power_va, source)
        VALUES (?, 0, ?, ?)
        ON CONFLICT(date) DO UPDATE SET max_power_va = excluded.max_power_va
      `);
      for (const p of dayPoints) {
        const va = unitHint === 'kva' ? Math.round(p.val * 1000) : Math.round(p.val);
        stmt.run(p.date, va, source);
      }
    } else {
      const medianVal = [...dayPoints].map((p) => p.val).sort((a, b) => a - b)[Math.floor(dayPoints.length / 2)];
      const isWh = unitHint === 'wh' || (!unitHint && medianVal > 300);
      const stmt = db.prepare(`
        INSERT INTO energy_daily (date, kwh, max_power_va, source)
        VALUES (?, ?, NULL, ?)
        ON CONFLICT(date) DO UPDATE SET kwh = excluded.kwh, source = excluded.source
      `);
      for (const p of dayPoints) {
        const kwh = isWh ? p.val / 1000 : p.val;
        stmt.run(p.date, Number(kwh.toFixed(3)), source);
      }
    }
  });
  tx();

  const sortedDates = dayPoints.map((p) => p.date).sort();
  return {
    kind: isPmax ? 'pmax' : 'daily',
    insertedReadings: 0,
    insertedDays: dayPoints.length,
    dateFrom: sortedDates[0] || null,
    dateTo: sortedDates[sortedDates.length - 1] || null,
    detectedUnit: isPmax ? 'VA' : 'kWh',
    stepMinutes: 1440,
  };
}

/**
 * Syncs Linky data from Conso API (conso.boris.sh) or MyElectricalData (myelectricaldata.fr).
 * Preserves ALL historical 30-min load curves permanently in SQLite (up to 730 days backfill).
 * Walks backwards in 7-day chunks, skipping already-stored historical weeks and stopping cleanly
 * once Enedis returns 4 consecutive empty weeks (before move-in / consent start).
 */
export async function syncFromExternalApi(params: {
  provider: 'conso_api' | 'myelectricaldata';
  prm: string;
  token: string;
  days: number;
}): Promise<{
  loadCurvePoints: number;
  dailyDays: number;
  pmaxDays: number;
  skippedWeeks: number;
  partial: boolean;
}> {
  const { provider, token, days } = params;
  const prm = params.prm.replace(/\s+/g, '');
  if (!/^\d{14}$/.test(prm)) {
    throw new Error('Le numéro PRM / PDL doit contenir exactement 14 chiffres.');
  }

  const endDate = getTodayDateStr();
  const clampedDays = Math.min(Math.max(days, 7), 730);

  const headers: Record<string, string> = {
    Authorization: provider === 'myelectricaldata' ? token : `Bearer ${token}`,
    Accept: 'application/json',
    'User-Agent': 'BenMenage/1.0',
  };

  let loadCurvePoints = 0;
  let dailyDays = 0;
  let pmaxDays = 0;
  let skippedWeeks = 0;
  const syncErrState: { lastHttpError: { status: number; detail: string } | null } = {
    lastHttpError: null,
  };
  let rateLimited = false;

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  async function fetchJson(url: string): Promise<{ ok: boolean; status: number; data: unknown | null; detail?: string }> {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(url, { headers, signal: controller.signal });
      if (!res.ok) {
        let detail = '';
        try {
          const txt = await res.text();
          detail = txt.slice(0, 180);
        } catch {
          // ignore
        }
        if (res.status === 401 || res.status === 403 || res.status === 429 || !syncErrState.lastHttpError) {
          syncErrState.lastHttpError = { status: res.status, detail };
        }
        return { ok: false, status: res.status, data: null, detail };
      }
      return { ok: true, status: res.status, data: await res.json() };
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Erreur réseau';
      if (!syncErrState.lastHttpError) syncErrState.lastHttpError = { status: 0, detail };
      return { ok: false, status: 0, data: null, detail };
    } finally {
      clearTimeout(t);
    }
  }

  async function fetchWithFallback(primaryUrl: string, fallbackUrl?: string): Promise<unknown | null> {
    const r1 = await fetchJson(primaryUrl);
    if (r1.ok) return r1.data;
    if (r1.status === 401) {
      throw new Error('Token API invalide ou expiré (HTTP 401). Régénère un token sur conso.boris.sh.');
    }
    if (r1.status === 403) {
      throw new Error(
        `Accès refusé par Enedis pour le PRM ${prm} (HTTP 403). Vérifie que le consentement est bien validé pour ce compteur.`
      );
    }
    if (r1.status === 429) {
      rateLimited = true;
      return null;
    }
    if (fallbackUrl && (r1.status === 404 || r1.status === 400)) {
      const r2 = await fetchJson(fallbackUrl);
      if (r2.ok) return r2.data;
      if (r2.status === 429) rateLimited = true;
    }
    return null;
  }

  // Enedis load curve API restricts each call to 7 days -> walk backwards across the FULL requested depth (up to 730 days)
  const countChunkStmt = db.prepare(
    'SELECT COUNT(*) as c FROM energy_readings WHERE date >= ? AND date < ?'
  );
  let apiCallCount = 0;
  let consecutiveEmptyChunks = 0;

  for (let daysAgo = 0; daysAgo < clampedDays; daysAgo += 7) {
    if (rateLimited) break;
    const chunkEnd = addDays(endDate, -daysAgo);
    const chunkStart = addDays(endDate, -Math.min(clampedDays, daysAgo + 7));

    // Skip already-archived historical weeks (keep refreshing the latest 7 days so new J-1 arrives)
    if (daysAgo >= 7) {
      const existingCount = (countChunkStmt.get(chunkStart, chunkEnd) as { c: number }).c;
      if (existingCount >= 280) {
        skippedWeeks++;
        consecutiveEmptyChunks = 0;
        continue;
      }
    }

    if (apiCallCount > 0) await sleep(180);
    apiCallCount++;

    const data =
      provider === 'conso_api'
        ? await fetchWithFallback(
            `https://conso.boris.sh/api/courbe_de_charge_consommation?pointId=${encodeURIComponent(prm)}&dateDebut=${chunkStart}&dateFin=${chunkEnd}`,
            `https://conso.boris.sh/api/consumption_load_curve?prm=${encodeURIComponent(prm)}&start=${chunkStart}&end=${chunkEnd}`
          )
        : await fetchWithFallback(
            `https://www.myelectricaldata.fr/consumption_load_curve/${encodeURIComponent(prm)}/start/${chunkStart}/end/${chunkEnd}/`
          );

    let chunkInserted = 0;
    if (data) {
      try {
        const res = importEnergyText(JSON.stringify(data), provider);
        chunkInserted = res.insertedReadings;
        loadCurvePoints += chunkInserted;
      } catch {
        // empty chunk
      }
    }

    if (chunkInserted > 0) {
      consecutiveEmptyChunks = 0;
    } else if (!rateLimited) {
      consecutiveEmptyChunks++;
      // After 4 consecutive empty weeks (~1 month with zero 30-min data), stop walking further back
      if (consecutiveEmptyChunks >= 4 && daysAgo >= 21) break;
    }
  }

  // Daily consumption & Pmax over full requested range (chunked in 365-day windows per Enedis limit)
  for (let daysAgo = 0; daysAgo < clampedDays && !rateLimited; daysAgo += 365) {
    const winEnd = addDays(endDate, -daysAgo);
    const winStart = addDays(endDate, -Math.min(clampedDays, daysAgo + 365));

    await sleep(180);
    const dailyData =
      provider === 'conso_api'
        ? await fetchWithFallback(
            `https://conso.boris.sh/api/consommation_quotidienne?pointId=${encodeURIComponent(prm)}&dateDebut=${winStart}&dateFin=${winEnd}`,
            `https://conso.boris.sh/api/daily_consumption?prm=${encodeURIComponent(prm)}&start=${winStart}&end=${winEnd}`
          )
        : await fetchWithFallback(
            `https://www.myelectricaldata.fr/daily_consumption/${encodeURIComponent(prm)}/start/${winStart}/end/${winEnd}/`
          );
    if (dailyData) {
      try {
        const res = importEnergyText(JSON.stringify(dailyData), provider);
        dailyDays += res.insertedDays;
      } catch {
        // ignore
      }
    }

    if (rateLimited) break;
    await sleep(180);
    const pmaxData =
      provider === 'conso_api'
        ? await fetchWithFallback(
            `https://conso.boris.sh/api/puissance_conso_max_quotidienne?pointId=${encodeURIComponent(prm)}&dateDebut=${winStart}&dateFin=${winEnd}`,
            `https://conso.boris.sh/api/consumption_max_power?prm=${encodeURIComponent(prm)}&start=${winStart}&end=${winEnd}`
          )
        : await fetchWithFallback(
            `https://www.myelectricaldata.fr/consumption_max_power/${encodeURIComponent(prm)}/start/${winStart}/end/${winEnd}/`
          );
    if (pmaxData) {
      try {
        const json = pmaxData as {
          grandeur?: Array<{ unite?: string; points?: Array<{ d?: string; v?: string | number }> }>;
          meter_reading?: { interval_reading?: Array<{ date: string; value: string | number }>; reading_type?: { unit?: string } };
          interval_reading?: Array<{ date: string; value: string | number }>;
        };
        const v2Group = json.grandeur?.find((g) => Array.isArray(g.points) && g.points.length > 0);
        const isKva = (v2Group?.unite || json.meter_reading?.reading_type?.unit || '').toLowerCase() === 'kva';
        const rows: Array<{ date: string; val: number }> = v2Group?.points
          ? v2Group.points.map((p) => ({ date: String(p.d || '').slice(0, 10), val: Number(p.v) }))
          : (json.meter_reading?.interval_reading || json.interval_reading || []).map((r) => ({
              date: String(r.date || '').slice(0, 10),
              val: Number(r.value),
            }));

        const stmt = db.prepare(`
          INSERT INTO energy_daily (date, kwh, max_power_va, source)
          VALUES (?, 0, ?, ?)
          ON CONFLICT(date) DO UPDATE SET max_power_va = excluded.max_power_va
        `);
        const tx = db.transaction(() => {
          for (const row of rows) {
            const va = isKva ? Math.round(row.val * 1000) : Math.round(row.val);
            if (/^\d{4}-\d{2}-\d{2}$/.test(row.date) && Number.isFinite(va) && va > 0) {
              stmt.run(row.date, va, provider);
              pmaxDays++;
            }
          }
        });
        tx();
      } catch {
        // ignore
      }
    }
  }

  if (loadCurvePoints === 0 && dailyDays === 0 && pmaxDays === 0 && skippedWeeks === 0) {
    if (rateLimited) {
      throw new Error('Limite temporaire Conso API atteinte (HTTP 429). Réessaie dans quelques minutes.');
    }
    const errStatus = syncErrState.lastHttpError?.status;
    const statusHint = errStatus ? ` (HTTP ${errStatus})` : '';
    throw new Error(
      `Aucune donnée récupérée depuis l’API${statusHint}. Vérifie ton PRM (14 chiffres), ton token et que le consentement Enedis est actif.`
    );
  }

  const nowIso = new Date().toISOString();
  const summaryLabel = `${loadCurvePoints} pts (30 min) · ${dailyDays} j · ${pmaxDays} Pmax${
    rateLimited ? ' (partiel, recliquez pour poursuivre)' : ''
  }`;
  setSetting('energy_last_sync_at', nowIso);
  setSetting('energy_last_sync_status', rateLimited ? 'partial' : 'ok');
  setSetting('energy_last_sync_summary', summaryLabel);

  return { loadCurvePoints, dailyDays, pmaxDays, skippedWeeks, partial: rateLimited };
}

let energyAutoSyncInFlight = false;

/**
 * Automatic daily background sync (last 7 days of 30-min load curve + daily + Pmax + Tempo)
 */
export async function runScheduledEnergySync(): Promise<{
  synced: boolean;
  message: string;
}> {
  if (energyAutoSyncInFlight) {
    return { synced: false, message: 'Synchro énergie déjà en cours.' };
  }
  const autoEnabled = getSetting('energy_auto_sync', 'true') !== 'false';
  const rawProvider = getSetting('energy_api_provider', 'conso_api');
  const provider: 'conso_api' | 'myelectricaldata' =
    rawProvider === 'myelectricaldata' ? 'myelectricaldata' : 'conso_api';
  const prm = getSetting('energy_prm', '').replace(/\s+/g, '');
  const token = getSetting('energy_api_token', '').trim();

  if (!autoEnabled || !prm || !token) {
    return { synced: false, message: 'Synchro auto non configurée.' };
  }

  energyAutoSyncInFlight = true;
  try {
    const res = await syncFromExternalApi({ provider, prm, token, days: 7 });
    try {
      await syncTempoCalendar();
    } catch {
      // Tempo calendar is optional; never fail Linky sync on Tempo outage
    }
    return {
      synced: true,
      message: `Linky synchronisé (${res.loadCurvePoints} pts 30 min, ${res.dailyDays} j, ${res.pmaxDays} Pmax).`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erreur inconnue';
    setSetting('energy_last_sync_at', new Date().toISOString());
    setSetting('energy_last_sync_status', `error: ${msg.slice(0, 180)}`);
    throw err;
  } finally {
    energyAutoSyncInFlight = false;
  }
}

/**
 * Generates 90 days of realistic 30-min French Linky load curve data for testing/demo
 */
export function seedDemoEnergyData(): ImportSummary {
  const today = getTodayDateStr();
  const totalDays = 90;

  // Deterministic pseudo-random helper
  let seed = 421337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const upsertReading = db.prepare(`
    INSERT INTO energy_readings (ts, date, hour, minute, dow, kwh, power_w, step_minutes, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, 30, 'demo')
    ON CONFLICT(ts) DO UPDATE SET kwh = excluded.kwh, power_w = excluded.power_w, source = 'demo'
  `);
  const upsertDaily = db.prepare(`
    INSERT INTO energy_daily (date, kwh, max_power_va, source)
    VALUES (?, ?, ?, 'demo')
    ON CONFLICT(date) DO UPDATE SET kwh = excluded.kwh, max_power_va = excluded.max_power_va, source = 'demo'
  `);

  let count = 0;
  const dateFrom = addDays(today, -totalDays);
  const dateTo = addDays(today, -1);

  const tx = db.transaction(() => {
    for (let offset = totalDays; offset >= 1; offset--) {
      const dateStr = addDays(today, -offset);
      const [y, m, d] = dateStr.split('-').map(Number);
      const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      const isWeekend = dow === 0 || dow === 6;
      // Seasonal heating factor (higher in winter months Nov-Mar)
      const winterFactor = m === 12 || m === 1 || m === 2 ? 1.45 : m === 11 || m === 3 ? 1.2 : 0.85;

      let dayKwh = 0;
      let dayMaxW = 0;

      // Occasional laundry / dishwasher / oven slots
      const hasLaundry = rand() < (isWeekend ? 0.65 : 0.35);
      const laundryHour = isWeekend ? 10 : 19;
      const hasDishwasher = rand() < 0.7;
      const dishwasherHour = rand() < 0.45 ? 23 : 20;

      for (let h = 0; h < 24; h++) {
        for (const mi of [0, 30]) {
          // Base standby: fridge + internet box + VMC + standby (~135-190 W)
          let w = 145 + (rand() - 0.5) * 45;
          // Water heater (chauffe-eau) heating cycle at night (01:30 - 04:00)
          if ((h === 1 && mi === 30) || h === 2 || (h === 3 && mi === 0)) {
            w += 1550 + rand() * 250;
          }
          // Morning routine (07:00 - 08:30)
          if (h === 7 || (h === 8 && mi === 0)) {
            w += (isWeekend ? 250 : 650) + rand() * 350;
          }
          // Daytime background / remote work
          if (h >= 9 && h <= 17) {
            w += (isWeekend ? 420 : 210) * winterFactor + rand() * 180;
          }
          // Lunch cooking on weekend
          if (isWeekend && (h === 12 || (h === 13 && mi === 0))) {
            w += 1100 + rand() * 600;
          }
          // Evening peak: cooking, TV, lighting, heating (18:30 - 22:00)
          if ((h === 18 && mi === 30) || (h >= 19 && h <= 21)) {
            w += (980 * winterFactor) + rand() * 650;
          }
          if (h === 22) {
            w += 380 * winterFactor + rand() * 180;
          }
          // Appliances
          if (hasLaundry && (h === laundryHour || (h === laundryHour + 1 && mi === 0))) {
            w += 1350 + rand() * 450;
          }
          if (hasDishwasher && (h === dishwasherHour || (h === dishwasherHour + 1 && mi === 0))) {
            w += 1200 + rand() * 350;
          }
          // Occasional high spike (oven + induction + kettle)
          if (h === 19 && mi === 30 && rand() < 0.12) {
            w += 2100 + rand() * 900;
          }

          const powerW = Math.round(w);
          const kwh = Number(((powerW * 0.5) / 1000).toFixed(5));
          const ts = `${dateStr}T${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}:00`;
          upsertReading.run(ts, dateStr, h, mi, dow, kwh, powerW);
          dayKwh += kwh;
          if (powerW > dayMaxW) dayMaxW = powerW;
          count++;
        }
      }
      // Pmax VA is slightly higher than 30-min average W (instantaneous peaks ~1.18x)
      upsertDaily.run(dateStr, Number(dayKwh.toFixed(3)), Math.round(dayMaxW * 1.18));
    }
  });
  tx();

  return {
    kind: 'load_curve',
    insertedReadings: count,
    insertedDays: totalDays,
    dateFrom,
    dateTo,
    detectedUnit: 'W',
    stepMinutes: 30,
  };
}

export type ContractRegime = 'TRV' | 'indexe_trv' | 'prix_fixe' | 'marche_libre';

export interface TariffHistoryEntry {
  id: string;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo: string | null;
  label: string;
  event: string;
  sub6Monthly: number;
  baseKwh: number;
  hpKwh: number;
  hcKwh: number;
  tempoBlueHc: number;
  tempoBlueHp: number;
  tempoWhiteHc: number;
  tempoWhiteHp: number;
  tempoRedHc: number;
  tempoRedHp: number;
  tempoSub6Monthly: number;
  zenOnlineBase: number;
  zenOnlineHp: number;
  zenOnlineHc: number;
  zenFixeBase: number;
  zenFixeHp: number;
  zenFixeHc: number;
  zenWeWk: number;
  zenWe: number;
  zenFlexEcoHc: number;
  zenFlexEcoHp: number;
  zenFlexSobHc: number;
  zenFlexSobHp: number;
  marcheM10Base: number;
  hphcBreakevenPct: number;
}

// Historique factuel des grilles TTC France (repère 6 kVA, sources CRE / EDF)
export const TARIFF_HISTORY_PERIODS: TariffHistoryEntry[] = [
  {
    id: '2024-02',
    effectiveFrom: '2024-02-01',
    effectiveTo: '2025-01-31',
    label: 'Fév. 2024',
    event: 'Sortie du bouclier tarifaire (hausse accise) — pic TRV Base à 0,2516 €/kWh.',
    sub6Monthly: 12.66,
    baseKwh: 0.2516,
    hpKwh: 0.2700,
    hcKwh: 0.2068,
    tempoBlueHc: 0.1296,
    tempoBlueHp: 0.1609,
    tempoWhiteHc: 0.1486,
    tempoWhiteHp: 0.1894,
    tempoRedHc: 0.1568,
    tempoRedHp: 0.7562,
    tempoSub6Monthly: 12.62,
    zenOnlineBase: 0.2420,
    zenOnlineHp: 0.2595,
    zenOnlineHc: 0.1992,
    zenFixeBase: 0.2490,
    zenFixeHp: 0.2665,
    zenFixeHc: 0.2045,
    zenWeWk: 0.2810,
    zenWe: 0.2090,
    zenFlexEcoHc: 0.2010,
    zenFlexEcoHp: 0.2680,
    zenFlexSobHc: 0.2680,
    zenFlexSobHp: 0.7800,
    marcheM10Base: 0.2264,
    hphcBreakevenPct: 29.1,
  },
  {
    id: '2025-02',
    effectiveFrom: '2025-02-01',
    effectiveTo: '2025-07-31',
    label: 'Fév. 2025',
    event: 'Chute du TRV (-19,9 % sur Base à 0,2016 €/kWh) — les offres Prix Fixe 2024 deviennent perdantes.',
    sub6Monthly: 13.76,
    baseKwh: 0.2016,
    hpKwh: 0.2146,
    hcKwh: 0.1696,
    tempoBlueHc: 0.1232,
    tempoBlueHp: 0.1494,
    tempoWhiteHc: 0.1391,
    tempoWhiteHp: 0.1730,
    tempoRedHc: 0.1460,
    tempoRedHp: 0.6468,
    tempoSub6Monthly: 13.72,
    zenOnlineBase: 0.1938,
    zenOnlineHp: 0.2063,
    zenOnlineHc: 0.1634,
    zenFixeBase: 0.2105,
    zenFixeHp: 0.2240,
    zenFixeHc: 0.1765,
    zenWeWk: 0.2295,
    zenWe: 0.1715,
    zenFlexEcoHc: 0.1660,
    zenFlexEcoHp: 0.2146,
    zenFlexSobHc: 0.2146,
    zenFlexSobHp: 0.6950,
    marcheM10Base: 0.1814,
    hphcBreakevenPct: 28.9,
  },
  {
    id: '2025-08',
    effectiveFrom: '2025-08-01',
    effectiveTo: '2026-01-31',
    label: 'Août 2025',
    event: 'TVA abonnement portée de 5,5 % à 20 % (+1,73 €/mois en 6 kVA), compensée par une baisse d’accise sur le kWh.',
    sub6Monthly: 15.49,
    baseKwh: 0.1952,
    hpKwh: 0.2081,
    hcKwh: 0.1635,
    tempoBlueHc: 0.1232,
    tempoBlueHp: 0.1494,
    tempoWhiteHc: 0.1391,
    tempoWhiteHp: 0.1730,
    tempoRedHc: 0.1460,
    tempoRedHp: 0.6468,
    tempoSub6Monthly: 15.45,
    zenOnlineBase: 0.1880,
    zenOnlineHp: 0.2004,
    zenOnlineHc: 0.1578,
    zenFixeBase: 0.2040,
    zenFixeHp: 0.2175,
    zenFixeHc: 0.1705,
    zenWeWk: 0.2230,
    zenWe: 0.1668,
    zenFlexEcoHc: 0.1610,
    zenFlexEcoHp: 0.2081,
    zenFlexSobHc: 0.2081,
    zenFlexSobHp: 0.6950,
    marcheM10Base: 0.1757,
    hphcBreakevenPct: 28.9,
  },
  {
    id: '2026-02',
    effectiveFrom: '2026-02-01',
    effectiveTo: '2026-07-31',
    label: 'Fév. 2026',
    event: 'Revalorisation ciblée de Tempo (+6 à +15 %) et élargissement de l’écart HP/HC (seuil HP/HC abaissé à 25,5 %).',
    sub6Monthly: 15.78,
    baseKwh: 0.2001,
    hpKwh: 0.2142,
    hcKwh: 0.1589,
    tempoBlueHc: 0.1325,
    tempoBlueHp: 0.1612,
    tempoWhiteHc: 0.1499,
    tempoWhiteHp: 0.1871,
    tempoRedHc: 0.1575,
    tempoRedHp: 0.7500,
    tempoSub6Monthly: 15.77,
    zenOnlineBase: 0.1925,
    zenOnlineHp: 0.2059,
    zenOnlineHc: 0.1531,
    zenFixeBase: 0.2082,
    zenFixeHp: 0.2231,
    zenFixeHc: 0.1650,
    zenWeWk: 0.2285,
    zenWe: 0.1710,
    zenFlexEcoHc: 0.1595,
    zenFlexEcoHp: 0.2142,
    zenFlexSobHc: 0.2142,
    zenFlexSobHp: 0.7467,
    marcheM10Base: 0.1801,
    hphcBreakevenPct: 25.5,
  },
  {
    id: '2026-08',
    effectiveFrom: '2026-08-01',
    effectiveTo: null,
    label: 'Août 2026',
    event: 'Grilles actuelles TRV & gamme EDF Zen : abonnement 6 kVA à 15,86 €/mois, Base 0,2001 €, HP/HC 0,2142 / 0,1589 €.',
    sub6Monthly: 15.86,
    baseKwh: 0.2001,
    hpKwh: 0.2142,
    hcKwh: 0.1589,
    tempoBlueHc: 0.1356,
    tempoBlueHp: 0.1654,
    tempoWhiteHc: 0.1536,
    tempoWhiteHp: 0.1921,
    tempoRedHc: 0.1615,
    tempoRedHp: 0.7295,
    tempoSub6Monthly: 15.80,
    zenOnlineBase: 0.1925,
    zenOnlineHp: 0.2059,
    zenOnlineHc: 0.1531,
    zenFixeBase: 0.2082,
    zenFixeHp: 0.2231,
    zenFixeHc: 0.1650,
    zenWeWk: 0.2285,
    zenWe: 0.1710,
    zenFlexEcoHc: 0.1595,
    zenFlexEcoHp: 0.2142,
    zenFlexSobHc: 0.2142,
    zenFlexSobHp: 0.7467,
    marcheM10Base: 0.1801,
    hphcBreakevenPct: 25.5,
  },
];

function getHistoryPeriodForMonth(ym: string): TariffHistoryEntry {
  const refDate = `${ym}-15`;
  for (let i = TARIFF_HISTORY_PERIODS.length - 1; i >= 0; i--) {
    if (refDate >= TARIFF_HISTORY_PERIODS[i].effectiveFrom) {
      return TARIFF_HISTORY_PERIODS[i];
    }
  }
  return TARIFF_HISTORY_PERIODS[0];
}

function getContractMeta(t: EnergyTariffRow): {
  regime: ContractRegime;
  regimeLabel: string;
  revisionRule: string;
  kwhMarketExposure: number; // share of kWh cost exposed to a market/TRV revision (1.0 vs ~0.35 for fixed HT)
} {
  const code = t.code || '';
  if (code === 'edf_base' || code === 'edf_hphc' || code === 'edf_tempo') {
    return {
      regime: 'TRV',
      regimeLabel: 'TRV — Réglementé CRE',
      revisionRule: 'Révisé 2×/an (fév. et août) sur proposition de la CRE.',
      kwhMarketExposure: 1.0,
    };
  }
  if (code.startsWith('edf_zen_online') || code === 'marche_base_m10') {
    return {
      regime: 'indexe_trv',
      regimeLabel: 'Marché — Indexé TRV',
      revisionRule: 'Suit les mouvements du TRV avec décote HT contractuelle (révisable à échéance).',
      kwhMarketExposure: 1.0,
    };
  }
  if (code.startsWith('edf_zen_fixe')) {
    return {
      regime: 'prix_fixe',
      regimeLabel: 'Marché — Prix fixe HT (2 ans)',
      revisionRule: 'Part énergie HT figée 2 ans ; taxes, accise, TURPE et TVA restent variables (~35 % du kWh TTC).',
      kwhMarketExposure: 0.35,
    };
  }
  if (code.startsWith('edf_zen_')) {
    return {
      regime: 'marche_libre',
      regimeLabel: 'Marché — Libre révisable',
      revisionRule: 'Prix fixé librement par le fournisseur, révisable jusqu’à 2×/an avec préavis d’1 mois.',
      kwhMarketExposure: 1.0,
    };
  }
  return {
    regime: 'marche_libre',
    regimeLabel: 'Contrat personnalisé',
    revisionRule: 'Conditions de révision définies par votre contrat fournisseur.',
    kwhMarketExposure: 1.0,
  };
}

function resolveTariffForMonth(
  t: EnergyTariffRow,
  ym: string,
  pricingMode: 'current' | 'historical'
): EnergyTariffRow {
  if (pricingMode === 'current' || !t.code) return t;
  const h = getHistoryPeriodForMonth(ym);
  if (h.id === '2026-08') return t;

  switch (t.code) {
    case 'edf_base':
      return { ...t, subscription_monthly: h.sub6Monthly, price_base: h.baseKwh };
    case 'edf_hphc':
      return { ...t, subscription_monthly: h.sub6Monthly, price_hp: h.hpKwh, price_hc: h.hcKwh };
    case 'edf_tempo':
      return {
        ...t,
        subscription_monthly: h.tempoSub6Monthly,
        price_tempo_blue_hc: h.tempoBlueHc,
        price_tempo_blue_hp: h.tempoBlueHp,
        price_tempo_white_hc: h.tempoWhiteHc,
        price_tempo_white_hp: h.tempoWhiteHp,
        price_tempo_red_hc: h.tempoRedHc,
        price_tempo_red_hp: h.tempoRedHp,
      };
    case 'edf_zen_online_base':
      return { ...t, subscription_monthly: h.sub6Monthly, price_base: h.zenOnlineBase };
    case 'edf_zen_online_hphc':
      return { ...t, subscription_monthly: h.sub6Monthly, price_hp: h.zenOnlineHp, price_hc: h.zenOnlineHc };
    case 'edf_zen_fixe_base':
      return { ...t, subscription_monthly: h.sub6Monthly, price_base: h.zenFixeBase };
    case 'edf_zen_fixe_hphc':
      return { ...t, subscription_monthly: h.sub6Monthly, price_hp: h.zenFixeHp, price_hc: h.zenFixeHc };
    case 'edf_zen_weekend':
      return { ...t, subscription_monthly: h.sub6Monthly, price_hp: h.zenWeWk, price_weekend: h.zenWe };
    case 'edf_zen_weekend_hc':
      return {
        ...t,
        subscription_monthly: h.sub6Monthly,
        price_hp: Number((h.zenWeWk * 1.032).toFixed(4)),
        price_hc: Number((h.zenWe * 1.03).toFixed(4)),
        price_weekend: Number((h.zenWe * 1.03).toFixed(4)),
      };
    case 'edf_zen_weekend_plus':
      return {
        ...t,
        subscription_monthly: h.sub6Monthly,
        price_hp: Number((h.zenWeWk * 0.989).toFixed(4)),
        price_weekend: Number((h.zenWe * 0.989).toFixed(4)),
      };
    case 'edf_zen_weekend_plus_hc':
      return {
        ...t,
        subscription_monthly: h.sub6Monthly,
        price_hp: Number((h.zenWeWk * 1.013).toFixed(4)),
        price_hc: Number((h.zenWe * 1.012).toFixed(4)),
        price_weekend: Number((h.zenWe * 1.012).toFixed(4)),
      };
    case 'edf_zen_flex':
      return {
        ...t,
        subscription_monthly: h.sub6Monthly,
        price_hc: h.zenFlexEcoHc,
        price_hp: h.zenFlexEcoHp,
        price_tempo_red_hc: h.zenFlexSobHc,
        price_tempo_red_hp: h.zenFlexSobHp,
      };
    case 'marche_base_m10':
      return { ...t, subscription_monthly: h.sub6Monthly, price_base: h.marcheM10Base };
    default:
      return t;
  }
}

interface EnergyBuckets {
  days: number;
  calendarDaysInMonth: number;
  totalKwh: number;
  hcKwh: number;
  hpKwh: number;
  weekendKwh: number;
  weekdayKwh: number;
  weekendHcReducedKwh: number;
  weekendHcFullKwh: number;
  weekendPlusReducedKwh: number;
  weekendPlusFullKwh: number;
  weekendPlusHcReducedKwh: number;
  weekendPlusHcFullKwh: number;
  tempoBlueHc: number;
  tempoBlueHp: number;
  tempoWhiteHc: number;
  tempoWhiteHp: number;
  tempoRedHc: number;
  tempoRedHp: number;
  tempoBlueDays: number;
  tempoWhiteDays: number;
  tempoRedDays: number;
  zenFlexEcoHc: number;
  zenFlexEcoHp: number;
  zenFlexSobHc: number;
  zenFlexSobHp: number;
}

function emptyBuckets(calendarDaysInMonth = 30.4375): EnergyBuckets {
  return {
    days: 0,
    calendarDaysInMonth,
    totalKwh: 0,
    hcKwh: 0,
    hpKwh: 0,
    weekendKwh: 0,
    weekdayKwh: 0,
    weekendHcReducedKwh: 0,
    weekendHcFullKwh: 0,
    weekendPlusReducedKwh: 0,
    weekendPlusFullKwh: 0,
    weekendPlusHcReducedKwh: 0,
    weekendPlusHcFullKwh: 0,
    tempoBlueHc: 0,
    tempoBlueHp: 0,
    tempoWhiteHc: 0,
    tempoWhiteHp: 0,
    tempoRedHc: 0,
    tempoRedHp: 0,
    tempoBlueDays: 0,
    tempoWhiteDays: 0,
    tempoRedDays: 0,
    zenFlexEcoHc: 0,
    zenFlexEcoHp: 0,
    zenFlexSobHc: 0,
    zenFlexSobHp: 0,
  };
}

function daysInCalendarMonth(ym: string): number {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return 30;
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function evaluateTariffOnBuckets(params: {
  tariff: EnergyTariffRow;
  buckets: EnergyBuckets;
  selectedKva: number;
  shiftRatio: number;
  redReductionRatio: number;
  bonusLabel: string;
}): {
  subCost: number;
  energyCost: number;
  totalCost: number;
  subMonthly: number;
  breakdown: Record<string, { kwh: number; cost: number }>;
} {
  const { tariff: t, buckets: b, selectedKva, shiftRatio, redReductionRatio, bonusLabel } = params;
  const subMonthly = adjustedMonthlySubscription(t.subscription_monthly, t.power_kva, selectedKva);
  const subCost = subMonthly * (b.days / Math.max(1, b.calendarDaysInMonth));

  const shiftedKwh = b.hpKwh * shiftRatio;
  const simHcKwh = b.hcKwh + shiftedKwh;
  const simHpKwh = Math.max(0, b.hpKwh - shiftedKwh);

  const simTempo = {
    BLUE_HC: b.tempoBlueHc + b.tempoBlueHp * shiftRatio,
    BLUE_HP: b.tempoBlueHp * (1 - shiftRatio),
    WHITE_HC: b.tempoWhiteHc + b.tempoWhiteHp * shiftRatio,
    WHITE_HP: b.tempoWhiteHp * (1 - shiftRatio),
    RED_HC: b.tempoRedHc + b.tempoRedHp * shiftRatio,
    RED_HP: b.tempoRedHp * (1 - shiftRatio) * (1 - redReductionRatio),
  };

  const simZenFlex = {
    ECO_HC: b.zenFlexEcoHc + b.zenFlexEcoHp * shiftRatio,
    ECO_HP: b.zenFlexEcoHp * (1 - shiftRatio),
    SOB_HC: b.zenFlexSobHc + b.zenFlexSobHp * shiftRatio,
    SOB_HP: b.zenFlexSobHp * (1 - shiftRatio) * (1 - redReductionRatio),
  };

  let energyCost = 0;
  const breakdown: Record<string, { kwh: number; cost: number }> = {};

  if (t.type === 'base') {
    const p = t.price_base ?? 0.2001;
    energyCost = b.totalKwh * p;
    breakdown['Base'] = { kwh: Number(b.totalKwh.toFixed(1)), cost: Number(energyCost.toFixed(2)) };
  } else if (t.type === 'hphc') {
    const pHp = t.price_hp ?? 0.2142;
    const pHc = t.price_hc ?? 0.1589;
    const cHp = simHpKwh * pHp;
    const cHc = simHcKwh * pHc;
    energyCost = cHp + cHc;
    breakdown['Heures Pleines'] = { kwh: Number(simHpKwh.toFixed(1)), cost: Number(cHp.toFixed(2)) };
    breakdown['Heures Creuses'] = { kwh: Number(simHcKwh.toFixed(1)), cost: Number(cHc.toFixed(2)) };
  } else if (t.type === 'weekend') {
    const pWk = t.price_hp ?? 0.2285;
    const pWe = t.price_weekend ?? 0.1710;
    const shiftedToWe = b.weekdayKwh * (shiftRatio * 0.5);
    const wkKwh = Math.max(0, b.weekdayKwh - shiftedToWe);
    const weKwh = b.weekendKwh + shiftedToWe;
    const cWk = wkKwh * pWk;
    const cWe = weKwh * pWe;
    energyCost = cWk + cWe;
    breakdown['Semaine'] = { kwh: Number(wkKwh.toFixed(1)), cost: Number(cWk.toFixed(2)) };
    breakdown['Week-End & Fériés'] = { kwh: Number(weKwh.toFixed(1)), cost: Number(cWe.toFixed(2)) };
  } else if (t.type === 'weekend_hc') {
    const pHp = t.price_hp ?? 0.2359;
    const pRed = t.price_weekend ?? t.price_hc ?? 0.1762;
    const shifted = b.weekendHcFullKwh * shiftRatio;
    const fullKwh = Math.max(0, b.weekendHcFullKwh - shifted);
    const redKwh = b.weekendHcReducedKwh + shifted;
    const cFull = fullKwh * pHp;
    const cRed = redKwh * pRed;
    energyCost = cFull + cRed;
    breakdown['HP Semaine'] = { kwh: Number(fullKwh.toFixed(1)), cost: Number(cFull.toFixed(2)) };
    breakdown['HC + WE & Fériés'] = { kwh: Number(redKwh.toFixed(1)), cost: Number(cRed.toFixed(2)) };
  } else if (t.type === 'weekend_plus') {
    const pWk = t.price_hp ?? 0.2259;
    const pRed = t.price_weekend ?? 0.1691;
    const shifted = b.weekendPlusFullKwh * (shiftRatio * 0.5);
    const fullKwh = Math.max(0, b.weekendPlusFullKwh - shifted);
    const redKwh = b.weekendPlusReducedKwh + shifted;
    const cFull = fullKwh * pWk;
    const cRed = redKwh * pRed;
    energyCost = cFull + cRed;
    breakdown['Autres jours'] = { kwh: Number(fullKwh.toFixed(1)), cost: Number(cFull.toFixed(2)) };
    breakdown[`WE + ${bonusLabel} + Fériés`] = { kwh: Number(redKwh.toFixed(1)), cost: Number(cRed.toFixed(2)) };
  } else if (t.type === 'weekend_plus_hc') {
    const pHp = t.price_hp ?? 0.2314;
    const pRed = t.price_weekend ?? t.price_hc ?? 0.1731;
    const shifted = b.weekendPlusHcFullKwh * shiftRatio;
    const fullKwh = Math.max(0, b.weekendPlusHcFullKwh - shifted);
    const redKwh = b.weekendPlusHcReducedKwh + shifted;
    const cFull = fullKwh * pHp;
    const cRed = redKwh * pRed;
    energyCost = cFull + cRed;
    breakdown['HP Autres jours'] = { kwh: Number(fullKwh.toFixed(1)), cost: Number(cFull.toFixed(2)) };
    breakdown[`HC + WE + ${bonusLabel}`] = { kwh: Number(redKwh.toFixed(1)), cost: Number(cRed.toFixed(2)) };
  } else if (t.type === 'zen_flex') {
    const pEcoHc = t.price_hc ?? 0.1595;
    const pEcoHp = t.price_hp ?? 0.2142;
    const pSobHc = t.price_tempo_red_hc ?? 0.2142;
    const pSobHp = t.price_tempo_red_hp ?? 0.7467;
    const cEcoHc = simZenFlex.ECO_HC * pEcoHc;
    const cEcoHp = simZenFlex.ECO_HP * pEcoHp;
    const cSobHc = simZenFlex.SOB_HC * pSobHc;
    const cSobHp = simZenFlex.SOB_HP * pSobHp;
    energyCost = cEcoHc + cEcoHp + cSobHc + cSobHp;
    breakdown['Éco HC (17h/j)'] = { kwh: Number(simZenFlex.ECO_HC.toFixed(1)), cost: Number(cEcoHc.toFixed(2)) };
    breakdown['Éco HP (7h/j)'] = { kwh: Number(simZenFlex.ECO_HP.toFixed(1)), cost: Number(cEcoHp.toFixed(2)) };
    breakdown['Sobriété (20 j)'] = {
      kwh: Number((simZenFlex.SOB_HC + simZenFlex.SOB_HP).toFixed(1)),
      cost: Number((cSobHc + cSobHp).toFixed(2)),
    };
  } else if (t.type === 'tempo') {
    const cBHC = simTempo.BLUE_HC * (t.price_tempo_blue_hc ?? 0.1356);
    const cBHP = simTempo.BLUE_HP * (t.price_tempo_blue_hp ?? 0.1654);
    const cWHC = simTempo.WHITE_HC * (t.price_tempo_white_hc ?? 0.1536);
    const cWHP = simTempo.WHITE_HP * (t.price_tempo_white_hp ?? 0.1921);
    const cRHC = simTempo.RED_HC * (t.price_tempo_red_hc ?? 0.1615);
    const cRHP = simTempo.RED_HP * (t.price_tempo_red_hp ?? 0.7295);
    energyCost = cBHC + cBHP + cWHC + cWHP + cRHC + cRHP;
    breakdown['Bleu (HC+HP)'] = {
      kwh: Number((simTempo.BLUE_HC + simTempo.BLUE_HP).toFixed(1)),
      cost: Number((cBHC + cBHP).toFixed(2)),
    };
    breakdown['Blanc (HC+HP)'] = {
      kwh: Number((simTempo.WHITE_HC + simTempo.WHITE_HP).toFixed(1)),
      cost: Number((cWHC + cWHP).toFixed(2)),
    };
    breakdown['Rouge (HC+HP)'] = {
      kwh: Number((simTempo.RED_HC + simTempo.RED_HP).toFixed(1)),
      cost: Number((cRHC + cRHP).toFixed(2)),
    };
  }

  return {
    subCost,
    energyCost,
    totalCost: subCost + energyCost,
    subMonthly,
    breakdown,
  };
}

export interface LoadCurvePoint {
  ts: string;
  date: string;
  hour: number;
  minute: number;
  powerW: number;
  powerKw: number;
  kwh: number;
  isHc: boolean;
  isWeekend: boolean;
  tempoColor: 'BLUE' | 'WHITE' | 'RED';
  estCostEur: number;
}

export interface EnergyLoadCurveResponse {
  availableDates: string[];
  dateFrom: string | null;
  dateTo: string | null;
  spanDays: number;
  stepMinutes: number;
  points: LoadCurvePoint[];
  stats: {
    totalKwh: number;
    hcKwh: number;
    hpKwh: number;
    hcSharePct: number;
    avgPowerW: number;
    p10PowerW: number;
    p95PowerW: number;
    maxPowerW: number;
    maxPowerTs: string | null;
    estimatedEnergyCostCurrent: number;
  };
}

/**
 * Returns explicit 30-min load curve readings for a selected day or 7 consecutive days.
 */
export function getEnergyLoadCurve(options: {
  date?: string;
  span?: number;
  hcRanges?: string;
}): EnergyLoadCurveResponse {
  const spanDays = options.span === 7 ? 7 : 1;
  const hcRanges = parseHcRanges(options.hcRanges || '22:00-06:00');
  const tempoRanges = parseHcRanges('22:00-06:00');

  const dateRows = db
    .prepare('SELECT DISTINCT date FROM energy_readings ORDER BY date ASC')
    .all() as Array<{ date: string }>;
  const availableDates = dateRows.map((r) => r.date);

  if (availableDates.length === 0) {
    return {
      availableDates: [],
      dateFrom: null,
      dateTo: null,
      spanDays,
      stepMinutes: 30,
      points: [],
      stats: {
        totalKwh: 0,
        hcKwh: 0,
        hpKwh: 0,
        hcSharePct: 0,
        avgPowerW: 0,
        p10PowerW: 0,
        p95PowerW: 0,
        maxPowerW: 0,
        maxPowerTs: null,
        estimatedEnergyCostCurrent: 0,
      },
    };
  }

  const targetDate =
    options.date && availableDates.includes(options.date)
      ? options.date
      : availableDates[availableDates.length - 1];
  const dateFrom = spanDays === 7 ? addDays(targetDate, -6) : targetDate;
  const dateTo = targetDate;

  const rows = db
    .prepare(
      'SELECT ts, date, hour, minute, dow, kwh, power_w, step_minutes, source FROM energy_readings WHERE date >= ? AND date <= ? ORDER BY ts ASC'
    )
    .all(dateFrom, dateTo) as ReadingRow[];

  const tempoRows = db
    .prepare('SELECT date, color FROM energy_tempo_days WHERE date >= ? AND date <= ?')
    .all(dateFrom, dateTo) as Array<{ date: string; color: 'BLUE' | 'WHITE' | 'RED' }>;
  const tempoMap = new Map<string, 'BLUE' | 'WHITE' | 'RED'>();
  for (const r of tempoRows) tempoMap.set(r.date, r.color);

  const currentTariff =
    (db.prepare('SELECT * FROM energy_tariffs WHERE is_current = 1 LIMIT 1').get() as EnergyTariffRow | undefined) ||
    (db.prepare('SELECT * FROM energy_tariffs ORDER BY id ASC LIMIT 1').get() as EnergyTariffRow | undefined);

  const slotUnitPrice = (isHc: boolean, isTempoHc: boolean, isWknd: boolean, tempoColor: 'BLUE' | 'WHITE' | 'RED'): number => {
    if (!currentTariff) return 0.2001;
    if (currentTariff.type === 'base') return currentTariff.price_base ?? 0.2001;
    if (currentTariff.type === 'hphc') return isHc ? (currentTariff.price_hc ?? 0.1589) : (currentTariff.price_hp ?? 0.2142);
    if (currentTariff.type === 'weekend') return isWknd ? (currentTariff.price_weekend ?? 0.1710) : (currentTariff.price_hp ?? 0.2285);
    if (currentTariff.type === 'weekend_hc' || currentTariff.type === 'weekend_plus' || currentTariff.type === 'weekend_plus_hc') {
      return isWknd || isHc ? (currentTariff.price_weekend ?? currentTariff.price_hc ?? 0.1731) : (currentTariff.price_hp ?? 0.2314);
    }
    if (currentTariff.type === 'tempo') {
      if (tempoColor === 'RED') return isTempoHc ? (currentTariff.price_tempo_red_hc ?? 0.1615) : (currentTariff.price_tempo_red_hp ?? 0.7295);
      if (tempoColor === 'WHITE') return isTempoHc ? (currentTariff.price_tempo_white_hc ?? 0.1536) : (currentTariff.price_tempo_white_hp ?? 0.1921);
      return isTempoHc ? (currentTariff.price_tempo_blue_hc ?? 0.1356) : (currentTariff.price_tempo_blue_hp ?? 0.1654);
    }
    return currentTariff.price_base ?? currentTariff.price_hp ?? 0.2001;
  };

  let totalKwh = 0;
  let hcKwh = 0;
  let hpKwh = 0;
  let sumPowerW = 0;
  let maxPowerW = 0;
  let maxPowerTs: string | null = null;
  let estCostTotal = 0;
  const powers: number[] = [];

  const points: LoadCurvePoint[] = rows.map((r) => {
    const minOfDay = r.hour * 60 + r.minute;
    const isHc = isMinuteInRanges(minOfDay, hcRanges);
    const isTempoHc = isMinuteInRanges(minOfDay, tempoRanges);
    const isWknd = isWeekendOrHoliday(r.date, r.dow);
    const tempoColor = tempoMap.get(r.date) || fallbackTempoColor(r.date, r.dow);
    const unitPrice = slotUnitPrice(isHc, isTempoHc, isWknd, tempoColor);
    const estCostEur = r.kwh * unitPrice;

    totalKwh += r.kwh;
    if (isHc) hcKwh += r.kwh;
    else hpKwh += r.kwh;
    sumPowerW += r.power_w;
    powers.push(r.power_w);
    if (r.power_w > maxPowerW) {
      maxPowerW = r.power_w;
      maxPowerTs = r.ts;
    }
    estCostTotal += estCostEur;

    return {
      ts: r.ts,
      date: r.date,
      hour: r.hour,
      minute: r.minute,
      powerW: r.power_w,
      powerKw: Number((r.power_w / 1000).toFixed(3)),
      kwh: Number(r.kwh.toFixed(4)),
      isHc,
      isWeekend: isWknd,
      tempoColor,
      estCostEur: Number(estCostEur.toFixed(4)),
    };
  });

  powers.sort((a, b) => a - b);
  const p10PowerW = powers.length > 0 ? powers[Math.floor(powers.length * 0.1)] : 0;
  const p95PowerW = powers.length > 0 ? powers[Math.floor(powers.length * 0.95)] : 0;

  return {
    availableDates,
    dateFrom,
    dateTo,
    spanDays,
    stepMinutes: rows[0]?.step_minutes || 30,
    points,
    stats: {
      totalKwh: Number(totalKwh.toFixed(2)),
      hcKwh: Number(hcKwh.toFixed(2)),
      hpKwh: Number(hpKwh.toFixed(2)),
      hcSharePct: totalKwh > 0 ? Math.round((hcKwh / totalKwh) * 100) : 0,
      avgPowerW: points.length > 0 ? Math.round(sumPowerW / points.length) : 0,
      p10PowerW,
      p95PowerW,
      maxPowerW,
      maxPowerTs,
      estimatedEnergyCostCurrent: Number(estCostTotal.toFixed(2)),
    },
  };
}

export interface TariffComparisonItem {
  tariffId: number;
  code: string | null;
  name: string;
  provider: string;
  type: EnergyTariffType;
  isCurrent: boolean;
  powerKva: number;
  subscriptionMonthly: number;
  periodSubscriptionCost: number;
  periodEnergyCost: number;
  periodTotalCost: number;
  savingsVsCurrentPeriod: number;
  annualProjectedCost: number;
  effectivePricePerKwh: number;
  savingsVsCurrentAnnual: number;
  breakdown: Record<string, { kwh: number; cost: number }>;
  notes: string;
  regime: ContractRegime;
  regimeLabel: string;
  revisionRule: string;
  sensitivityPlus10Eur: number;
  sensitivityMinus10Eur: number;
  periodSummary: {
    profitableMonths: number;
    losingMonths: number;
    totalMonths: number;
    winterDeltaEur: number;
    summerDeltaEur: number;
    bestMonth: { month: string; deltaEur: number } | null;
    worstMonth: { month: string; deltaEur: number } | null;
  };
}

export interface MonthlyProfitabilityRow {
  month: string;
  days: number;
  kwh: number;
  avgDailyKwh: number;
  hcSharePct: number;
  weekendSharePct: number;
  season: 'winter' | 'summer';
  tempoRedDays: number;
  tempoWhiteDays: number;
  tariffPeriodLabel: string;
  currentCost: number;
  bestOfferId: number | null;
  bestOfferName: string | null;
  bestCost: number;
  maxSavingsEur: number;
  byTariff: Array<{
    tariffId: number;
    code: string | null;
    name: string;
    cost: number;
    deltaVsCurrent: number;
    profitable: boolean;
  }>;
}

export interface BreakevenIndicator {
  id: string;
  label: string;
  comparison: string;
  thresholdLabel: string;
  measuredLabel: string;
  marginLabel: string;
  isProfitable: boolean;
  detail: string;
}

export interface EnergyRecommendation {
  id: string;
  priority: 'high' | 'medium' | 'info';
  category: 'abonnement' | 'puissance' | 'horaire' | 'veille' | 'tempo';
  title: string;
  impactEurYear: number | null;
  description: string;
  action: string;
}

export interface EnergyAnalyticsResult {
  hasData: boolean;
  hasLoadCurve: boolean;
  pricingMode: 'current' | 'historical';
  dataCoverage: {
    days: number;
    monthsCovered: number;
    hasWinter: boolean;
    hasSummer: boolean;
    reliability: 'high' | 'medium' | 'low';
    note: string;
  };
  summary: {
    dateFrom: string | null;
    dateTo: string | null;
    totalDays: number;
    readingsCount: number;
    totalKwh: number;
    avgDailyKwh: number;
    annualProjectedKwh: number;
    hcSharePct: number;
    weekendSharePct: number;
    co2KgAnnual: number;
    tempoSyncedDays: number;
  };
  powerAnalysis: {
    maxPowerVa: number;
    maxPowerKw: number;
    p99PowerW: number;
    recommendedKva: number;
    selectedKva: number;
    daysOver3Kva: number;
    daysOver6Kva: number;
    daysOver9Kva: number;
  };
  baseLoad: {
    watts: number;
    annualKwh: number;
    annualCostEur: number;
    status: 'low' | 'normal' | 'high';
    label: string;
  };
  tariffs: TariffComparisonItem[];
  bestTariff: TariffComparisonItem | null;
  currentTariff: TariffComparisonItem | null;
  monthlyProfitability: MonthlyProfitabilityRow[];
  breakevens: BreakevenIndicator[];
  tariffHistory: TariffHistoryEntry[];
  optimalHcWindows: Array<{
    range: string;
    label: string;
    hcSharePct: number;
    hcKwh: number;
  }>;
  hourlyProfile: Array<{
    hour: number;
    avgPowerW: number;
    maxPowerW: number;
    avgKwh: number;
    isHc: boolean;
  }>;
  weekdayProfile: Array<{
    dow: number;
    label: string;
    avgDailyKwh: number;
    hcSharePct: number;
  }>;
  heatmap: Array<{
    dow: number;
    hour: number;
    avgPowerW: number;
  }>;
  dailySeries: Array<{
    date: string;
    kwh: number;
    hcKwh: number;
    hpKwh: number;
    maxPowerVa: number | null;
    tempoColor: 'BLUE' | 'WHITE' | 'RED';
    isAnomaly: boolean;
  }>;
  monthlySeries: Array<{
    month: string;
    kwh: number;
    avgDailyKwh: number;
    hcSharePct: number;
    estimatedCost: number;
  }>;
  topPeaks: Array<{
    ts: string;
    date: string;
    hour: number;
    minute: number;
    powerW: number;
    kwh: number;
  }>;
  recommendations: EnergyRecommendation[];
}

export function computeEnergyAnalytics(options: {
  from?: string;
  to?: string;
  hcRanges?: string;
  shiftPct?: number;
  redReductionPct?: number;
  powerKva?: number;
  bonusDay?: number;
  pricingMode?: 'current' | 'historical';
}): EnergyAnalyticsResult {
  const pricingMode: 'current' | 'historical' = options.pricingMode === 'historical' ? 'historical' : 'current';
  const hcRangesStr = options.hcRanges || '22:00-06:00';
  const hcRanges = parseHcRanges(hcRangesStr);
  const shiftRatio = Math.min(Math.max((options.shiftPct || 0) / 100, 0), 0.7);
  const redReductionRatio = Math.min(Math.max((options.redReductionPct || 0) / 100, 0), 0.8);
  const bonusDay = options.bonusDay === 1 || options.bonusDay === 3 || options.bonusDay === 5 ? options.bonusDay : 3;

  const whereParts: string[] = [];
  const queryParams: string[] = [];
  if (options.from) {
    whereParts.push('date >= ?');
    queryParams.push(options.from);
  }
  if (options.to) {
    whereParts.push('date <= ?');
    queryParams.push(options.to);
  }
  const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';

  const readings = db
    .prepare(`SELECT ts, date, hour, minute, dow, kwh, power_w, step_minutes, source FROM energy_readings ${whereSql} ORDER BY ts ASC`)
    .all(...queryParams) as ReadingRow[];

  const dailyRows = db
    .prepare(`SELECT date, kwh, max_power_va, source FROM energy_daily ${whereSql} ORDER BY date ASC`)
    .all(...queryParams) as DailyRow[];

  const tariffs = db
    .prepare('SELECT * FROM energy_tariffs WHERE enabled = 1 ORDER BY is_current DESC, id ASC')
    .all() as EnergyTariffRow[];

  const tempoRows = db.prepare('SELECT date, color FROM energy_tempo_days').all() as Array<{
    date: string;
    color: 'BLUE' | 'WHITE' | 'RED';
  }>;
  const tempoMap = new Map<string, 'BLUE' | 'WHITE' | 'RED'>();
  for (const r of tempoRows) tempoMap.set(r.date, r.color);

  const getTempoColor = (date: string, dow: number): 'BLUE' | 'WHITE' | 'RED' =>
    tempoMap.get(date) || fallbackTempoColor(date, dow);

  const hasLoadCurve = readings.length > 0;
  const hasData = hasLoadCurve || dailyRows.length > 0;

  if (!hasData) {
    return {
      hasData: false,
      hasLoadCurve: false,
      pricingMode,
      dataCoverage: {
        days: 0,
        monthsCovered: 0,
        hasWinter: false,
        hasSummer: false,
        reliability: 'low',
        note: 'Aucune donnée de consommation enregistrée.',
      },
      summary: {
        dateFrom: null,
        dateTo: null,
        totalDays: 0,
        readingsCount: 0,
        totalKwh: 0,
        avgDailyKwh: 0,
        annualProjectedKwh: 0,
        hcSharePct: 0,
        weekendSharePct: 0,
        co2KgAnnual: 0,
        tempoSyncedDays: tempoMap.size,
      },
      powerAnalysis: {
        maxPowerVa: 0,
        maxPowerKw: 0,
        p99PowerW: 0,
        recommendedKva: 6,
        selectedKva: options.powerKva || 6,
        daysOver3Kva: 0,
        daysOver6Kva: 0,
        daysOver9Kva: 0,
      },
      baseLoad: {
        watts: 0,
        annualKwh: 0,
        annualCostEur: 0,
        status: 'normal',
        label: 'Aucune donnée',
      },
      tariffs: [],
      bestTariff: null,
      currentTariff: null,
      monthlyProfitability: [],
      breakevens: [],
      tariffHistory: TARIFF_HISTORY_PERIODS,
      optimalHcWindows: [],
      hourlyProfile: [],
      weekdayProfile: [],
      heatmap: [],
      dailySeries: [],
      monthlySeries: [],
      topPeaks: [],
      recommendations: [],
    };
  }

  // Daily and monthly bucket aggregation (strictly coherent between month rows and period totals)
  const dailyMap = new Map<
    string,
    { kwh: number; hcKwh: number; hpKwh: number; maxPowerVa: number | null; dow: number }
  >();
  for (const d of dailyRows) {
    const [y, m, dd] = d.date.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, dd)).getUTCDay();
    dailyMap.set(d.date, {
      kwh: d.kwh,
      hcKwh: d.kwh * 0.3,
      hpKwh: d.kwh * 0.7,
      maxPowerVa: d.max_power_va,
      dow,
    });
  }

  const monthBucketsMap = new Map<string, EnergyBuckets>();
  const getMonthBuckets = (ym: string): EnergyBuckets => {
    let b = monthBucketsMap.get(ym);
    if (!b) {
      b = emptyBuckets(daysInCalendarMonth(ym));
      monthBucketsMap.set(ym, b);
    }
    return b;
  };

  const hourlySumW = new Float64Array(24);
  const hourlySumKwh = new Float64Array(24);
  const hourlyMaxW = new Float64Array(24);
  const hourlyCount = new Uint32Array(24);
  const heatSumW = new Float64Array(7 * 24);
  const heatCount = new Uint32Array(7 * 24);
  const nightPowers: number[] = [];
  const allPowers: number[] = [];

  const tempoRanges = parseHcRanges('22:00-06:00');
  const zenFlexRanges = parseHcRanges('20:00-08:00,13:00-18:00');

  const candidateWindows = [
    { range: '22:00-06:00', label: '22h00 – 06h00 (standard)' },
    { range: '22:30-06:30', label: '22h30 – 06h30' },
    { range: '23:00-07:00', label: '23h00 – 07h00' },
    { range: '23:30-07:30', label: '23h30 – 07h30' },
    { range: '00:30-06:30,12:30-14:30', label: 'Méridiennes (00h30–06h30 + 12h30–14h30)' },
  ].map((w) => ({ ...w, parsed: parseHcRanges(w.range), hcKwh: 0 }));

  const countedDatesInMonth = new Set<string>();
  const recordDayMeta = (date: string, dow: number) => {
    if (countedDatesInMonth.has(date)) return;
    countedDatesInMonth.add(date);
    const mb = getMonthBuckets(date.slice(0, 7));
    mb.days += 1;
    const tColor = getTempoColor(date, dow);
    if (tColor === 'RED') mb.tempoRedDays += 1;
    else if (tColor === 'WHITE') mb.tempoWhiteDays += 1;
    else mb.tempoBlueDays += 1;
  };

  let readingTotalKwh = 0;
  let readingHcKwh = 0;
  let readingTempoHcKwh = 0;
  let readingZenFlexHcKwh = 0;

  if (hasLoadCurve) {
    const readingDates = new Set<string>();
    for (const r of readings) {
      if (!readingDates.has(r.date)) {
        readingDates.add(r.date);
        const existing = dailyMap.get(r.date);
        dailyMap.set(r.date, {
          kwh: 0,
          hcKwh: 0,
          hpKwh: 0,
          maxPowerVa: existing?.maxPowerVa ?? null,
          dow: r.dow,
        });
      }
      recordDayMeta(r.date, r.dow);
      const dEntry = dailyMap.get(r.date)!;
      const mb = getMonthBuckets(r.date.slice(0, 7));
      const minOfDay = r.hour * 60 + r.minute;
      const isHc = isMinuteInRanges(minOfDay, hcRanges);
      const isTempoHc = isMinuteInRanges(minOfDay, tempoRanges);
      const isZenFlexHc = isMinuteInRanges(minOfDay, zenFlexRanges);
      const isWknd = isWeekendOrHoliday(r.date, r.dow);
      const isBonus = r.dow === bonusDay;
      const tColor = getTempoColor(r.date, r.dow);

      readingTotalKwh += r.kwh;
      if (isHc) readingHcKwh += r.kwh;
      if (isTempoHc) readingTempoHcKwh += r.kwh;
      if (isZenFlexHc) readingZenFlexHcKwh += r.kwh;

      dEntry.kwh += r.kwh;
      mb.totalKwh += r.kwh;
      if (isHc) {
        dEntry.hcKwh += r.kwh;
        mb.hcKwh += r.kwh;
      } else {
        dEntry.hpKwh += r.kwh;
        mb.hpKwh += r.kwh;
      }

      if (isWknd) mb.weekendKwh += r.kwh;
      else mb.weekdayKwh += r.kwh;

      if (isWknd || isHc) mb.weekendHcReducedKwh += r.kwh;
      else mb.weekendHcFullKwh += r.kwh;

      if (isWknd || isBonus) mb.weekendPlusReducedKwh += r.kwh;
      else mb.weekendPlusFullKwh += r.kwh;

      if (isWknd || isBonus || isHc) mb.weekendPlusHcReducedKwh += r.kwh;
      else mb.weekendPlusHcFullKwh += r.kwh;

      if (tColor === 'RED') {
        if (isTempoHc) mb.tempoRedHc += r.kwh;
        else mb.tempoRedHp += r.kwh;
        if (isZenFlexHc) mb.zenFlexSobHc += r.kwh;
        else mb.zenFlexSobHp += r.kwh;
      } else if (tColor === 'WHITE') {
        if (isTempoHc) mb.tempoWhiteHc += r.kwh;
        else mb.tempoWhiteHp += r.kwh;
        if (isZenFlexHc) mb.zenFlexEcoHc += r.kwh;
        else mb.zenFlexEcoHp += r.kwh;
      } else {
        if (isTempoHc) mb.tempoBlueHc += r.kwh;
        else mb.tempoBlueHp += r.kwh;
        if (isZenFlexHc) mb.zenFlexEcoHc += r.kwh;
        else mb.zenFlexEcoHp += r.kwh;
      }

      for (const cw of candidateWindows) {
        if (isMinuteInRanges(minOfDay, cw.parsed)) cw.hcKwh += r.kwh;
      }

      hourlySumW[r.hour] += r.power_w;
      hourlySumKwh[r.hour] += r.kwh;
      if (r.power_w > hourlyMaxW[r.hour]) hourlyMaxW[r.hour] = r.power_w;
      hourlyCount[r.hour] += 1;

      const hIdx = r.dow * 24 + r.hour;
      heatSumW[hIdx] += r.power_w;
      heatCount[hIdx] += 1;

      if (r.hour >= 1 && r.hour <= 5 && r.power_w > 0) nightPowers.push(r.power_w);
      allPowers.push(r.power_w);
    }

    // Remaining daily-only dates (beyond load curve window): use exact measured ratios from load curve
    const empHcRatio = readingTotalKwh > 0 ? readingHcKwh / readingTotalKwh : 0.3;
    const empTempoHcRatio = readingTotalKwh > 0 ? readingTempoHcKwh / readingTotalKwh : 0.32;
    const empZenFlexHcRatio = readingTotalKwh > 0 ? readingZenFlexHcKwh / readingTotalKwh : 0.68;

    for (const [date, d] of dailyMap) {
      if (readingDates.has(date) || d.kwh <= 0) continue;
      recordDayMeta(date, d.dow);
      const mb = getMonthBuckets(date.slice(0, 7));
      d.hcKwh = d.kwh * empHcRatio;
      d.hpKwh = d.kwh * (1 - empHcRatio);
      mb.totalKwh += d.kwh;
      mb.hcKwh += d.hcKwh;
      mb.hpKwh += d.hpKwh;

      const isWknd = isWeekendOrHoliday(date, d.dow);
      const isBonus = d.dow === bonusDay;
      if (isWknd) mb.weekendKwh += d.kwh;
      else mb.weekdayKwh += d.kwh;

      if (isWknd) mb.weekendHcReducedKwh += d.kwh;
      else {
        mb.weekendHcReducedKwh += d.hcKwh;
        mb.weekendHcFullKwh += d.hpKwh;
      }

      if (isWknd || isBonus) mb.weekendPlusReducedKwh += d.kwh;
      else mb.weekendPlusFullKwh += d.kwh;

      if (isWknd || isBonus) mb.weekendPlusHcReducedKwh += d.kwh;
      else {
        mb.weekendPlusHcReducedKwh += d.hcKwh;
        mb.weekendPlusHcFullKwh += d.hpKwh;
      }

      const tColor = getTempoColor(date, d.dow);
      if (tColor === 'RED') {
        mb.tempoRedHc += d.kwh * empTempoHcRatio;
        mb.tempoRedHp += d.kwh * (1 - empTempoHcRatio);
        mb.zenFlexSobHc += d.kwh * empZenFlexHcRatio;
        mb.zenFlexSobHp += d.kwh * (1 - empZenFlexHcRatio);
      } else if (tColor === 'WHITE') {
        mb.tempoWhiteHc += d.kwh * empTempoHcRatio;
        mb.tempoWhiteHp += d.kwh * (1 - empTempoHcRatio);
        mb.zenFlexEcoHc += d.kwh * empZenFlexHcRatio;
        mb.zenFlexEcoHp += d.kwh * (1 - empZenFlexHcRatio);
      } else {
        mb.tempoBlueHc += d.kwh * empTempoHcRatio;
        mb.tempoBlueHp += d.kwh * (1 - empTempoHcRatio);
        mb.zenFlexEcoHc += d.kwh * empZenFlexHcRatio;
        mb.zenFlexEcoHp += d.kwh * (1 - empZenFlexHcRatio);
      }
    }
  } else {
    for (const [date, d] of dailyMap) {
      if (d.kwh <= 0) continue;
      recordDayMeta(date, d.dow);
      const mb = getMonthBuckets(date.slice(0, 7));
      mb.totalKwh += d.kwh;
      mb.hcKwh += d.hcKwh;
      mb.hpKwh += d.hpKwh;

      const isWknd = isWeekendOrHoliday(date, d.dow);
      const isBonus = d.dow === bonusDay;
      if (isWknd) mb.weekendKwh += d.kwh;
      else mb.weekdayKwh += d.kwh;

      if (isWknd) mb.weekendHcReducedKwh += d.kwh;
      else {
        mb.weekendHcReducedKwh += d.hcKwh;
        mb.weekendHcFullKwh += d.hpKwh;
      }

      if (isWknd || isBonus) mb.weekendPlusReducedKwh += d.kwh;
      else mb.weekendPlusFullKwh += d.kwh;

      if (isWknd || isBonus) mb.weekendPlusHcReducedKwh += d.kwh;
      else {
        mb.weekendPlusHcReducedKwh += d.hcKwh;
        mb.weekendPlusHcFullKwh += d.hpKwh;
      }

      const tColor = getTempoColor(date, d.dow);
      if (tColor === 'RED') {
        mb.tempoRedHc += d.kwh * 0.32;
        mb.tempoRedHp += d.kwh * 0.68;
        mb.zenFlexSobHc += d.kwh * 0.68;
        mb.zenFlexSobHp += d.kwh * 0.32;
      } else if (tColor === 'WHITE') {
        mb.tempoWhiteHc += d.kwh * 0.32;
        mb.tempoWhiteHp += d.kwh * 0.68;
        mb.zenFlexEcoHc += d.kwh * 0.68;
        mb.zenFlexEcoHp += d.kwh * 0.32;
      } else {
        mb.tempoBlueHc += d.kwh * 0.32;
        mb.tempoBlueHp += d.kwh * 0.68;
        mb.zenFlexEcoHc += d.kwh * 0.68;
        mb.zenFlexEcoHp += d.kwh * 0.32;
      }
    }
  }

  // Sum all month buckets into grand total buckets
  const sortedMonths = [...monthBucketsMap.keys()].sort();
  const totalBuckets = emptyBuckets(30.4375);
  for (const ym of sortedMonths) {
    const mb = monthBucketsMap.get(ym)!;
    totalBuckets.days += mb.days;
    totalBuckets.totalKwh += mb.totalKwh;
    totalBuckets.hcKwh += mb.hcKwh;
    totalBuckets.hpKwh += mb.hpKwh;
    totalBuckets.weekendKwh += mb.weekendKwh;
    totalBuckets.weekdayKwh += mb.weekdayKwh;
    totalBuckets.weekendHcReducedKwh += mb.weekendHcReducedKwh;
    totalBuckets.weekendHcFullKwh += mb.weekendHcFullKwh;
    totalBuckets.weekendPlusReducedKwh += mb.weekendPlusReducedKwh;
    totalBuckets.weekendPlusFullKwh += mb.weekendPlusFullKwh;
    totalBuckets.weekendPlusHcReducedKwh += mb.weekendPlusHcReducedKwh;
    totalBuckets.weekendPlusHcFullKwh += mb.weekendPlusHcFullKwh;
    totalBuckets.tempoBlueHc += mb.tempoBlueHc;
    totalBuckets.tempoBlueHp += mb.tempoBlueHp;
    totalBuckets.tempoWhiteHc += mb.tempoWhiteHc;
    totalBuckets.tempoWhiteHp += mb.tempoWhiteHp;
    totalBuckets.tempoRedHc += mb.tempoRedHc;
    totalBuckets.tempoRedHp += mb.tempoRedHp;
    totalBuckets.tempoBlueDays += mb.tempoBlueDays;
    totalBuckets.tempoWhiteDays += mb.tempoWhiteDays;
    totalBuckets.tempoRedDays += mb.tempoRedDays;
    totalBuckets.zenFlexEcoHc += mb.zenFlexEcoHc;
    totalBuckets.zenFlexEcoHp += mb.zenFlexEcoHp;
    totalBuckets.zenFlexSobHc += mb.zenFlexSobHc;
    totalBuckets.zenFlexSobHp += mb.zenFlexSobHp;
  }

  const sortedDates = [...dailyMap.keys()].sort();
  const energyDates = sortedDates.filter((date) => (dailyMap.get(date)?.kwh ?? 0) > 0);
  const effectiveDates = energyDates.length > 0 ? energyDates : sortedDates;
  const totalDays = Math.max(1, totalBuckets.days || effectiveDates.length);
  const dateFrom = effectiveDates[0] || null;
  const dateTo = effectiveDates[effectiveDates.length - 1] || null;
  const totalKwh = totalBuckets.totalKwh;
  const avgDailyKwh = totalKwh / totalDays;
  const annualScale = 365 / totalDays;
  const annualProjectedKwh = totalKwh * annualScale;

  // Coverage & seasonality assessment (no hidden extrapolation bias!)
  const monthNums = sortedMonths.map((ym) => Number(ym.slice(5, 7)));
  const hasWinter = monthNums.some((m) => m === 11 || m === 12 || m === 1 || m === 2 || m === 3);
  const hasSummer = monthNums.some((m) => m >= 5 && m <= 9);
  const coverageReliability: 'high' | 'medium' | 'low' =
    totalDays >= 270 && hasWinter && hasSummer
      ? 'high'
      : totalDays >= 60
      ? 'medium'
      : 'low';
  const coverageNote =
    coverageReliability === 'high'
      ? `Historique complet (${totalDays} jours, hiver et été couverts) : projection annuelle fiable.`
      : coverageReliability === 'medium'
      ? `Historique partiel (${totalDays} jours sur ${sortedMonths.length} mois${
          hasWinter && !hasSummer ? ', saison froide uniquement' : !hasWinter && hasSummer ? ', saison chaude uniquement' : ''
        }) : les projections annuelles Tempo/Flex sont pondérées sur le calendrier officiel (300/43/22 j).`
      : `Échantillon court (${totalDays} jours) : privilégiez les montants constatés sur la période ; la projection annuelle comporte un biais saisonnier.`;

  // Power / Pmax analysis
  let maxPowerVa = 0;
  let daysOver3Kva = 0;
  let daysOver6Kva = 0;
  let daysOver9Kva = 0;
  for (const [, d] of dailyMap) {
    const pva = d.maxPowerVa || 0;
    if (pva > maxPowerVa) maxPowerVa = pva;
    if (pva > 3000) daysOver3Kva++;
    if (pva > 6000) daysOver6Kva++;
    if (pva > 9000) daysOver9Kva++;
  }
  allPowers.sort((a, b) => a - b);
  const p99PowerW = allPowers.length > 0 ? allPowers[Math.floor(allPowers.length * 0.99)] : 0;
  if (maxPowerVa === 0 && allPowers.length > 0) {
    maxPowerVa = Math.round(allPowers[allPowers.length - 1] * 1.15);
  }
  const recommendedKva =
    maxPowerVa <= 3000 ? 3 : maxPowerVa <= 6000 ? 6 : maxPowerVa <= 9000 ? 9 : maxPowerVa <= 12000 ? 12 : 15;
  const currentTariffRow = tariffs.find((t) => t.is_current === 1) || tariffs[0];
  const selectedKva = options.powerKva || currentTariffRow?.power_kva || 6;

  // Base load (P5 of 01h–05h)
  nightPowers.sort((a, b) => a - b);
  const baseLoadW =
    nightPowers.length > 0
      ? Math.round(nightPowers[Math.floor(nightPowers.length * 0.05)])
      : Math.round((avgDailyKwh * 1000) / 24 * 0.35);
  const baseLoadAnnualKwh = Math.round((baseLoadW * 24 * 365) / 1000);
  const baseRefPrice = currentTariffRow?.price_base || currentTariffRow?.price_hp || 0.2001;
  const baseLoadAnnualCostEur = Number((baseLoadAnnualKwh * baseRefPrice).toFixed(0));
  const baseLoadStatus: 'low' | 'normal' | 'high' =
    baseLoadW <= 120 ? 'low' : baseLoadW <= 240 ? 'normal' : 'high';
  const baseLoadLabel =
    baseLoadStatus === 'low' ? 'Faible (< 120 W)' : baseLoadStatus === 'normal' ? 'Modéré (120–240 W)' : 'Élevé (> 240 W)';

  const BONUS_DAY_LABEL: Record<number, string> = { 1: 'Lun', 3: 'Mer', 5: 'Ven' };
  const bonusLabel = BONUS_DAY_LABEL[bonusDay] || 'Mer';

  // Build exact per-month evaluation for EVERY tariff (guarantees sum(months) === periodTotalCost!)
  const tariffMonthEval = new Map<
    number,
    {
      periodSub: number;
      periodEnergy: number;
      periodTotal: number;
      breakdown: Record<string, { kwh: number; cost: number }>;
      byMonth: Map<string, number>;
    }
  >();
  for (const t of tariffs) {
    tariffMonthEval.set(t.id, {
      periodSub: 0,
      periodEnergy: 0,
      periodTotal: 0,
      breakdown: {},
      byMonth: new Map(),
    });
  }

  for (const ym of sortedMonths) {
    const mb = monthBucketsMap.get(ym)!;
    for (const t of tariffs) {
      const effectiveTariff = resolveTariffForMonth(t, ym, pricingMode);
      const ev = evaluateTariffOnBuckets({
        tariff: effectiveTariff,
        buckets: mb,
        selectedKva,
        shiftRatio,
        redReductionRatio,
        bonusLabel,
      });
      const acc = tariffMonthEval.get(t.id)!;
      acc.periodSub += ev.subCost;
      acc.periodEnergy += ev.energyCost;
      acc.periodTotal += ev.totalCost;
      acc.byMonth.set(ym, ev.totalCost);
      for (const [k, v] of Object.entries(ev.breakdown)) {
        const cur = acc.breakdown[k] || { kwh: 0, cost: 0 };
        cur.kwh += v.kwh;
        cur.cost += v.cost;
        acc.breakdown[k] = cur;
      }
    }
  }

  // Monthly profitability table (exact month-by-month winners & deltas vs current contract)
  const currentId = currentTariffRow?.id ?? tariffs[0]?.id ?? null;
  const monthlyProfitability: MonthlyProfitabilityRow[] = sortedMonths.map((ym) => {
    const mb = monthBucketsMap.get(ym)!;
    const mNum = Number(ym.slice(5, 7));
    const season: 'winter' | 'summer' = mNum === 11 || mNum === 12 || mNum === 1 || mNum === 2 || mNum === 3 ? 'winter' : 'summer';
    const histPeriod = getHistoryPeriodForMonth(ym);
    const currentCost = currentId !== null ? (tariffMonthEval.get(currentId)?.byMonth.get(ym) ?? 0) : 0;

    const byTariff = tariffs.map((t) => {
      const cost = tariffMonthEval.get(t.id)?.byMonth.get(ym) ?? 0;
      const deltaVsCurrent = currentCost - cost; // positive = savings vs current
      return {
        tariffId: t.id,
        code: t.code,
        name: t.name,
        cost: Number(cost.toFixed(2)),
        deltaVsCurrent: Number(deltaVsCurrent.toFixed(2)),
        profitable: deltaVsCurrent > 0.05,
      };
    });

    const sortedByCost = [...byTariff].sort((a, b) => a.cost - b.cost);
    const best = sortedByCost[0] || null;

    return {
      month: ym,
      days: mb.days,
      kwh: Number(mb.totalKwh.toFixed(1)),
      avgDailyKwh: Number((mb.totalKwh / Math.max(1, mb.days)).toFixed(2)),
      hcSharePct: mb.totalKwh > 0 ? Math.round((mb.hcKwh / mb.totalKwh) * 100) : 0,
      weekendSharePct: mb.totalKwh > 0 ? Math.round((mb.weekendKwh / mb.totalKwh) * 100) : 0,
      season,
      tempoRedDays: mb.tempoRedDays,
      tempoWhiteDays: mb.tempoWhiteDays,
      tariffPeriodLabel: pricingMode === 'historical' ? histPeriod.label : 'Grille actuelle',
      currentCost: Number(currentCost.toFixed(2)),
      bestOfferId: best?.tariffId ?? null,
      bestOfferName: best?.name ?? null,
      bestCost: best?.cost ?? 0,
      maxSavingsEur: best ? Number((currentCost - best.cost).toFixed(2)) : 0,
      byTariff,
    };
  });

  // Compute normalized 365-day annual projection (using CURRENT grid + proper calendar weighting for Tempo/Flex)
  const computeAnnualProjectedEnergyCurrent = (t: EnergyTariffRow): number => {
    const curEval = evaluateTariffOnBuckets({
      tariff: t,
      buckets: totalBuckets,
      selectedKva,
      shiftRatio,
      redReductionRatio,
      bonusLabel,
    });
    if (totalDays >= 300 || (t.type !== 'tempo' && t.type !== 'zen_flex')) {
      return curEval.energyCost * annualScale;
    }

    // Calendar-normalized annual projection when < 300 days (avoids 104 Red days in December or 0 Red days in July!)
    const avgTempoHcRatio =
      totalKwh > 0
        ? (totalBuckets.tempoBlueHc + totalBuckets.tempoWhiteHc + totalBuckets.tempoRedHc) / totalKwh
        : 0.32;

    if (t.type === 'tempo') {
      const blueDayHc =
        totalBuckets.tempoBlueDays > 0
          ? totalBuckets.tempoBlueHc / totalBuckets.tempoBlueDays
          : avgDailyKwh * avgTempoHcRatio;
      const blueDayHp =
        totalBuckets.tempoBlueDays > 0
          ? totalBuckets.tempoBlueHp / totalBuckets.tempoBlueDays
          : avgDailyKwh * (1 - avgTempoHcRatio);
      const whiteDayHc =
        totalBuckets.tempoWhiteDays > 0 ? totalBuckets.tempoWhiteHc / totalBuckets.tempoWhiteDays : blueDayHc * 1.15;
      const whiteDayHp =
        totalBuckets.tempoWhiteDays > 0 ? totalBuckets.tempoWhiteHp / totalBuckets.tempoWhiteDays : blueDayHp * 1.15;
      const redDayHc =
        totalBuckets.tempoRedDays > 0 ? totalBuckets.tempoRedHc / totalBuckets.tempoRedDays : blueDayHc * 1.2;
      const redDayHp =
        totalBuckets.tempoRedDays > 0 ? totalBuckets.tempoRedHp / totalBuckets.tempoRedDays : blueDayHp * 1.2;

      const annBlueHc = 300 * (blueDayHc + blueDayHp * shiftRatio);
      const annBlueHp = 300 * (blueDayHp * (1 - shiftRatio));
      const annWhiteHc = 43 * (whiteDayHc + whiteDayHp * shiftRatio);
      const annWhiteHp = 43 * (whiteDayHp * (1 - shiftRatio));
      const annRedHc = 22 * (redDayHc + redDayHp * shiftRatio);
      const annRedHp = 22 * (redDayHp * (1 - shiftRatio) * (1 - redReductionRatio));

      return (
        annBlueHc * (t.price_tempo_blue_hc ?? 0.1356) +
        annBlueHp * (t.price_tempo_blue_hp ?? 0.1654) +
        annWhiteHc * (t.price_tempo_white_hc ?? 0.1536) +
        annWhiteHp * (t.price_tempo_white_hp ?? 0.1921) +
        annRedHc * (t.price_tempo_red_hc ?? 0.1615) +
        annRedHp * (t.price_tempo_red_hp ?? 0.7295)
      );
    }

    // Zen Flex: 345 Éco days + 20 Sobriété days
    const ecoDays = Math.max(0, totalBuckets.tempoBlueDays + totalBuckets.tempoWhiteDays);
    const sobDays = totalBuckets.tempoRedDays;
    const avgFlexHcRatio =
      totalKwh > 0 ? (totalBuckets.zenFlexEcoHc + totalBuckets.zenFlexSobHc) / totalKwh : 0.68;
    const ecoDayHc = ecoDays > 0 ? totalBuckets.zenFlexEcoHc / ecoDays : avgDailyKwh * avgFlexHcRatio;
    const ecoDayHp = ecoDays > 0 ? totalBuckets.zenFlexEcoHp / ecoDays : avgDailyKwh * (1 - avgFlexHcRatio);
    const sobDayHc = sobDays > 0 ? totalBuckets.zenFlexSobHc / sobDays : ecoDayHc * 1.15;
    const sobDayHp = sobDays > 0 ? totalBuckets.zenFlexSobHp / sobDays : ecoDayHp * 1.15;

    const annEcoHc = 345 * (ecoDayHc + ecoDayHp * shiftRatio);
    const annEcoHp = 345 * (ecoDayHp * (1 - shiftRatio));
    const annSobHc = 20 * (sobDayHc + sobDayHp * shiftRatio);
    const annSobHp = 20 * (sobDayHp * (1 - shiftRatio) * (1 - redReductionRatio));

    return (
      annEcoHc * (t.price_hc ?? 0.1595) +
      annEcoHp * (t.price_hp ?? 0.2142) +
      annSobHc * (t.price_tempo_red_hc ?? 0.2142) +
      annSobHp * (t.price_tempo_red_hp ?? 0.7467)
    );
  };

  const comparisons: TariffComparisonItem[] = tariffs.map((t) => {
    const acc = tariffMonthEval.get(t.id)!;
    const subMonthly = adjustedMonthlySubscription(t.subscription_monthly, t.power_kva, selectedKva);
    const annualEnergy = computeAnnualProjectedEnergyCurrent(t);
    const annualProjectedCost = subMonthly * 12 + annualEnergy;
    const effPrice = totalKwh > 0 ? acc.periodTotal / totalKwh : 0;
    const meta = getContractMeta(t);

    // Per-month profitability summary vs current contract
    let profitableMonths = 0;
    let losingMonths = 0;
    let winterDeltaEur = 0;
    let summerDeltaEur = 0;
    let bestMonth: { month: string; deltaEur: number } | null = null;
    let worstMonth: { month: string; deltaEur: number } | null = null;

    for (const mp of monthlyProfitability) {
      const entry = mp.byTariff.find((x) => x.tariffId === t.id);
      if (!entry) continue;
      if (entry.deltaVsCurrent > 0.05) profitableMonths++;
      else if (entry.deltaVsCurrent < -0.05) losingMonths++;
      if (mp.season === 'winter') winterDeltaEur += entry.deltaVsCurrent;
      else summerDeltaEur += entry.deltaVsCurrent;
      if (!bestMonth || entry.deltaVsCurrent > bestMonth.deltaEur) {
        bestMonth = { month: mp.month, deltaEur: entry.deltaVsCurrent };
      }
      if (!worstMonth || entry.deltaVsCurrent < worstMonth.deltaEur) {
        worstMonth = { month: mp.month, deltaEur: entry.deltaVsCurrent };
      }
    }

    const cleanBreakdown: Record<string, { kwh: number; cost: number }> = {};
    for (const [k, v] of Object.entries(acc.breakdown)) {
      cleanBreakdown[k] = { kwh: Number(v.kwh.toFixed(1)), cost: Number(v.cost.toFixed(2)) };
    }

    const sensMove = Math.round(annualEnergy * 0.1 * meta.kwhMarketExposure);

    return {
      tariffId: t.id,
      code: t.code,
      name: t.name,
      provider: t.provider,
      type: t.type,
      isCurrent: t.is_current === 1,
      powerKva: selectedKva,
      subscriptionMonthly: subMonthly,
      periodSubscriptionCost: Number(acc.periodSub.toFixed(2)),
      periodEnergyCost: Number(acc.periodEnergy.toFixed(2)),
      periodTotalCost: Number(acc.periodTotal.toFixed(2)),
      savingsVsCurrentPeriod: 0,
      annualProjectedCost: Number(annualProjectedCost.toFixed(0)),
      effectivePricePerKwh: Number(effPrice.toFixed(4)),
      savingsVsCurrentAnnual: 0,
      breakdown: cleanBreakdown,
      notes: t.notes,
      regime: meta.regime,
      regimeLabel: meta.regimeLabel,
      revisionRule: meta.revisionRule,
      sensitivityPlus10Eur: sensMove,
      sensitivityMinus10Eur: -sensMove,
      periodSummary: {
        profitableMonths,
        losingMonths,
        totalMonths: monthlyProfitability.length,
        winterDeltaEur: Number(winterDeltaEur.toFixed(2)),
        summerDeltaEur: Number(summerDeltaEur.toFixed(2)),
        bestMonth,
        worstMonth,
      },
    };
  });

  comparisons.sort((a, b) => a.periodTotalCost - b.periodTotalCost);
  const currentComparison = comparisons.find((c) => c.isCurrent) || comparisons[0] || null;
  if (currentComparison) {
    for (const c of comparisons) {
      c.savingsVsCurrentPeriod = Number((currentComparison.periodTotalCost - c.periodTotalCost).toFixed(2));
      c.savingsVsCurrentAnnual = Math.round(currentComparison.annualProjectedCost - c.annualProjectedCost);
    }
  }
  const bestTariff = comparisons[0] || null;

  // Exact mathematical breakevens
  const hcSharePct = totalKwh > 0 ? Number(((totalBuckets.hcKwh / totalKwh) * 100).toFixed(1)) : 0;
  const weekendSharePct = totalKwh > 0 ? Number(((totalBuckets.weekendKwh / totalKwh) * 100).toFixed(1)) : 0;
  const breakevens: BreakevenIndicator[] = [];

  const tBase = tariffs.find((t) => t.code === 'edf_base');
  const tHphc = tariffs.find((t) => t.code === 'edf_hphc');
  const tWe = tariffs.find((t) => t.code === 'edf_zen_weekend');
  const tFixe = tariffs.find((t) => t.code === 'edf_zen_fixe_base');
  const tTempo = tariffs.find((t) => t.code === 'edf_tempo');

  if (tBase && tHphc && annualProjectedKwh > 0) {
    const pBase = tBase.price_base ?? 0.2001;
    const pHp = tHphc.price_hp ?? 0.2142;
    const pHc = tHphc.price_hc ?? 0.1589;
    const subDelta =
      (adjustedMonthlySubscription(tHphc.subscription_monthly, tHphc.power_kva, selectedKva) -
        adjustedMonthlySubscription(tBase.subscription_monthly, tBase.power_kva, selectedKva)) *
      12;
    const thresholdPct = (((pHp - pBase) * annualProjectedKwh + subDelta) / ((pHp - pHc) * annualProjectedKwh)) * 100;
    const margin = hcSharePct - thresholdPct;
    breakevens.push({
      id: 'hphc-vs-base',
      label: 'Seuil HP / HC',
      comparison: 'Tarif Bleu HP/HC vs Base',
      thresholdLabel: `${thresholdPct.toFixed(1)} % en HC`,
      measuredLabel: `${hcSharePct.toFixed(1)} % mesuré`,
      marginLabel: `${margin >= 0 ? '+' : ''}${margin.toFixed(1)} pts`,
      isProfitable: margin >= 0,
      detail: `À ${pHp.toFixed(4)} €/kWh HP et ${pHc.toFixed(4)} €/kWh HC, l’option HP/HC devient rentable dès ${thresholdPct.toFixed(1)} % de consommation en Heures Creuses.`,
    });
  }

  if (tBase && tWe && annualProjectedKwh > 0) {
    const pBase = tBase.price_base ?? 0.2001;
    const pWk = tWe.price_hp ?? 0.2285;
    const pWe = tWe.price_weekend ?? 0.1710;
    const thresholdPct = ((pWk - pBase) / (pWk - pWe)) * 100;
    const margin = weekendSharePct - thresholdPct;
    breakevens.push({
      id: 'weekend-vs-base',
      label: 'Seuil Week-End',
      comparison: 'EDF Zen Week-End vs TRV Base',
      thresholdLabel: `${thresholdPct.toFixed(1)} % le WE/fériés`,
      measuredLabel: `${weekendSharePct.toFixed(1)} % mesuré`,
      marginLabel: `${margin >= 0 ? '+' : ''}${margin.toFixed(1)} pts`,
      isProfitable: margin >= 0,
      detail: `La majoration en semaine (${pWk.toFixed(4)} € vs ${pBase.toFixed(4)} €) impose au moins ${thresholdPct.toFixed(1)} % de consommation le week-end et jours fériés.`,
    });
  }

  if (tBase && tFixe && annualProjectedKwh > 0) {
    const pBase = tBase.price_base ?? 0.2001;
    const pFixe = tFixe.price_base ?? 0.2082;
    const premiumPct = ((pFixe - pBase) / pBase) * 100;
    const annualPremiumEur = (pFixe - pBase) * annualProjectedKwh;
    breakevens.push({
      id: 'fixe-vs-trv',
      label: 'Prime Prix Fixe (2 ans)',
      comparison: 'EDF Zen Fixe vs TRV Base',
      thresholdLabel: `Hausse TRV > +${premiumPct.toFixed(1)} %`,
      measuredLabel: `Surcoût actuel +${Math.round(annualPremiumEur)} €/an`,
      marginLabel: `${premiumPct >= 0 ? '+' : ''}${premiumPct.toFixed(1)} %`,
      isProfitable: premiumPct <= 0,
      detail: `Souscrire un prix fixe 2 ans coûte ${Math.round(annualPremiumEur)} €/an de prime de couverture aujourd’hui ; il ne devient gagnant que si le TRV monte de plus de ${premiumPct.toFixed(1)} % en moyenne sur 24 mois.`,
    });
  }

  if (tBase && tTempo && annualProjectedKwh > 0) {
    const tempoCmp = comparisons.find((c) => c.code === 'edf_tempo');
    const baseCmp = comparisons.find((c) => c.code === 'edf_base');
    if (tempoCmp && baseCmp) {
      const gainEur = baseCmp.annualProjectedCost - tempoCmp.annualProjectedCost;
      const redHpPrice = tTempo.price_tempo_red_hp ?? 0.7295;
      const extraRedKwhMargin = gainEur > 0 ? Math.round(gainEur / Math.max(0.01, redHpPrice - (tBase.price_base ?? 0.2001))) : 0;
      breakevens.push({
        id: 'tempo-vs-base',
        label: 'Marge Jours Rouges',
        comparison: 'EDF Tempo vs TRV Base',
        thresholdLabel: gainEur > 0 ? `+${extraRedKwhMargin} kWh HP Rouge tolérés` : 'Seuil dépassé',
        measuredLabel:
          totalBuckets.tempoRedDays > 0
            ? `${(totalBuckets.tempoRedHp / totalBuckets.tempoRedDays).toFixed(1)} kWh/j Rouge HP`
            : 'Aucun jour Rouge observé',
        marginLabel: `${gainEur >= 0 ? '+' : ''}${gainEur} €/an`,
        isProfitable: gainEur > 0,
        detail:
          gainEur > 0
            ? `Sur 12 mois normalisés, Tempo économise ${gainEur} €/an face au TRV Base (soit une marge de ${extraRedKwhMargin} kWh en HP Rouge avant bascule).`
            : `Avec votre profil en jours Rouges, Tempo revient ${Math.abs(gainEur)} €/an plus cher que le TRV Base.`,
      });
    }
  }

  // Daily series with anomaly detection (mean + 1.8 * stddev)
  const dailyKwhVals = effectiveDates.map((d) => dailyMap.get(d)!.kwh);
  const variance =
    dailyKwhVals.reduce((acc, v) => acc + (v - avgDailyKwh) ** 2, 0) / Math.max(1, dailyKwhVals.length);
  const stdDev = Math.sqrt(variance);
  const anomalyThreshold = avgDailyKwh + Math.max(3, 1.8 * stdDev);

  const dailySeries = sortedDates.map((date) => {
    const d = dailyMap.get(date)!;
    return {
      date,
      kwh: Number(d.kwh.toFixed(2)),
      hcKwh: Number(d.hcKwh.toFixed(2)),
      hpKwh: Number(d.hpKwh.toFixed(2)),
      maxPowerVa: d.maxPowerVa,
      tempoColor: getTempoColor(date, d.dow),
      isAnomaly: d.kwh > anomalyThreshold,
    };
  });

  // Coherent monthly series directly derived from monthlyProfitability
  const monthlySeries = monthlyProfitability.map((mp) => ({
    month: mp.month,
    kwh: mp.kwh,
    avgDailyKwh: mp.avgDailyKwh,
    hcSharePct: mp.hcSharePct,
    estimatedCost: mp.currentCost,
  }));

  // Hourly profile
  const hourlyProfile = Array.from({ length: 24 }, (_, hour) => {
    const cnt = hourlyCount[hour] || 0;
    return {
      hour,
      avgPowerW: cnt > 0 ? Math.round(hourlySumW[hour] / cnt) : 0,
      maxPowerW: Math.round(hourlyMaxW[hour] || 0),
      avgKwh: cnt > 0 ? Number((hourlySumKwh[hour] / Math.max(1, totalDays)).toFixed(3)) : 0,
      isHc: isMinuteInRanges(hour * 60 + 15, hcRanges),
    };
  });

  // Weekday profile (Mon -> Sun order)
  const DOW_LABELS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
  const dowOrder = [1, 2, 3, 4, 5, 6, 0];
  const weekdayProfile = dowOrder.map((dow) => {
    const daysOfDow = dailySeries.filter((d) => dailyMap.get(d.date)!.dow === dow && d.kwh > 0);
    const sumK = daysOfDow.reduce((a, b) => a + b.kwh, 0);
    const sumHc = daysOfDow.reduce((a, b) => a + b.hcKwh, 0);
    return {
      dow,
      label: DOW_LABELS[dow],
      avgDailyKwh: daysOfDow.length > 0 ? Number((sumK / daysOfDow.length).toFixed(2)) : 0,
      hcSharePct: sumK > 0 ? Math.round((sumHc / sumK) * 100) : 0,
    };
  });

  // 7x24 Heatmap
  const heatmap: Array<{ dow: number; hour: number; avgPowerW: number }> = [];
  for (const dow of dowOrder) {
    for (let hour = 0; hour < 24; hour++) {
      const idx = dow * 24 + hour;
      const cnt = heatCount[idx] || 0;
      heatmap.push({
        dow,
        hour,
        avgPowerW: cnt > 0 ? Math.round(heatSumW[idx] / cnt) : 0,
      });
    }
  }

  // Top 10 peaks
  const topPeakRows: Array<(typeof readings)[number]> = [];
  for (const r of readings) {
    if (topPeakRows.length < 10) {
      topPeakRows.push(r);
      topPeakRows.sort((a, b) => b.power_w - a.power_w);
    } else if (r.power_w > topPeakRows[9].power_w) {
      topPeakRows[9] = r;
      topPeakRows.sort((a, b) => b.power_w - a.power_w);
    }
  }
  const topPeaks = topPeakRows.map((r) => ({
    ts: r.ts,
    date: r.date,
    hour: r.hour,
    minute: r.minute,
    powerW: r.power_w,
    kwh: Number(r.kwh.toFixed(3)),
  }));

  const loadCurveTotalKwh = hasLoadCurve ? readingTotalKwh : totalKwh;
  const optimalHcWindows = candidateWindows
    .map((cw) => ({
      range: cw.range,
      label: cw.label,
      hcKwh: Number(cw.hcKwh.toFixed(1)),
      hcSharePct: loadCurveTotalKwh > 0 ? Math.round((cw.hcKwh / loadCurveTotalKwh) * 100) : 0,
    }))
    .sort((a, b) => b.hcSharePct - a.hcSharePct);

  // Strictly factual, quantitative findings (zero generic marketing filler)
  const recommendations: EnergyRecommendation[] = [];
  if (bestTariff && currentComparison && bestTariff.tariffId !== currentComparison.tariffId && bestTariff.savingsVsCurrentAnnual >= 20) {
    recommendations.push({
      id: 'best-tariff',
      priority: 'high',
      category: 'abonnement',
      title: `Écart tarifaire : ${bestTariff.name} (${bestTariff.regimeLabel})`,
      impactEurYear: bestTariff.savingsVsCurrentAnnual,
      description: `Sur la période analysée (${totalDays} j), coût constaté ${bestTariff.periodTotalCost.toFixed(2)} € vs ${currentComparison.periodTotalCost.toFixed(2)} € sur votre contrat actuel (rentable ${bestTariff.periodSummary.profitableMonths}/${bestTariff.periodSummary.totalMonths} mois).`,
      action: bestTariff.revisionRule,
    });
  }

  if (recommendedKva < selectedKva) {
    const subSaving = Math.round(
      ((KVA_SUBSCRIPTION_DELTA[selectedKva] ?? 0) - (KVA_SUBSCRIPTION_DELTA[recommendedKva] ?? 0)) * 12
    );
    if (subSaving > 15) {
      recommendations.push({
        id: 'kva-downsize',
        priority: 'high',
        category: 'puissance',
        title: `Puissance souscrite surdimensionnée (${selectedKva} kVA → ${recommendedKva} kVA)`,
        impactEurYear: subSaving,
        description: `Pmax mesurée : ${(maxPowerVa / 1000).toFixed(2)} kVA (P99 : ${(p99PowerW / 1000).toFixed(2)} kW). Depuis le passage de la TVA abonnement à 20 % (août 2025), chaque palier kVA superflu coûte ~48 €/an.`,
        action: `Palier ${recommendedKva} kVA suffisant sans marge critique.`,
      });
    }
  } else if (recommendedKva > selectedKva) {
    recommendations.push({
      id: 'kva-risk',
      priority: 'medium',
      category: 'puissance',
      title: `Dépassement de palier (${(maxPowerVa / 1000).toFixed(2)} kVA > ${selectedKva} kVA)`,
      impactEurYear: null,
      description: `Des appels de puissance dépassent ${selectedKva} kVA (risque de coupure disjoncteur Linky).`,
      action: `Palier ${recommendedKva} kVA recommandé ou écrêtage des appareils simultanés.`,
    });
  }

  return {
    hasData: true,
    hasLoadCurve,
    pricingMode,
    dataCoverage: {
      days: totalDays,
      monthsCovered: sortedMonths.length,
      hasWinter,
      hasSummer,
      reliability: coverageReliability,
      note: coverageNote,
    },
    summary: {
      dateFrom,
      dateTo,
      totalDays,
      readingsCount: readings.length,
      totalKwh: Number(totalKwh.toFixed(1)),
      avgDailyKwh: Number(avgDailyKwh.toFixed(2)),
      annualProjectedKwh: Math.round(annualProjectedKwh),
      hcSharePct: Math.round(hcSharePct),
      weekendSharePct: Math.round(weekendSharePct),
      co2KgAnnual: Math.round(annualProjectedKwh * 0.055),
      tempoSyncedDays: tempoMap.size,
    },
    powerAnalysis: {
      maxPowerVa,
      maxPowerKw: Number((maxPowerVa / 1000).toFixed(2)),
      p99PowerW,
      recommendedKva,
      selectedKva,
      daysOver3Kva,
      daysOver6Kva,
      daysOver9Kva,
    },
    baseLoad: {
      watts: baseLoadW,
      annualKwh: baseLoadAnnualKwh,
      annualCostEur: baseLoadAnnualCostEur,
      status: baseLoadStatus,
      label: baseLoadLabel,
    },
    tariffs: comparisons,
    bestTariff,
    currentTariff: currentComparison,
    monthlyProfitability,
    breakevens,
    tariffHistory: TARIFF_HISTORY_PERIODS,
    optimalHcWindows,
    hourlyProfile,
    weekdayProfile,
    heatmap,
    dailySeries,
    monthlySeries,
    topPeaks,
    recommendations,
  };
}
