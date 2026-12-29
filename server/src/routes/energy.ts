import { Router } from 'express';
import { z } from 'zod';
import { db, getSetting, setSetting } from '../db.js';
import { requireAuth } from '../auth.js';
import {
  computeEnergyAnalytics,
  getEnergyLoadCurve,
  importEnergyText,
  seedDemoEnergyData,
  syncFromExternalApi,
  syncTempoCalendar,
  type EnergyTariffRow,
} from '../services/energyService.js';

const router = Router();
router.use(requireAuth);

// Analytics & tariff comparison
router.get('/analytics', (req, res) => {
  const from = typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? req.query.from : undefined;
  const to = typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to) ? req.query.to : undefined;
  const hcRanges = typeof req.query.hcRanges === 'string' && req.query.hcRanges.trim() ? req.query.hcRanges.trim() : getSetting('energy_hc_ranges', '22:00-06:00');
  const shiftPct = Number(req.query.shiftPct || 0);
  const redReductionPct = Number(req.query.redReductionPct || 0);
  const powerKva = req.query.powerKva ? Number(req.query.powerKva) : undefined;
  const bonusDay = req.query.bonusDay ? Number(req.query.bonusDay) : undefined;
  const pricingMode = req.query.pricingMode === 'historical' ? 'historical' : 'current';

  const result = computeEnergyAnalytics({
    from,
    to,
    hcRanges,
    shiftPct: Number.isFinite(shiftPct) ? shiftPct : 0,
    redReductionPct: Number.isFinite(redReductionPct) ? redReductionPct : 0,
    powerKva: powerKva && [3, 6, 9, 12, 15].includes(powerKva) ? powerKva : undefined,
    bonusDay: bonusDay && [1, 3, 5].includes(bonusDay) ? bonusDay : undefined,
    pricingMode,
  });

  res.json(result);
});

// Explicit 30-min load curve (1 day or 7 consecutive days)
router.get('/load-curve', (req, res) => {
  const date = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : undefined;
  const span = Number(req.query.span) === 7 ? 7 : 1;
  const hcRanges =
    typeof req.query.hcRanges === 'string' && req.query.hcRanges.trim()
      ? req.query.hcRanges.trim()
      : getSetting('energy_hc_ranges', '22:00-06:00');
  const result = getEnergyLoadCurve({ date, span, hcRanges });
  res.json(result);
});

// List all tariffs
router.get('/tariffs', (_req, res) => {
  const tariffs = db
    .prepare('SELECT * FROM energy_tariffs ORDER BY is_current DESC, id ASC')
    .all() as EnergyTariffRow[];
  res.json({ tariffs });
});

const tariffSchema = z.object({
  name: z.string().trim().min(1).max(100),
  provider: z.string().trim().min(1).max(80).default('Personnalisé'),
  type: z.enum([
    'base',
    'hphc',
    'tempo',
    'weekend',
    'weekend_hc',
    'weekend_plus',
    'weekend_plus_hc',
    'zen_flex',
  ]),
  power_kva: z.coerce.number().int().min(3).max(36).default(6),
  subscription_monthly: z.coerce.number().min(0).max(200),
  price_base: z.coerce.number().min(0).max(5).nullable().optional(),
  price_hp: z.coerce.number().min(0).max(5).nullable().optional(),
  price_hc: z.coerce.number().min(0).max(5).nullable().optional(),
  price_tempo_blue_hc: z.coerce.number().min(0).max(5).nullable().optional(),
  price_tempo_blue_hp: z.coerce.number().min(0).max(5).nullable().optional(),
  price_tempo_white_hc: z.coerce.number().min(0).max(5).nullable().optional(),
  price_tempo_white_hp: z.coerce.number().min(0).max(5).nullable().optional(),
  price_tempo_red_hc: z.coerce.number().min(0).max(5).nullable().optional(),
  price_tempo_red_hp: z.coerce.number().min(0).max(5).nullable().optional(),
  price_weekend: z.coerce.number().min(0).max(5).nullable().optional(),
  hc_ranges: z.string().trim().max(80).default('22:00-06:00'),
  is_current: z.boolean().optional(),
  enabled: z.boolean().optional(),
  notes: z.string().trim().max(300).optional().default(''),
});

router.post('/tariffs', (req, res) => {
  const parsed = tariffSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Tarif invalide' });
    return;
  }
  const d = parsed.data;
  const tx = db.transaction(() => {
    if (d.is_current) {
      db.prepare('UPDATE energy_tariffs SET is_current = 0').run();
    }
    const info = db
      .prepare(`
        INSERT INTO energy_tariffs (
          name, provider, type, power_kva, subscription_monthly,
          price_base, price_hp, price_hc,
          price_tempo_blue_hc, price_tempo_blue_hp,
          price_tempo_white_hc, price_tempo_white_hp,
          price_tempo_red_hc, price_tempo_red_hp,
          price_weekend, hc_ranges, is_current, enabled, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        d.name,
        d.provider,
        d.type,
        d.power_kva,
        d.subscription_monthly,
        d.price_base ?? null,
        d.price_hp ?? null,
        d.price_hc ?? null,
        d.price_tempo_blue_hc ?? null,
        d.price_tempo_blue_hp ?? null,
        d.price_tempo_white_hc ?? null,
        d.price_tempo_white_hp ?? null,
        d.price_tempo_red_hc ?? null,
        d.price_tempo_red_hp ?? null,
        d.price_weekend ?? null,
        d.hc_ranges,
        d.is_current ? 1 : 0,
        d.enabled === false ? 0 : 1,
        d.notes
      );
    return Number(info.lastInsertRowid);
  });
  const id = tx();
  const tariff = db.prepare('SELECT * FROM energy_tariffs WHERE id = ?').get(id);
  res.status(201).json({ tariff });
});

router.post('/tariffs/:id/set-current', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID invalide' });
    return;
  }
  const exists = db.prepare('SELECT id FROM energy_tariffs WHERE id = ?').get(id);
  if (!exists) {
    res.status(404).json({ error: 'Tarif introuvable' });
    return;
  }
  const tx = db.transaction(() => {
    db.prepare('UPDATE energy_tariffs SET is_current = 0').run();
    db.prepare('UPDATE energy_tariffs SET is_current = 1, enabled = 1 WHERE id = ?').run(id);
  });
  tx();
  res.json({ ok: true });
});

router.delete('/tariffs/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID invalide' });
    return;
  }
  const row = db
    .prepare('SELECT id, is_current FROM energy_tariffs WHERE id = ?')
    .get(id) as { id: number; is_current: number } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Tarif introuvable' });
    return;
  }
  if (row.is_current) {
    res.status(400).json({ error: 'Définis un autre tarif comme actuel avant de supprimer celui-ci.' });
    return;
  }
  db.prepare('DELETE FROM energy_tariffs WHERE id = ?').run(id);
  res.json({ ok: true });
});

// Import Enedis CSV / JSON (limit 15 MB configured in index.ts)
router.post('/import', (req, res) => {
  const content = typeof req.body?.content === 'string' ? req.body.content : '';
  if (!content.trim()) {
    res.status(400).json({ error: 'Contenu CSV ou JSON manquant.' });
    return;
  }
  try {
    const summary = importEnergyText(content, 'csv');
    res.json({ ok: true, summary });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erreur d’import';
    res.status(400).json({ error: msg });
  }
});

// Seed realistic 90-day demo load curve
router.post('/seed-demo', (_req, res) => {
  const summary = seedDemoEnergyData();
  res.json({ ok: true, summary });
});

// Clear energy data (all or demo only)
router.delete('/data', (req, res) => {
  const onlyDemo = req.query.onlyDemo === 'true';
  const tx = db.transaction(() => {
    if (onlyDemo) {
      db.prepare("DELETE FROM energy_readings WHERE source = 'demo'").run();
      db.prepare("DELETE FROM energy_daily WHERE source = 'demo'").run();
    } else {
      db.prepare('DELETE FROM energy_readings').run();
      db.prepare('DELETE FROM energy_daily').run();
    }
  });
  tx();
  res.json({ ok: true });
});

// External Linky API config (Conso API / MyElectricalData) + daily auto-sync status
router.get('/api-config', (_req, res) => {
  const provider = getSetting('energy_api_provider', 'conso_api');
  const prm = getSetting('energy_prm', '');
  const token = getSetting('energy_api_token', '');
  const hcRanges = getSetting('energy_hc_ranges', '22:00-06:00');
  const autoSync = getSetting('energy_auto_sync', 'true') !== 'false';
  const lastSyncAt = getSetting('energy_last_sync_at', '') || null;
  const lastSyncStatus = getSetting('energy_last_sync_status', '') || null;
  const lastSyncSummary = getSetting('energy_last_sync_summary', '') || null;
  res.json({
    provider,
    prm,
    tokenConfigured: Boolean(token && token.length > 0),
    hcRanges,
    autoSync,
    lastSyncAt,
    lastSyncStatus,
    lastSyncSummary,
  });
});

router.put('/api-config', (req, res) => {
  const schema = z.object({
    provider: z.enum(['conso_api', 'myelectricaldata']).optional(),
    prm: z.string().trim().max(24).optional(),
    token: z.string().trim().max(400).optional(),
    hcRanges: z.string().trim().max(80).optional(),
    autoSync: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Configuration invalide' });
    return;
  }
  if (parsed.data.provider) setSetting('energy_api_provider', parsed.data.provider);
  if (parsed.data.prm !== undefined) setSetting('energy_prm', parsed.data.prm.replace(/\s+/g, ''));
  if (parsed.data.token) setSetting('energy_api_token', parsed.data.token);
  if (parsed.data.hcRanges) setSetting('energy_hc_ranges', parsed.data.hcRanges);
  if (parsed.data.autoSync !== undefined) {
    setSetting('energy_auto_sync', parsed.data.autoSync ? 'true' : 'false');
  }
  res.json({ ok: true });
});

router.post('/sync-api', async (req, res) => {
  const rawProvider = req.body?.provider || getSetting('energy_api_provider', 'conso_api');
  if (rawProvider !== 'conso_api' && rawProvider !== 'myelectricaldata') {
    res.status(400).json({ error: 'Fournisseur API non supporté.' });
    return;
  }
  const provider = rawProvider;
  const prm = String(req.body?.prm || getSetting('energy_prm', '')).replace(/\s+/g, '');
  const token = String(req.body?.token || getSetting('energy_api_token', '')).trim();
  const days = Math.min(730, Math.max(7, Number(req.body?.days || 730) || 730));

  if (!prm || !token) {
    res.status(400).json({ error: 'Renseigne ton numéro PRM (14 chiffres) et ton token API.' });
    return;
  }
  try {
    // Persist credentials cleanly when supplied directly on sync
    if (req.body?.provider) setSetting('energy_api_provider', provider);
    if (req.body?.prm) setSetting('energy_prm', prm);
    if (req.body?.token) setSetting('energy_api_token', token);
    if (req.body?.autoSync !== undefined) {
      setSetting('energy_auto_sync', req.body.autoSync ? 'true' : 'false');
    }

    const result = await syncFromExternalApi({ provider, prm, token, days });
    // Also refresh EDF Tempo calendar silently
    try {
      await syncTempoCalendar();
    } catch {
      // non-fatal
    }
    res.json({ ok: true, result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erreur de synchronisation API';
    setSetting('energy_last_sync_at', new Date().toISOString());
    setSetting('energy_last_sync_status', `error: ${msg.slice(0, 180)}`);
    res.status(400).json({ error: msg });
  }
});

// Sync official EDF Tempo calendar
router.post('/sync-tempo', async (_req, res) => {
  try {
    const result = await syncTempoCalendar();
    res.json({ ok: true, result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Impossible de joindre api-couleur-tempo.fr';
    res.status(400).json({ error: `Échec synchro Tempo : ${msg}` });
  }
});

export default router;
