import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { z } from 'zod';
import { db, getAllSettings, setSetting } from '../db.js';
import { requireAuth } from '../auth.js';
import {
  getDeadlineReminderCandidates,
  getReminderCandidates,
  runReminderDispatch,
  sendTestEmail,
} from '../scheduler.js';

const router = Router();
router.use(requireAuth);

const ALLOWED_KEYS = [
  'household_name',
  'app_url',
  'email_enabled',
  'email_check_time',
  'default_grace_days',
  'reminder_cooldown_days',
  'email_include_low_stock',
  'email_daily_global',
  'email_mode',
  'smtp_host',
  'smtp_port',
  'smtp_secure',
  'smtp_user',
  'smtp_pass',
  'smtp_from',
] as const;

router.get('/', (_req, res) => {
  const raw = getAllSettings();
  const safe: Record<string, string | boolean> = {};
  for (const key of ALLOWED_KEYS) {
    if (key === 'smtp_pass') {
      safe.smtp_pass_configured = Boolean(raw.smtp_pass && raw.smtp_pass.length > 0);
      safe.smtp_pass = '';
    } else {
      safe[key] = raw[key] ?? '';
    }
  }
  safe.last_scheduler_run_date = raw.last_scheduler_run_date ?? '';

  const previewTasks = getReminderCandidates(true);
  const previewDeadlines = getDeadlineReminderCandidates(true);
  const emailLogs = db
    .prepare('SELECT * FROM email_logs ORDER BY sent_at DESC LIMIT 25')
    .all();

  res.json({
    settings: safe,
    previewTasks,
    previewDeadlines,
    emailLogs,
  });
});

const updateSettingsSchema = z.object({
  household_name: z.string().trim().min(1).max(60).optional(),
  app_url: z
    .string()
    .trim()
    .max(250)
    .refine((v) => !v || /^https?:\/\//i.test(v), 'URL de l’app invalide (http/https requis)')
    .optional(),
  email_enabled: z.union([z.boolean(), z.enum(['true', 'false'])]).optional(),
  email_check_time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure invalide (00:00 à 23:59)')
    .optional(),
  default_grace_days: z.coerce.number().int().min(0).max(30).optional(),
  reminder_cooldown_days: z.coerce.number().int().min(1).max(30).optional(),
  email_include_low_stock: z.union([z.boolean(), z.enum(['true', 'false'])]).optional(),
  email_daily_global: z.union([z.boolean(), z.enum(['true', 'false'])]).optional(),
  email_mode: z.enum(['shared_digest', 'per_user']).optional(),
  smtp_host: z.string().trim().max(160).optional(),
  smtp_port: z.coerce.number().int().min(1).max(65535).optional(),
  smtp_secure: z.union([z.boolean(), z.enum(['true', 'false'])]).optional(),
  smtp_user: z.string().trim().max(160).optional(),
  smtp_pass: z.string().max(250).optional(),
  smtp_from: z.string().trim().max(200).optional(),
});

router.put('/', (req, res) => {
  const parsed = updateSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Paramètres invalides' });
    return;
  }

  const data = parsed.data;
  for (const [key, val] of Object.entries(data)) {
    if (val === undefined) continue;
    // Do not erase existing SMTP password when left blank in the UI form
    if (key === 'smtp_pass' && val === '') continue;
    setSetting(key, String(val));
  }

  res.json({ ok: true });
});

router.post('/test-email', async (req, res) => {
  const emailCheck = z.string().trim().email().safeParse(req.body?.email);
  const targetEmail = emailCheck.success ? emailCheck.data : req.user!.email;

  try {
    await sendTestEmail(targetEmail);
    res.json({ ok: true, message: `Email de test envoyé à ${targetEmail}.` });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erreur SMTP inconnue';
    res.status(400).json({ error: `Échec de l’envoi : ${msg}` });
  }
});

// Safe hot-backup of the SQLite database (WAL-safe via better-sqlite3 db.backup, scrubbing _jwt_secret)
router.get('/backup', async (_req, res) => {
  const dateTag = new Date().toISOString().slice(0, 10);
  const rand = crypto.randomBytes(6).toString('hex');
  const tmpFile = path.join(os.tmpdir(), `benmenage-backup-${Date.now()}-${rand}.db`);
  try {
    await db.backup(tmpFile);
    // Remove server signing/encryption master key from downloaded backup
    try {
      const backupDb = new Database(tmpFile);
      backupDb.prepare("DELETE FROM app_settings WHERE key = '_jwt_secret'").run();
      backupDb.close();
    } catch {
      // ignore if scrubbing fails
    }
    res.download(tmpFile, `benmenage-backup-${dateTag}.db`, (err) => {
      fs.unlink(tmpFile, () => undefined);
      if (err && !res.headersSent) {
        res.status(500).json({ error: 'Erreur lors du téléchargement de la sauvegarde.' });
      }
    });
  } catch (err) {
    fs.unlink(tmpFile, () => undefined);
    const msg = err instanceof Error ? err.message : 'Erreur backup';
    res.status(500).json({ error: `Échec de la sauvegarde : ${msg}` });
  }
});

router.post('/send-reminders-now', async (req, res) => {
  const ignoreCooldown = req.body?.ignoreCooldown !== false;
  try {
    const result = await runReminderDispatch({ manual: true, ignoreCooldown });
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erreur SMTP inconnue';
    res.status(400).json({ error: `Échec de l’envoi : ${msg}` });
  }
});

export default router;
