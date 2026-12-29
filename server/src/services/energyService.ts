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
 * Syncs Linky data from Conso API (conso.boris.sh) or MyElectricalData (myelectricaldata.fr)
 */
export async function syncFromExternalApi(params: {
  provider: 'conso_api' | 'myelectricaldata';
  prm: string;
  token: string;
  days: number;
}): Promise<{ loadCurvePoints: number; dailyDays: number; pmaxDays: number }> {
  const { provider, token, days } = params;
  const prm = params.prm.replace(/\s+/g, '');
  if (!/^\d{14}$/.test(prm)) {
    throw new Error('Le numéro PRM / PDL doit contenir exactement 14 chiffres.');
  }

  const endDate = getTodayDateStr();
  const clampedDays = Math.min(Math.max(days, 7), 365);
  const startDate = addDays(endDate, -clampedDays);

  const headers: Record<string, string> = {
    Authorization: provider === 'myelectricaldata' ? token : `Bearer ${token}`,
    Accept: 'application/json',
    'User-Agent': 'BenMenage/1.0',
  };

  let loadCurvePoints = 0;
  let dailyDays = 0;
  let pmaxDays = 0;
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

  // Enedis load curve API restricts each call to 7 days -> chunk by 7 days (up to 90 days for 30-min curve)
  const loadCurveDays = Math.min(clampedDays, 90);
  let chunkIndex = 0;
  for (let offset = loadCurveDays; offset > 0; offset -= 7) {
    if (rateLimited) break;
    if (chunkIndex > 0) await sleep(220);
    chunkIndex++;

    const chunkStart = addDays(endDate, -offset);
    const chunkEnd = addDays(endDate, -Math.max(0, offset - 7));
    const data =
      provider === 'conso_api'
        ? await fetchWithFallback(
            `https://conso.boris.sh/api/courbe_de_charge_consommation?pointId=${encodeURIComponent(prm)}&dateDebut=${chunkStart}&dateFin=${chunkEnd}`,
            `https://conso.boris.sh/api/consumption_load_curve?prm=${encodeURIComponent(prm)}&start=${chunkStart}&end=${chunkEnd}`
          )
        : await fetchWithFallback(
            `https://www.myelectricaldata.fr/consumption_load_curve/${encodeURIComponent(prm)}/start/${chunkStart}/end/${chunkEnd}/`
          );
    if (data) {
      try {
        const res = importEnergyText(JSON.stringify(data), provider);
        loadCurvePoints += res.insertedReadings;
      } catch {
        // ignore empty chunk (e.g. days before hourly consent was activated)
      }
    }
  }

  // Daily consumption over full range
  if (!rateLimited) {
    await sleep(220);
    const dailyData =
      provider === 'conso_api'
        ? await fetchWithFallback(
            `https://conso.boris.sh/api/consommation_quotidienne?pointId=${encodeURIComponent(prm)}&dateDebut=${startDate}&dateFin=${endDate}`,
            `https://conso.boris.sh/api/daily_consumption?prm=${encodeURIComponent(prm)}&start=${startDate}&end=${endDate}`
          )
        : await fetchWithFallback(
            `https://www.myelectricaldata.fr/daily_consumption/${encodeURIComponent(prm)}/start/${startDate}/end/${endDate}/`
          );
    if (dailyData) {
      try {
        const res = importEnergyText(JSON.stringify(dailyData), provider);
        dailyDays = res.insertedDays;
      } catch {
        // ignore
      }
    }
  }

  // Daily max power (Pmax) over full range
  if (!rateLimited) {
    await sleep(220);
    const pmaxData =
      provider === 'conso_api'
        ? await fetchWithFallback(
            `https://conso.boris.sh/api/puissance_conso_max_quotidienne?pointId=${encodeURIComponent(prm)}&dateDebut=${startDate}&dateFin=${endDate}`,
            `https://conso.boris.sh/api/consumption_max_power?prm=${encodeURIComponent(prm)}&start=${startDate}&end=${endDate}`
          )
        : await fetchWithFallback(
            `https://www.myelectricaldata.fr/consumption_max_power/${encodeURIComponent(prm)}/start/${startDate}/end/${endDate}/`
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

  if (loadCurvePoints === 0 && dailyDays === 0 && pmaxDays === 0) {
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
  const summaryLabel = `${loadCurvePoints} pts (30 min) · ${dailyDays} j · ${pmaxDays} Pmax`;
  setSetting('energy_last_sync_at', nowIso);
  setSetting('energy_last_sync_status', 'ok');
  setSetting('energy_last_sync_summary', summaryLabel);

  return { loadCurvePoints, dailyDays, pmaxDays };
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
  annualProjectedCost: number;
  effectivePricePerKwh: number;
  savingsVsCurrentAnnual: number;
  breakdown: Record<string, { kwh: number; cost: number }>;
  notes: string;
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
}): EnergyAnalyticsResult {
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

  // Aggregations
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

  // Hourly, weekday, heatmap, night powers, peaks
  const hourlySumW = new Float64Array(24);
  const hourlySumKwh = new Float64Array(24);
  const hourlyMaxW = new Float64Array(24);
  const hourlyCount = new Uint32Array(24);

  const heatSumW = new Float64Array(7 * 24);
  const heatCount = new Uint32Array(7 * 24);

  const nightPowers: number[] = [];
  const allPowers: number[] = [];

  // Pre-compute buckets for exact tariff calculation
  let totalKwh = 0;
  let totalHcKwh = 0;
  let totalHpKwh = 0;
  let totalWeekendKwh = 0;
  let totalWeekdayKwh = 0;
  let totalWeekendHcReducedKwh = 0;
  let totalWeekendHcFullKwh = 0;
  let totalWeekendPlusReducedKwh = 0;
  let totalWeekendPlusFullKwh = 0;
  let totalWeekendPlusHcReducedKwh = 0;
  let totalWeekendPlusHcFullKwh = 0;

  // Tempo buckets (always 22:00-06:00 HC, 06:00-22:00 HP)
  const tempoRanges = parseHcRanges('22:00-06:00');
  const tempoBuckets = {
    BLUE_HC: 0,
    BLUE_HP: 0,
    WHITE_HC: 0,
    WHITE_HP: 0,
    RED_HC: 0,
    RED_HP: 0,
  };

  // Zen Flex buckets (17h HC: 20:00-08:00 & 13:00-18:00, 7h HP: 08:00-13:00 & 18:00-20:00)
  const zenFlexRanges = parseHcRanges('20:00-08:00,13:00-18:00');
  const zenFlexBuckets = {
    ECO_HC: 0,
    ECO_HP: 0,
    SOB_HC: 0,
    SOB_HP: 0,
  };

  // Classic Enedis HC windows comparison
  const candidateWindows = [
    { range: '22:00-06:00', label: '22h00 – 06h00 (classique)' },
    { range: '22:30-06:30', label: '22h30 – 06h30' },
    { range: '23:00-07:00', label: '23h00 – 07h00' },
    { range: '23:30-07:30', label: '23h30 – 07h30' },
    { range: '00:30-06:30,12:30-14:30', label: 'Méridiennes (00h30-06h30 + 12h30-14h30)' },
  ].map((w) => ({ ...w, parsed: parseHcRanges(w.range), hcKwh: 0 }));

  if (hasLoadCurve) {
    // Reset daily map kwh/hc/hp for dates present in readings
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
      const dEntry = dailyMap.get(r.date)!;
      const minOfDay = r.hour * 60 + r.minute;
      const isHc = isMinuteInRanges(minOfDay, hcRanges);
      const isTempoHc = isMinuteInRanges(minOfDay, tempoRanges);
      const isZenFlexHc = isMinuteInRanges(minOfDay, zenFlexRanges);
      const isWknd = isWeekendOrHoliday(r.date, r.dow);
      const isBonus = r.dow === bonusDay;
      const tColor = getTempoColor(r.date, r.dow);

      totalKwh += r.kwh;
      dEntry.kwh += r.kwh;
      if (isHc) {
        totalHcKwh += r.kwh;
        dEntry.hcKwh += r.kwh;
      } else {
        totalHpKwh += r.kwh;
        dEntry.hpKwh += r.kwh;
      }

      // Zen Week-End & Zen Week-End Plus buckets
      if (isWknd) totalWeekendKwh += r.kwh;
      else totalWeekdayKwh += r.kwh;

      if (isWknd || isHc) totalWeekendHcReducedKwh += r.kwh;
      else totalWeekendHcFullKwh += r.kwh;

      if (isWknd || isBonus) totalWeekendPlusReducedKwh += r.kwh;
      else totalWeekendPlusFullKwh += r.kwh;

      if (isWknd || isBonus || isHc) totalWeekendPlusHcReducedKwh += r.kwh;
      else totalWeekendPlusHcFullKwh += r.kwh;

      const tKey = `${tColor}_${isTempoHc ? 'HC' : 'HP'}` as keyof typeof tempoBuckets;
      tempoBuckets[tKey] += r.kwh;

      // Zen Flex: 20 Sobriété winter weekdays ≈ Tempo RED days
      const isSobrieteDay = tColor === 'RED';
      if (isSobrieteDay) {
        if (isZenFlexHc) zenFlexBuckets.SOB_HC += r.kwh;
        else zenFlexBuckets.SOB_HP += r.kwh;
      } else {
        if (isZenFlexHc) zenFlexBuckets.ECO_HC += r.kwh;
        else zenFlexBuckets.ECO_HP += r.kwh;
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

    // Include remaining daily-only dates (e.g. 365-day Enedis history beyond 60-day load curve)
    // using the exact empirical HC/HP ratios measured from the user's real load curve!
    const readingKwh = totalKwh;
    const empHcRatio = readingKwh > 0 ? totalHcKwh / readingKwh : 0.3;
    const empTempoHcRatio =
      readingKwh > 0
        ? (tempoBuckets.BLUE_HC + tempoBuckets.WHITE_HC + tempoBuckets.RED_HC) / readingKwh
        : 0.32;
    const empZenFlexHcRatio =
      readingKwh > 0
        ? (zenFlexBuckets.ECO_HC + zenFlexBuckets.SOB_HC) / readingKwh
        : 0.68;

    for (const [date, d] of dailyMap) {
      if (readingDates.has(date) || d.kwh <= 0) continue;
      d.hcKwh = d.kwh * empHcRatio;
      d.hpKwh = d.kwh * (1 - empHcRatio);
      totalKwh += d.kwh;
      totalHcKwh += d.hcKwh;
      totalHpKwh += d.hpKwh;

      const isWknd = isWeekendOrHoliday(date, d.dow);
      const isBonus = d.dow === bonusDay;
      if (isWknd) totalWeekendKwh += d.kwh;
      else totalWeekdayKwh += d.kwh;

      if (isWknd) totalWeekendHcReducedKwh += d.kwh;
      else {
        totalWeekendHcReducedKwh += d.hcKwh;
        totalWeekendHcFullKwh += d.hpKwh;
      }

      if (isWknd || isBonus) totalWeekendPlusReducedKwh += d.kwh;
      else totalWeekendPlusFullKwh += d.kwh;

      if (isWknd || isBonus) totalWeekendPlusHcReducedKwh += d.kwh;
      else {
        totalWeekendPlusHcReducedKwh += d.hcKwh;
        totalWeekendPlusHcFullKwh += d.hpKwh;
      }

      const tColor = getTempoColor(date, d.dow);
      tempoBuckets[`${tColor}_HC`] += d.kwh * empTempoHcRatio;
      tempoBuckets[`${tColor}_HP`] += d.kwh * (1 - empTempoHcRatio);

      if (tColor === 'RED') {
        zenFlexBuckets.SOB_HC += d.kwh * empZenFlexHcRatio;
        zenFlexBuckets.SOB_HP += d.kwh * (1 - empZenFlexHcRatio);
      } else {
        zenFlexBuckets.ECO_HC += d.kwh * empZenFlexHcRatio;
        zenFlexBuckets.ECO_HP += d.kwh * (1 - empZenFlexHcRatio);
      }
    }
  } else {
    // Fallback if only daily rows exist
    for (const [date, d] of dailyMap) {
      if (d.kwh <= 0) continue;
      totalKwh += d.kwh;
      totalHcKwh += d.hcKwh;
      totalHpKwh += d.hpKwh;
      const isWknd = isWeekendOrHoliday(date, d.dow);
      const isBonus = d.dow === bonusDay;
      if (isWknd) totalWeekendKwh += d.kwh;
      else totalWeekdayKwh += d.kwh;

      if (isWknd) totalWeekendHcReducedKwh += d.kwh;
      else {
        totalWeekendHcReducedKwh += d.hcKwh;
        totalWeekendHcFullKwh += d.hpKwh;
      }

      if (isWknd || isBonus) totalWeekendPlusReducedKwh += d.kwh;
      else totalWeekendPlusFullKwh += d.kwh;

      if (isWknd || isBonus) totalWeekendPlusHcReducedKwh += d.kwh;
      else {
        totalWeekendPlusHcReducedKwh += d.hcKwh;
        totalWeekendPlusHcFullKwh += d.hpKwh;
      }

      const tColor = getTempoColor(date, d.dow);
      tempoBuckets[`${tColor}_HC`] += d.kwh * 0.32;
      tempoBuckets[`${tColor}_HP`] += d.kwh * 0.68;

      if (tColor === 'RED') {
        zenFlexBuckets.SOB_HC += d.kwh * 0.68;
        zenFlexBuckets.SOB_HP += d.kwh * 0.32;
      } else {
        zenFlexBuckets.ECO_HC += d.kwh * 0.68;
        zenFlexBuckets.ECO_HP += d.kwh * 0.32;
      }
    }
  }

  const sortedDates = [...dailyMap.keys()].sort();
  // Exclude Pmax-only placeholder rows (kwh === 0) from energy day counts and averages
  const energyDates = sortedDates.filter((date) => (dailyMap.get(date)?.kwh ?? 0) > 0);
  const effectiveDates = energyDates.length > 0 ? energyDates : sortedDates;
  const totalDays = Math.max(1, effectiveDates.length);
  const dateFrom = effectiveDates[0] || null;
  const dateTo = effectiveDates[effectiveDates.length - 1] || null;
  const avgDailyKwh = totalKwh / totalDays;
  const annualScale = 365 / totalDays;
  const annualProjectedKwh = totalKwh * annualScale;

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

  // Base load (talon de consommation): P5 of night hours (01h-05h)
  nightPowers.sort((a, b) => a - b);
  const baseLoadW =
    nightPowers.length > 0
      ? Math.round(nightPowers[Math.floor(nightPowers.length * 0.05)])
      : Math.round((avgDailyKwh * 1000) / 24 * 0.35);
  const baseLoadAnnualKwh = Math.round((baseLoadW * 24 * 365) / 1000);
  const baseRefPrice = currentTariffRow?.price_base || currentTariffRow?.price_hp || 0.2016;
  const baseLoadAnnualCostEur = Number((baseLoadAnnualKwh * baseRefPrice).toFixed(0));
  const baseLoadStatus: 'low' | 'normal' | 'high' =
    baseLoadW <= 120 ? 'low' : baseLoadW <= 240 ? 'normal' : 'high';
  const baseLoadLabel =
    baseLoadStatus === 'low'
      ? 'Talon très maîtrisé'
      : baseLoadStatus === 'normal'
      ? 'Talon dans la moyenne'
      : 'Talon élevé — veilles à vérifier';

  // Apply what-if load shifting for tariff simulations
  const shiftedKwh = totalHpKwh * shiftRatio;
  const simHcKwh = totalHcKwh + shiftedKwh;
  const simHpKwh = Math.max(0, totalHpKwh - shiftedKwh);

  // For Tempo: shiftRatio moves HP -> HC, and redReductionRatio cuts RED_HP further
  const simTempo = {
    BLUE_HC: tempoBuckets.BLUE_HC + tempoBuckets.BLUE_HP * shiftRatio,
    BLUE_HP: tempoBuckets.BLUE_HP * (1 - shiftRatio),
    WHITE_HC: tempoBuckets.WHITE_HC + tempoBuckets.WHITE_HP * shiftRatio,
    WHITE_HP: tempoBuckets.WHITE_HP * (1 - shiftRatio),
    RED_HC: tempoBuckets.RED_HC + tempoBuckets.RED_HP * shiftRatio,
    RED_HP: tempoBuckets.RED_HP * (1 - shiftRatio) * (1 - redReductionRatio),
  };

  // For Zen Flex: shiftRatio moves 7h HP -> 17h HC, redReductionRatio cuts Sobriété HP further
  const simZenFlex = {
    ECO_HC: zenFlexBuckets.ECO_HC + zenFlexBuckets.ECO_HP * shiftRatio,
    ECO_HP: zenFlexBuckets.ECO_HP * (1 - shiftRatio),
    SOB_HC: zenFlexBuckets.SOB_HC + zenFlexBuckets.SOB_HP * shiftRatio,
    SOB_HP: zenFlexBuckets.SOB_HP * (1 - shiftRatio) * (1 - redReductionRatio),
  };

  const BONUS_DAY_LABEL: Record<number, string> = { 1: 'Lun', 3: 'Mer', 5: 'Ven' };
  const bonusLabel = BONUS_DAY_LABEL[bonusDay] || 'Mer';

  // Compute cost for each tariff
  const periodMonths = totalDays / 30.4375;
  const comparisons: TariffComparisonItem[] = tariffs.map((t) => {
    const subMonthly = adjustedMonthlySubscription(t.subscription_monthly, t.power_kva, selectedKva);
    const periodSub = subMonthly * periodMonths;
    let periodEnergy = 0;
    const breakdown: Record<string, { kwh: number; cost: number }> = {};

    if (t.type === 'base') {
      const p = t.price_base ?? 0.2001;
      periodEnergy = totalKwh * p;
      breakdown['Base'] = { kwh: Number(totalKwh.toFixed(1)), cost: Number(periodEnergy.toFixed(2)) };
    } else if (t.type === 'hphc') {
      const pHp = t.price_hp ?? 0.2142;
      const pHc = t.price_hc ?? 0.1589;
      const cHp = simHpKwh * pHp;
      const cHc = simHcKwh * pHc;
      periodEnergy = cHp + cHc;
      breakdown['Heures Pleines'] = { kwh: Number(simHpKwh.toFixed(1)), cost: Number(cHp.toFixed(2)) };
      breakdown['Heures Creuses'] = { kwh: Number(simHcKwh.toFixed(1)), cost: Number(cHc.toFixed(2)) };
    } else if (t.type === 'weekend') {
      const pWk = t.price_hp ?? 0.2285;
      const pWe = t.price_weekend ?? 0.1710;
      const shiftedToWe = totalWeekdayKwh * (shiftRatio * 0.5);
      const wkKwh = Math.max(0, totalWeekdayKwh - shiftedToWe);
      const weKwh = totalWeekendKwh + shiftedToWe;
      const cWk = wkKwh * pWk;
      const cWe = weKwh * pWe;
      periodEnergy = cWk + cWe;
      breakdown['Semaine'] = { kwh: Number(wkKwh.toFixed(1)), cost: Number(cWk.toFixed(2)) };
      breakdown['Week-End & Fériés'] = { kwh: Number(weKwh.toFixed(1)), cost: Number(cWe.toFixed(2)) };
    } else if (t.type === 'weekend_hc') {
      const pHp = t.price_hp ?? 0.2359;
      const pRed = t.price_weekend ?? t.price_hc ?? 0.1762;
      const shifted = totalWeekendHcFullKwh * shiftRatio;
      const fullKwh = Math.max(0, totalWeekendHcFullKwh - shifted);
      const redKwh = totalWeekendHcReducedKwh + shifted;
      const cFull = fullKwh * pHp;
      const cRed = redKwh * pRed;
      periodEnergy = cFull + cRed;
      breakdown['HP Semaine'] = { kwh: Number(fullKwh.toFixed(1)), cost: Number(cFull.toFixed(2)) };
      breakdown['HC + WE & Fériés'] = { kwh: Number(redKwh.toFixed(1)), cost: Number(cRed.toFixed(2)) };
    } else if (t.type === 'weekend_plus') {
      const pWk = t.price_hp ?? 0.2259;
      const pRed = t.price_weekend ?? 0.1691;
      const shifted = totalWeekendPlusFullKwh * (shiftRatio * 0.5);
      const fullKwh = Math.max(0, totalWeekendPlusFullKwh - shifted);
      const redKwh = totalWeekendPlusReducedKwh + shifted;
      const cFull = fullKwh * pWk;
      const cRed = redKwh * pRed;
      periodEnergy = cFull + cRed;
      breakdown['Autres jours'] = { kwh: Number(fullKwh.toFixed(1)), cost: Number(cFull.toFixed(2)) };
      breakdown[`WE + ${bonusLabel} + Fériés`] = { kwh: Number(redKwh.toFixed(1)), cost: Number(cRed.toFixed(2)) };
    } else if (t.type === 'weekend_plus_hc') {
      const pHp = t.price_hp ?? 0.2314;
      const pRed = t.price_weekend ?? t.price_hc ?? 0.1731;
      const shifted = totalWeekendPlusHcFullKwh * shiftRatio;
      const fullKwh = Math.max(0, totalWeekendPlusHcFullKwh - shifted);
      const redKwh = totalWeekendPlusHcReducedKwh + shifted;
      const cFull = fullKwh * pHp;
      const cRed = redKwh * pRed;
      periodEnergy = cFull + cRed;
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
      periodEnergy = cEcoHc + cEcoHp + cSobHc + cSobHp;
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
      periodEnergy = cBHC + cBHP + cWHC + cWHP + cRHC + cRHP;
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

    const periodTotal = periodSub + periodEnergy;
    const annualProjectedCost = subMonthly * 12 + periodEnergy * annualScale;
    const effPrice = totalKwh > 0 ? periodTotal / totalKwh : 0;

    return {
      tariffId: t.id,
      code: t.code,
      name: t.name,
      provider: t.provider,
      type: t.type,
      isCurrent: t.is_current === 1,
      powerKva: selectedKva,
      subscriptionMonthly: subMonthly,
      periodSubscriptionCost: Number(periodSub.toFixed(2)),
      periodEnergyCost: Number(periodEnergy.toFixed(2)),
      periodTotalCost: Number(periodTotal.toFixed(2)),
      annualProjectedCost: Number(annualProjectedCost.toFixed(0)),
      effectivePricePerKwh: Number(effPrice.toFixed(4)),
      savingsVsCurrentAnnual: 0,
      breakdown,
      notes: t.notes,
    };
  });

  comparisons.sort((a, b) => a.annualProjectedCost - b.annualProjectedCost);
  const currentComparison = comparisons.find((c) => c.isCurrent) || comparisons[0] || null;
  if (currentComparison) {
    for (const c of comparisons) {
      c.savingsVsCurrentAnnual = Math.round(currentComparison.annualProjectedCost - c.annualProjectedCost);
    }
  }
  const bestTariff = comparisons[0] || null;

  // Daily series with anomaly detection (mean + 1.8 * stddev)
  const dailyKwhVals = sortedDates.map((d) => dailyMap.get(d)!.kwh);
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

  // Monthly series
  const monthlyAcc = new Map<string, { kwh: number; hcKwh: number; days: number }>();
  for (const ds of dailySeries) {
    const ym = ds.date.slice(0, 7);
    const cur = monthlyAcc.get(ym) || { kwh: 0, hcKwh: 0, days: 0 };
    cur.kwh += ds.kwh;
    cur.hcKwh += ds.hcKwh;
    cur.days += 1;
    monthlyAcc.set(ym, cur);
  }
  const refEffPrice = currentComparison?.effectivePricePerKwh || 0.22;
  const monthlySeries = [...monthlyAcc.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({
      month,
      kwh: Number(v.kwh.toFixed(1)),
      avgDailyKwh: Number((v.kwh / Math.max(1, v.days)).toFixed(2)),
      hcSharePct: v.kwh > 0 ? Math.round((v.hcKwh / v.kwh) * 100) : 0,
      estimatedCost: Number((v.kwh * refEffPrice).toFixed(2)),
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
    const daysOfDow = dailySeries.filter((d) => dailyMap.get(d.date)!.dow === dow);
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

  // Top 10 peaks (O(n) selection instead of copying & sorting the entire readings array)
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

  // Optimal HC windows (computed on load-curve kWh so ratios remain accurate)
  const loadCurveTotalKwh = hasLoadCurve
    ? readings.reduce((s, r) => s + r.kwh, 0)
    : totalKwh;
  const optimalHcWindows = candidateWindows
    .map((cw) => ({
      range: cw.range,
      label: cw.label,
      hcKwh: Number(cw.hcKwh.toFixed(1)),
      hcSharePct: loadCurveTotalKwh > 0 ? Math.round((cw.hcKwh / loadCurveTotalKwh) * 100) : 0,
    }))
    .sort((a, b) => b.hcSharePct - a.hcSharePct);

  // Generate personalized actionable recommendations ("Quand & Comment")
  const recommendations: EnergyRecommendation[] = [];
  const hcSharePct = totalKwh > 0 ? Math.round((totalHcKwh / totalKwh) * 100) : 0;
  const weekendSharePct = totalKwh > 0 ? Math.round((totalWeekendKwh / totalKwh) * 100) : 0;

  if (bestTariff && currentComparison && bestTariff.tariffId !== currentComparison.tariffId && bestTariff.savingsVsCurrentAnnual >= 25) {
    recommendations.push({
      id: 'best-tariff',
      priority: 'high',
      category: 'abonnement',
      title: `Passer sur « ${bestTariff.name} »`,
      impactEurYear: bestTariff.savingsVsCurrentAnnual,
      description: `D’après ta courbe de charge réelle (${totalDays} jours), cet abonnement revient à ${bestTariff.annualProjectedCost} €/an contre ${currentComparison.annualProjectedCost} €/an sur ton contrat actuel.`,
      action:
        bestTariff.type === 'tempo'
          ? 'Pense à activer les alertes veille de jour Rouge (22 jours/an) pour éviter le four, lave-linge et sèche-linge entre 6h et 22h.'
          : bestTariff.type === 'hphc'
          ? `Avec ${hcSharePct} % de conso déjà en Heures Creuses, l’option HP/HC est rentabilisée immédiatement.`
          : 'Un changement d’offre chez EDF ou un fournisseur alternatif est gratuit et sans coupure grâce au compteur Linky.',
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
        title: `Baisser la puissance souscrite de ${selectedKva} kVA à ${recommendedKva} kVA`,
        impactEurYear: subSaving,
        description: `Ta puissance maximale enregistrée est de ${(maxPowerVa / 1000).toFixed(2)} kVA (P99 à ${(p99PowerW / 1000).toFixed(2)} kW). Ton abonnement ${selectedKva} kVA est surdimensionné.`,
        action: `Demande la baisse à ${recommendedKva} kVA depuis l’espace client de ton fournisseur (changement Linky à distance sous 24h, ~4 € une seule fois).`,
      });
    }
  } else if (recommendedKva > selectedKva) {
    recommendations.push({
      id: 'kva-risk',
      priority: 'medium',
      category: 'puissance',
      title: `Pics proches ou au-dessus de ${selectedKva} kVA`,
      impactEurYear: null,
      description: `Ta puissance max atteint ${(maxPowerVa / 1000).toFixed(2)} kVA. Risque de disjonction si plusieurs gros appareils tournent ensemble.`,
      action: 'Décale le lancement du lave-linge / sèche-linge hors des heures de cuisson (19h–21h) pour éviter de devoir monter en puissance.',
    });
  }

  // Peak hours recommendation
  const peakHours = [...hourlyProfile].sort((a, b) => b.avgPowerW - a.avgPowerW).slice(0, 3);
  if (hasLoadCurve && peakHours.length > 0 && peakHours[0].avgPowerW > 0) {
    const peakLabels = peakHours.map((p) => `${String(p.hour).padStart(2, '0')}h`).join(', ');
    const potentialShiftEur = Math.round(totalHpKwh * 0.2 * 0.045 * annualScale);
    recommendations.push({
      id: 'peak-hours',
      priority: hcSharePct < 35 ? 'high' : 'medium',
      category: 'horaire',
      title: `Tes pics sont à ${peakLabels} — décale les appareils programmables`,
      impactEurYear: potentialShiftEur > 10 ? potentialShiftEur : null,
      description: `Ta part actuelle en Heures Creuses est de ${hcSharePct} %. Lave-linge, lave-vaisselle et sèche-linge représentent typiquement 15 à 25 % de la facture.`,
      action: `Utilise le départ différé après ${hcRangesStr.split('-')[0] || '22h00'} (ou le week-end). La plage Enedis la plus favorable pour tes habitudes actuelles est : ${optimalHcWindows[0]?.label || '22h00–06h00'} (${optimalHcWindows[0]?.hcSharePct || hcSharePct} % en HC).`,
    });
  }

  // Base load recommendation
  if (baseLoadW > 180) {
    const reducibleW = Math.max(30, baseLoadW - 120);
    const savingBase = Math.round(((reducibleW * 24 * 365) / 1000) * baseRefPrice);
    recommendations.push({
      id: 'base-load',
      priority: baseLoadW > 250 ? 'high' : 'medium',
      category: 'veille',
      title: `Talon de veille nocturne de ${baseLoadW} W (${baseLoadAnnualCostEur} €/an)`,
      impactEurYear: savingBase,
      description: `Même la nuit entre 1h et 5h, l’appartement consomme en permanence ${baseLoadW} W (~${baseLoadAnnualKwh} kWh/an).`,
      action: 'Vérifie les multiprises TV/console/bureau, le réglage du réfrigérateur/congélateur (joints/givre), la box internet ou un appareil laissé en veille.',
    });
  } else if (baseLoadW > 0) {
    recommendations.push({
      id: 'base-load-ok',
      priority: 'info',
      category: 'veille',
      title: `Excellent talon de veille : ${baseLoadW} W (${baseLoadAnnualCostEur} €/an)`,
      impactEurYear: null,
      description: `Ta consommation permanente de fond est très propre (~${baseLoadAnnualKwh} kWh/an).`,
      action: 'Continue ainsi : tes principaux leviers d’économie sont le choix du tarif et le décalage des cycles gros électroménager.',
    });
  }

  return {
    hasData: true,
    hasLoadCurve,
    summary: {
      dateFrom,
      dateTo,
      totalDays,
      readingsCount: readings.length,
      totalKwh: Number(totalKwh.toFixed(1)),
      avgDailyKwh: Number(avgDailyKwh.toFixed(2)),
      annualProjectedKwh: Math.round(annualProjectedKwh),
      hcSharePct,
      weekendSharePct,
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
