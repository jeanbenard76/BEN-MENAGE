import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';

const router = Router();
router.use(requireAuth);

router.get('/lists', (_req, res) => {
  const lists = db
    .prepare(`
      SELECT
        l.*,
        COUNT(CASE WHEN i.checked = 0 THEN 1 END) AS unchecked_count,
        COUNT(i.id) AS total_count
      FROM shopping_lists l
      LEFT JOIN shopping_items i ON i.list_id = l.id
      GROUP BY l.id
      ORDER BY l.sort_order ASC, l.id ASC
    `)
    .all();

  const items = db
    .prepare(`
      SELECT
        i.*,
        u.name AS added_by_name,
        u.avatar_color AS added_by_color
      FROM shopping_items i
      LEFT JOIN users u ON u.id = i.added_by
      ORDER BY i.checked ASC, i.category ASC, i.created_at DESC
    `)
    .all() as Array<Record<string, unknown>>;

  res.json({
    lists,
    items: items.map((i) => ({ ...i, checked: Boolean(i.checked) })),
  });
});

const createListSchema = z.object({
  name: z.string().trim().min(1, 'Nom requis').max(60),
  icon: z.string().trim().max(30).optional().default('shopping-cart'),
});

router.post('/lists', (req, res) => {
  const parsed = createListSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
    return;
  }
  const maxOrder =
    (db.prepare('SELECT MAX(sort_order) as m FROM shopping_lists').get() as { m: number | null }).m ??
    0;
  const info = db
    .prepare('INSERT INTO shopping_lists (name, icon, sort_order, created_at) VALUES (?, ?, ?, ?)')
    .run(parsed.data.name, parsed.data.icon, maxOrder + 1, new Date().toISOString());
  const list = db.prepare('SELECT * FROM shopping_lists WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ list });
});

router.delete('/lists/:id', (req, res) => {
  const id = Number(req.params.id);
  const count = (db.prepare('SELECT COUNT(*) as c FROM shopping_lists').get() as { c: number }).c;
  if (count <= 1) {
    res.status(400).json({ error: 'Vous devez conserver au moins une liste de courses.' });
    return;
  }
  const result = db.prepare('DELETE FROM shopping_lists WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Liste introuvable' });
    return;
  }
  res.json({ ok: true });
});

const createItemSchema = z.object({
  list_id: z.number().int().positive(),
  name: z.string().trim().min(1, 'Nom de l’article requis').max(120),
  quantity: z.string().trim().max(80).optional().default(''),
  category: z.string().trim().max(50).optional().default('Épicerie salée'),
  note: z.string().trim().max(600).optional().default(''),
  stock_item_id: z.number().int().positive().nullable().optional(),
});

router.post('/items', (req, res) => {
  const parsed = createItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
    return;
  }

  const d = parsed.data;
  const listExists = db.prepare('SELECT id FROM shopping_lists WHERE id = ?').get(d.list_id);
  if (!listExists) {
    res.status(404).json({ error: 'Liste introuvable' });
    return;
  }
  let validStockId: number | null = d.stock_item_id ?? null;
  if (validStockId) {
    const stockExists = db.prepare('SELECT id FROM stock_items WHERE id = ?').get(validStockId);
    if (!stockExists) validStockId = null;
  }

  const info = db
    .prepare(`
      INSERT INTO shopping_items (list_id, name, quantity, category, note, checked, stock_item_id, added_by, created_at)
      VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)
    `)
    .run(
      d.list_id,
      d.name,
      d.quantity,
      d.category,
      d.note,
      validStockId,
      req.user!.id,
      new Date().toISOString()
    );

  const item = db
    .prepare(`
      SELECT i.*, u.name AS added_by_name, u.avatar_color AS added_by_color
      FROM shopping_items i
      LEFT JOIN users u ON u.id = i.added_by
      WHERE i.id = ?
    `)
    .get(info.lastInsertRowid) as Record<string, unknown>;

  res.status(201).json({ item: { ...item, checked: Boolean(item.checked) } });
});

const updateItemSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  quantity: z.string().trim().max(80).optional(),
  category: z.string().trim().max(50).optional(),
  note: z.string().trim().max(600).optional(),
  checked: z.boolean().optional(),
});

router.patch('/items/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM shopping_items WHERE id = ?').get(id) as
    | {
        id: number;
        name: string;
        quantity: string;
        category: string;
        note: string;
        checked: number;
        checked_at: string | null;
        stock_item_id: number | null;
      }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Article introuvable' });
    return;
  }

  const parsed = updateItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides' });
    return;
  }

  const d = parsed.data;
  const nowIso = new Date().toISOString();
  const nextChecked = d.checked !== undefined ? (d.checked ? 1 : 0) : existing.checked;
  const nextCheckedAt =
    d.checked !== undefined ? (d.checked ? nowIso : null) : existing.checked_at;

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE shopping_items
      SET name = ?, quantity = ?, category = ?, note = ?, checked = ?, checked_at = ?
      WHERE id = ?
    `).run(
      d.name ?? existing.name,
      d.quantity ?? existing.quantity,
      d.category ?? existing.category,
      d.note ?? existing.note,
      nextChecked,
      nextCheckedAt,
      id
    );

    // If linked to a stock item and transitioning from unchecked -> checked, restock cleanly once!
    if (d.checked === true && !existing.checked && existing.stock_item_id) {
      const stockRow = db
        .prepare('SELECT current_quantity, min_quantity, unit FROM stock_items WHERE id = ?')
        .get(existing.stock_item_id) as
        | { current_quantity: number; min_quantity: number; unit: string }
        | undefined;
      const qtyStr = (d.quantity ?? existing.quantity ?? '').trim();
      const numMatch = qtyStr.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
      const parsedNum = numMatch ? Number(numMatch[1].replace(',', '.')) : 1;
      const parsedUnit = (numMatch?.[2] || '').trim().toLowerCase();
      const stockUnit = (stockRow?.unit || '').trim().toLowerCase();
      // Avoid adding e.g. "500 ml" as +500 units when stock tracks bottles/packs
      const isWeightVolMismatch =
        /^(g|gr|ml|cl)$/i.test(parsedUnit) && stockUnit !== parsedUnit;
      const boughtQty =
        !isWeightVolMismatch && Number.isFinite(parsedNum) && parsedNum > 0 && parsedNum <= 50
          ? parsedNum
          : 1;
      const curQty = stockRow?.current_quantity ?? 0;
      const minQty = stockRow?.min_quantity ?? 1;
      const nextQty = Math.max(curQty + boughtQty, minQty + 1);
      db.prepare(
        "UPDATE stock_items SET status = 'ok', current_quantity = ?, updated_at = ? WHERE id = ?"
      ).run(nextQty, nowIso, existing.stock_item_id);
    }
  });
  tx();

  const updated = db
    .prepare(`
      SELECT i.*, u.name AS added_by_name, u.avatar_color AS added_by_color
      FROM shopping_items i
      LEFT JOIN users u ON u.id = i.added_by
      WHERE i.id = ?
    `)
    .get(id) as Record<string, unknown>;

  res.json({ item: { ...updated, checked: Boolean(updated.checked) } });
});

router.delete('/items/:id', (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM shopping_items WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Article introuvable' });
    return;
  }
  res.json({ ok: true });
});

router.post('/lists/:id/clear-checked', (req, res) => {
  const id = Number(req.params.id);
  const result = db
    .prepare('DELETE FROM shopping_items WHERE list_id = ? AND checked = 1')
    .run(id);
  res.json({ deleted: result.changes });
});

export default router;
