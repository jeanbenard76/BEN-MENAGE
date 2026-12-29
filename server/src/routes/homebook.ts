import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import { addMonthsSafe, diffDays, getTodayDateStr } from '../utils/dates.js';

const router = Router();
router.use(requireAuth);

interface DeadlineRow {
  id: number;
  title: string;
  category: string;
  due_date: string;
  recurrence_months: number;
  remind_days_before: number;
  email_reminder_enabled: number;
  last_reminded_at: string | null;
  provider: string;
  reference: string;
  amount: string;
  notes: string;
  completed: number;
  created_at: string;
  updated_at: string;
}

function addMonths(dateStr: string, months: number): string {
  return addMonthsSafe(dateStr, months);
}

function hydrateDeadline(row: DeadlineRow, today: string) {
  const daysUntilDue = diffDays(row.due_date, today);
  let status: 'overdue' | 'upcoming' | 'ok' | 'done' = 'ok';
  if (row.completed) status = 'done';
  else if (daysUntilDue < 0) status = 'overdue';
  else if (daysUntilDue <= row.remind_days_before) status = 'upcoming';

  return {
    ...row,
    email_reminder_enabled: Boolean(row.email_reminder_enabled),
    completed: Boolean(row.completed),
    days_until_due: daysUntilDue,
    status,
  };
}

interface NoteField {
  type: 'phone' | 'email' | 'code' | 'url' | 'address' | 'text';
  label: string;
  value: string;
}

function parseNoteFields(raw: unknown): NoteField[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((f): f is NoteField => f && typeof f === 'object' && typeof f.value === 'string' && f.value.trim().length > 0)
      .map((f) => ({
        type: (['phone', 'email', 'code', 'url', 'address', 'text'].includes(f.type)
          ? f.type
          : 'text') as NoteField['type'],
        label: typeof f.label === 'string' ? f.label.trim() : '',
        value: f.value.trim(),
      }));
  } catch {
    return [];
  }
}

function hydrateNote(row: Record<string, unknown>) {
  return {
    ...row,
    pinned: Boolean(row.pinned),
    fields: parseNoteFields(row.fields),
  };
}

router.get('/', (_req, res) => {
  const today = getTodayDateStr();

  const deadlineRows = db
    .prepare('SELECT * FROM home_deadlines ORDER BY completed ASC, due_date ASC, id ASC')
    .all() as DeadlineRow[];

  const notes = (
    db
      .prepare('SELECT * FROM home_notes ORDER BY pinned DESC, category ASC, title ASC')
      .all() as Array<Record<string, unknown>>
  ).map(hydrateNote);

  const clRows = db
    .prepare('SELECT * FROM checklists ORDER BY sort_order ASC, id ASC')
    .all() as Array<{
      id: number;
      title: string;
      emoji: string;
      description: string;
      sort_order: number;
      created_at: string;
    }>;

  const itemRows = db
    .prepare('SELECT * FROM checklist_items ORDER BY sort_order ASC, id ASC')
    .all() as Array<{
      id: number;
      checklist_id: number;
      label: string;
      section: string;
      checked: number;
      sort_order: number;
    }>;

  const byCl = new Map<number, typeof itemRows>();
  for (const it of itemRows) {
    const arr = byCl.get(it.checklist_id) || [];
    arr.push(it);
    byCl.set(it.checklist_id, arr);
  }

  const checklists = clRows.map((c) => {
    const items = (byCl.get(c.id) || []).map((i) => ({ ...i, checked: Boolean(i.checked) }));
    const checkedCount = items.filter((i) => i.checked).length;
    return {
      ...c,
      items,
      checked_count: checkedCount,
      total_count: items.length,
    };
  });

  res.json({
    deadlines: deadlineRows.map((d) => hydrateDeadline(d, today)),
    notes,
    checklists,
  });
});

// ---- DEADLINES ----
const deadlineSchema = z.object({
  title: z.string().trim().min(1, 'Titre requis').max(140),
  category: z
    .enum(['garantie', 'logement', 'assurance', 'admin', 'vehicule', 'sante', 'abonnement'])
    .optional()
    .default('logement'),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide (AAAA-MM-JJ)'),
  recurrence_months: z.number().int().min(0).max(120).optional().default(0),
  remind_days_before: z.number().int().min(0).max(365).optional().default(30),
  email_reminder_enabled: z.boolean().optional().default(true),
  provider: z.string().trim().max(120).optional().default(''),
  reference: z.string().trim().max(120).optional().default(''),
  amount: z.string().trim().max(60).optional().default(''),
  notes: z.string().trim().max(600).optional().default(''),
  completed: z.boolean().optional().default(false),
});

router.post('/deadlines', (req, res) => {
  const parsed = deadlineSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
    return;
  }
  const d = parsed.data;
  const nowIso = new Date().toISOString();
  const info = db
    .prepare(`
      INSERT INTO home_deadlines (
        title, category, due_date, recurrence_months, remind_days_before,
        email_reminder_enabled, provider, reference, amount, notes,
        completed, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      d.title,
      d.category,
      d.due_date,
      d.recurrence_months,
      d.remind_days_before,
      d.email_reminder_enabled ? 1 : 0,
      d.provider,
      d.reference,
      d.amount,
      d.notes,
      d.completed ? 1 : 0,
      nowIso,
      nowIso
    );

  const row = db
    .prepare('SELECT * FROM home_deadlines WHERE id = ?')
    .get(info.lastInsertRowid) as DeadlineRow;
  res.status(201).json({ deadline: hydrateDeadline(row, getTodayDateStr()) });
});

router.patch('/deadlines/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM home_deadlines WHERE id = ?').get(id) as
    | DeadlineRow
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Échéance introuvable' });
    return;
  }

  const parsed = deadlineSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
    return;
  }
  const d = parsed.data;

  db.prepare(`
    UPDATE home_deadlines SET
      title = ?, category = ?, due_date = ?, recurrence_months = ?,
      remind_days_before = ?, email_reminder_enabled = ?,
      provider = ?, reference = ?, amount = ?, notes = ?,
      completed = ?, updated_at = ?
    WHERE id = ?
  `).run(
    d.title ?? existing.title,
    d.category ?? existing.category,
    d.due_date ?? existing.due_date,
    d.recurrence_months !== undefined ? d.recurrence_months : existing.recurrence_months,
    d.remind_days_before !== undefined ? d.remind_days_before : existing.remind_days_before,
    d.email_reminder_enabled !== undefined
      ? d.email_reminder_enabled
        ? 1
        : 0
      : existing.email_reminder_enabled,
    d.provider !== undefined ? d.provider : existing.provider,
    d.reference !== undefined ? d.reference : existing.reference,
    d.amount !== undefined ? d.amount : existing.amount,
    d.notes !== undefined ? d.notes : existing.notes,
    d.completed !== undefined ? (d.completed ? 1 : 0) : existing.completed,
    new Date().toISOString(),
    id
  );

  const row = db.prepare('SELECT * FROM home_deadlines WHERE id = ?').get(id) as DeadlineRow;
  res.json({ deadline: hydrateDeadline(row, getTodayDateStr()) });
});

router.post('/deadlines/:id/complete', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM home_deadlines WHERE id = ?').get(id) as
    | DeadlineRow
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Échéance introuvable' });
    return;
  }

  const nowIso = new Date().toISOString();
  if (existing.recurrence_months > 0) {
    const nextDate = addMonths(existing.due_date, existing.recurrence_months);
    db.prepare(
      'UPDATE home_deadlines SET due_date = ?, last_reminded_at = NULL, completed = 0, updated_at = ? WHERE id = ?'
    ).run(nextDate, nowIso, id);
  } else {
    db.prepare(
      'UPDATE home_deadlines SET completed = ?, last_reminded_at = NULL, updated_at = ? WHERE id = ?'
    ).run(existing.completed ? 0 : 1, nowIso, id);
  }

  const row = db.prepare('SELECT * FROM home_deadlines WHERE id = ?').get(id) as DeadlineRow;
  res.json({ deadline: hydrateDeadline(row, getTodayDateStr()) });
});

router.delete('/deadlines/:id', (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM home_deadlines WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Échéance introuvable' });
    return;
  }
  res.json({ ok: true });
});

// ---- APARTMENT INFO / NOTES ----
const noteFieldSchema = z.object({
  type: z.enum(['phone', 'email', 'code', 'url', 'address', 'text']).optional().default('text'),
  label: z.string().trim().max(50).optional().default(''),
  value: z.string().trim().min(1).max(300),
});

const noteSchema = z.object({
  title: z.string().trim().min(1, 'Titre requis').max(120),
  category: z.enum(['acces', 'contacts', 'equipements', 'dimensions', 'infos']).optional().default('infos'),
  value: z.string().trim().max(200).optional().default(''),
  details: z.string().trim().max(1500).optional().default(''),
  fields: z.array(noteFieldSchema).max(20).optional().default([]),
  pinned: z.boolean().optional().default(false),
});

router.post('/notes', (req, res) => {
  const parsed = noteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
    return;
  }
  const d = parsed.data;
  const info = db
    .prepare(
      'INSERT INTO home_notes (title, category, value, details, fields, pinned, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      d.title,
      d.category,
      d.value,
      d.details,
      JSON.stringify(d.fields),
      d.pinned ? 1 : 0,
      new Date().toISOString()
    );
  const note = db.prepare('SELECT * FROM home_notes WHERE id = ?').get(info.lastInsertRowid) as Record<
    string,
    unknown
  >;
  res.status(201).json({ note: hydrateNote(note) });
});

router.patch('/notes/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM home_notes WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Fiche introuvable' });
    return;
  }
  const parsed = noteSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides' });
    return;
  }
  const d = parsed.data;
  db.prepare(
    'UPDATE home_notes SET title = ?, category = ?, value = ?, details = ?, fields = ?, pinned = ?, updated_at = ? WHERE id = ?'
  ).run(
    d.title ?? existing.title,
    d.category ?? existing.category,
    d.value !== undefined ? d.value : existing.value,
    d.details !== undefined ? d.details : existing.details,
    d.fields !== undefined ? JSON.stringify(d.fields) : (existing.fields ?? '[]'),
    d.pinned !== undefined ? (d.pinned ? 1 : 0) : existing.pinned,
    new Date().toISOString(),
    id
  );
  const updated = db.prepare('SELECT * FROM home_notes WHERE id = ?').get(id) as Record<
    string,
    unknown
  >;
  res.json({ note: hydrateNote(updated) });
});

router.delete('/notes/:id', (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM home_notes WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Fiche introuvable' });
    return;
  }
  res.json({ ok: true });
});

// ---- REUSABLE CHECKLISTS ----
const checklistSchema = z.object({
  title: z.string().trim().min(1, 'Titre requis').max(100),
  emoji: z.string().trim().max(10).optional().default('🧳'),
  description: z.string().trim().max(250).optional().default(''),
});

router.post('/checklists', (req, res) => {
  const parsed = checklistSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
    return;
  }
  const maxOrder =
    (db.prepare('SELECT MAX(sort_order) as m FROM checklists').get() as { m: number | null }).m ?? 0;
  const info = db
    .prepare(
      'INSERT INTO checklists (title, emoji, description, sort_order, created_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(
      parsed.data.title,
      parsed.data.emoji || '🧳',
      parsed.data.description,
      maxOrder + 1,
      new Date().toISOString()
    );
  const checklist = db.prepare('SELECT * FROM checklists WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({
    checklist: { ...(checklist as Record<string, unknown>), items: [], checked_count: 0, total_count: 0 },
  });
});

router.delete('/checklists/:id', (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM checklists WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Checklist introuvable' });
    return;
  }
  res.json({ ok: true });
});

router.post('/checklists/:id/reset', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE checklist_items SET checked = 0 WHERE checklist_id = ?').run(id);
  res.json({ ok: true });
});

const clItemSchema = z.object({
  label: z.string().trim().min(1, 'Texte requis').max(180),
  section: z.string().trim().max(60).optional().default('Général'),
});

router.post('/checklists/:id/items', (req, res) => {
  const clId = Number(req.params.id);
  const exists = db.prepare('SELECT id FROM checklists WHERE id = ?').get(clId);
  if (!exists) {
    res.status(404).json({ error: 'Checklist introuvable' });
    return;
  }
  const parsed = clItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
    return;
  }
  const maxOrder =
    (
      db
        .prepare('SELECT MAX(sort_order) as m FROM checklist_items WHERE checklist_id = ?')
        .get(clId) as { m: number | null }
    ).m ?? 0;
  const info = db
    .prepare(
      'INSERT INTO checklist_items (checklist_id, label, section, checked, sort_order) VALUES (?, ?, ?, 0, ?)'
    )
    .run(clId, parsed.data.label, parsed.data.section || 'Général', maxOrder + 1);
  const item = db
    .prepare('SELECT * FROM checklist_items WHERE id = ?')
    .get(info.lastInsertRowid) as Record<string, unknown>;
  res.status(201).json({ item: { ...item, checked: Boolean(item.checked) } });
});

router.patch('/checklist-items/:itemId', (req, res) => {
  const itemId = Number(req.params.itemId);
  const existing = db.prepare('SELECT * FROM checklist_items WHERE id = ?').get(itemId) as
    | { id: number; label: string; section: string; checked: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Élément introuvable' });
    return;
  }
  const checked =
    typeof req.body?.checked === 'boolean' ? (req.body.checked ? 1 : 0) : existing.checked;
  const label =
    typeof req.body?.label === 'string' && req.body.label.trim()
      ? req.body.label.trim().slice(0, 180)
      : existing.label;
  const section =
    typeof req.body?.section === 'string' && req.body.section.trim()
      ? req.body.section.trim().slice(0, 60)
      : existing.section;

  db.prepare('UPDATE checklist_items SET label = ?, section = ?, checked = ? WHERE id = ?').run(
    label,
    section,
    checked,
    itemId
  );
  res.json({ ok: true });
});

router.delete('/checklist-items/:itemId', (req, res) => {
  const itemId = Number(req.params.itemId);
  const result = db.prepare('DELETE FROM checklist_items WHERE id = ?').run(itemId);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Élément introuvable' });
    return;
  }
  res.json({ ok: true });
});

export default router;
