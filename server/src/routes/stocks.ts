import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';

const router = Router();
router.use(requireAuth);

router.get('/', (_req, res) => {
  const items = db
    .prepare(`
      SELECT s.*, r.name AS room_name,
        EXISTS(
          SELECT 1 FROM shopping_items si
          WHERE si.stock_item_id = s.id AND si.checked = 0
        ) AS in_shopping_list
      FROM stock_items s
      LEFT JOIN rooms r ON r.id = s.room_id
      ORDER BY
        CASE s.status WHEN 'out' THEN 0 WHEN 'low' THEN 1 ELSE 2 END,
        s.category ASC,
        s.name ASC
    `)
    .all() as Array<Record<string, unknown>>;

  res.json({
    items: items.map((i) => ({ ...i, in_shopping_list: Boolean(i.in_shopping_list) })),
  });
});

const stockBodySchema = z.object({
  name: z.string().trim().min(1, 'Nom requis').max(120),
  category: z.string().trim().max(60).optional().default('Entretien & Ménage'),
  room_id: z.string().nullable().optional(),
  status: z.enum(['ok', 'low', 'out']).optional(),
  current_quantity: z.coerce.number().min(0).max(9999).optional(),
  min_quantity: z.coerce.number().min(0).max(9999).optional(),
  unit: z.string().trim().max(30).optional().default(''),
  default_quantity: z.string().trim().max(40).optional().default('1'),
  notes: z.string().trim().max(200).optional().default(''),
});

function computeStatusFromQty(qty: number, minQty: number): 'ok' | 'low' | 'out' {
  if (qty <= 0) return 'out';
  if (qty <= minQty) return 'low';
  return 'ok';
}

router.post('/', (req, res) => {
  const parsed = stockBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
    return;
  }

  const d = parsed.data;
  const minQty = d.min_quantity ?? 1;
  const curQty =
    d.current_quantity !== undefined
      ? d.current_quantity
      : d.status === 'out'
        ? 0
        : d.status === 'low'
          ? minQty
          : Math.max(2, minQty + 1);
  const status = d.status ?? computeStatusFromQty(curQty, minQty);

  const info = db
    .prepare(`
      INSERT INTO stock_items (
        name, category, room_id, status, current_quantity, min_quantity, unit, default_quantity, notes, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      d.name,
      d.category,
      d.room_id ?? null,
      status,
      curQty,
      minQty,
      d.unit,
      d.default_quantity,
      d.notes,
      new Date().toISOString()
    );

  const item = db
    .prepare(`
      SELECT s.*, r.name AS room_name
      FROM stock_items s
      LEFT JOIN rooms r ON r.id = s.room_id
      WHERE s.id = ?
    `)
    .get(info.lastInsertRowid) as Record<string, unknown>;

  res.status(201).json({ item: { ...item, in_shopping_list: false } });
});

router.patch('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM stock_items WHERE id = ?').get(id) as
    | {
        id: number;
        name: string;
        category: string;
        room_id: string | null;
        status: 'ok' | 'low' | 'out';
        current_quantity: number;
        min_quantity: number;
        unit: string;
        default_quantity: string;
        notes: string;
      }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Produit introuvable' });
    return;
  }

  const parsed = stockBodySchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides' });
    return;
  }

  const d = parsed.data;
  const nextMin = d.min_quantity ?? existing.min_quantity ?? 1;
  let nextQty = d.current_quantity !== undefined ? d.current_quantity : (existing.current_quantity ?? 1);
  let nextStatus: 'ok' | 'low' | 'out' = d.status ?? existing.status;

  if (d.current_quantity !== undefined && d.status === undefined) {
    // Quantity changed -> automatically derive status from threshold
    nextStatus = computeStatusFromQty(nextQty, nextMin);
  } else if (d.min_quantity !== undefined && d.status === undefined) {
    nextStatus = computeStatusFromQty(nextQty, nextMin);
  } else if (d.status !== undefined && d.current_quantity === undefined) {
    // Status pill clicked directly -> keep quantity coherent
    if (d.status === 'out') nextQty = 0;
    else if (d.status === 'low') nextQty = Math.max(0.5, nextMin);
    else if (d.status === 'ok' && nextQty <= nextMin) nextQty = nextMin + 1;
  }

  db.prepare(`
    UPDATE stock_items
    SET name = ?, category = ?, room_id = ?, status = ?,
        current_quantity = ?, min_quantity = ?, unit = ?,
        default_quantity = ?, notes = ?, updated_at = ?
    WHERE id = ?
  `).run(
    d.name ?? existing.name,
    d.category ?? existing.category,
    d.room_id !== undefined ? d.room_id : existing.room_id,
    nextStatus,
    nextQty,
    nextMin,
    d.unit !== undefined ? d.unit : (existing.unit ?? ''),
    d.default_quantity ?? existing.default_quantity,
    d.notes !== undefined ? d.notes : existing.notes,
    new Date().toISOString(),
    id
  );

  const updated = db
    .prepare(`
      SELECT s.*, r.name AS room_name,
        EXISTS(
          SELECT 1 FROM shopping_items si
          WHERE si.stock_item_id = s.id AND si.checked = 0
        ) AS in_shopping_list
      FROM stock_items s
      LEFT JOIN rooms r ON r.id = s.room_id
      WHERE s.id = ?
    `)
    .get(id) as Record<string, unknown>;

  res.json({ item: { ...updated, in_shopping_list: Boolean(updated.in_shopping_list) } });
});

router.post('/:id/add-to-shopping', (req, res) => {
  const id = Number(req.params.id);
  const stock = db.prepare('SELECT * FROM stock_items WHERE id = ?').get(id) as
    | {
        id: number;
        name: string;
        category: string;
        default_quantity: string;
        notes: string;
      }
    | undefined;

  if (!stock) {
    res.status(404).json({ error: 'Produit introuvable' });
    return;
  }

  // Target specified list or default to first list (Supermarché)
  let listId = Number(req.body?.list_id);
  if (!listId) {
    const first = db
      .prepare('SELECT id FROM shopping_lists ORDER BY sort_order ASC, id ASC LIMIT 1')
      .get() as { id: number } | undefined;
    if (!first) {
      res.status(400).json({ error: 'Aucune liste de courses disponible' });
      return;
    }
    listId = first.id;
  }

  // Avoid duplicate unchecked item for same stock item
  const already = db
    .prepare('SELECT id FROM shopping_items WHERE stock_item_id = ? AND checked = 0')
    .get(id);
  if (already) {
    res.json({ ok: true, alreadyInList: true });
    return;
  }

  db.prepare(`
    INSERT INTO shopping_items (list_id, name, quantity, category, note, checked, stock_item_id, added_by, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)
  `).run(
    listId,
    stock.name,
    stock.default_quantity || '1',
    stock.category || 'Entretien & Ménage',
    stock.notes || '',
    stock.id,
    req.user!.id,
    new Date().toISOString()
  );

  res.status(201).json({ ok: true, alreadyInList: false });
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM stock_items WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Produit introuvable' });
    return;
  }
  res.json({ ok: true });
});

export default router;
