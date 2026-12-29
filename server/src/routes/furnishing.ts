import { Router } from 'express';
import { z } from 'zod';
import { db, getSetting, setSetting } from '../db.js';
import { requireAuth } from '../auth.js';
import { importFurnishingFromUrl, inferStoreFromUrl } from '../services/furnishingImporter.js';

const router = Router();
router.use(requireAuth);

const FURNISHING_CATEGORIES = [
  'canape',
  'fauteuil',
  'table_basse',
  'meuble_tv',
  'table',
  'chaises',
  'rangement',
  'lit',
  'bureau',
  'luminaire',
  'tapis',
  'deco',
] as const;

const FURNISHING_STATUSES = ['idea', 'shortlist', 'chosen', 'bought', 'rejected'] as const;
const CORNER_SIDES = ['', 'gauche', 'droite', 'reversible', 'panoramique'] as const;

interface FurnishingRow {
  id: number;
  title: string;
  category: string;
  room_id: string | null;
  room_name?: string | null;
  url: string;
  image_url: string;
  store: string;
  price: number | null;
  length_cm: number | null;
  depth_cm: number | null;
  height_cm: number | null;
  is_corner: number;
  corner_side: string;
  color_material: string;
  status: string;
  is_favorite: number;
  notes: string;
  added_by: number | null;
  added_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface SpaceConstraint {
  max_length_cm: number | null;
  max_depth_cm: number | null;
  max_height_cm: number | null;
  max_price: number | null;
}

function getConstraintsMap(): Record<string, SpaceConstraint> {
  const raw = getSetting('furnishing_constraints', '{}');
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed as Record<string, SpaceConstraint>;
  } catch {
    // ignore malformed json
  }
  return {};
}

function hydrateItem(row: FurnishingRow) {
  return {
    ...row,
    is_corner: Boolean(row.is_corner),
    is_favorite: Boolean(row.is_favorite),
  };
}

router.get('/', (_req, res) => {
  const rows = db
    .prepare(`
      SELECT
        f.*,
        r.name AS room_name,
        u.name AS added_by_name
      FROM furnishing_items f
      LEFT JOIN rooms r ON r.id = f.room_id
      LEFT JOIN users u ON u.id = f.added_by
      ORDER BY
        CASE f.status
          WHEN 'chosen' THEN 1
          WHEN 'shortlist' THEN 2
          WHEN 'idea' THEN 3
          WHEN 'bought' THEN 4
          WHEN 'rejected' THEN 5
          ELSE 6
        END ASC,
        f.is_favorite DESC,
        f.updated_at DESC
    `)
    .all() as FurnishingRow[];

  res.json({
    items: rows.map(hydrateItem),
    constraints: getConstraintsMap(),
  });
});

router.post('/import-url', async (req, res) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  if (!rawUrl) {
    res.status(400).json({ error: 'Colle le lien d’un produit à analyser.' });
    return;
  }
  try {
    const preview = await importFurnishingFromUrl(rawUrl);
    res.json({ preview });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Impossible d’analyser ce lien.',
    });
  }
});

const constraintSchema = z.object({
  category: z.string().trim().min(1).max(40),
  max_length_cm: z.number().positive().max(2000).nullable().optional().default(null),
  max_depth_cm: z.number().positive().max(2000).nullable().optional().default(null),
  max_height_cm: z.number().positive().max(2000).nullable().optional().default(null),
  max_price: z.number().positive().max(500000).nullable().optional().default(null),
});

router.put('/constraints', (req, res) => {
  const parsed = constraintSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Contraintes invalides' });
    return;
  }
  const d = parsed.data;
  const current = getConstraintsMap();
  current[d.category] = {
    max_length_cm: d.max_length_cm,
    max_depth_cm: d.max_depth_cm,
    max_height_cm: d.max_height_cm,
    max_price: d.max_price,
  };
  setSetting('furnishing_constraints', JSON.stringify(current));
  res.json({ constraints: current });
});

const optionalPositiveNumber = z.number().positive().max(200000).nullable().optional();

const imageUrlSchema = z
  .string()
  .trim()
  .max(450000, 'Image trop lourde (réduis-la ou utilise un lien)')
  .refine(
    (v) => !v || /^https?:\/\//i.test(v) || /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,/i.test(v),
    'Image invalide (URL http(s) ou image importée attendue)'
  );

const itemSchema = z.object({
  title: z.string().trim().min(1, 'Nom du meuble requis').max(160),
  category: z.enum(FURNISHING_CATEGORIES).optional().default('canape'),
  room_id: z.string().trim().nullable().optional(),
  url: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .default('')
    .refine((v) => !v || /^https?:\/\//i.test(v), 'Le lien doit commencer par http:// ou https://'),
  image_url: imageUrlSchema.optional().default(''),
  store: z.string().trim().max(80).optional().default(''),
  price: optionalPositiveNumber,
  length_cm: optionalPositiveNumber,
  depth_cm: optionalPositiveNumber,
  height_cm: optionalPositiveNumber,
  is_corner: z.boolean().optional().default(false),
  corner_side: z.enum(CORNER_SIDES).optional().default(''),
  color_material: z.string().trim().max(120).optional().default(''),
  status: z.enum(FURNISHING_STATUSES).optional().default('idea'),
  is_favorite: z.boolean().optional().default(false),
  notes: z.string().trim().max(2000).optional().default(''),
});

router.post('/', (req, res) => {
  const parsed = itemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
    return;
  }

  const d = parsed.data;
  const nowIso = new Date().toISOString();
  const store = d.store || (d.url ? inferStoreFromUrl(d.url) : '');

  let validRoomId: string | null = d.room_id || null;
  if (validRoomId) {
    const roomExists = db.prepare('SELECT id FROM rooms WHERE id = ?').get(validRoomId);
    if (!roomExists) validRoomId = null;
  }

  const info = db
    .prepare(`
      INSERT INTO furnishing_items (
        title, category, room_id, url, image_url, store,
        price, length_cm, depth_cm, height_cm,
        is_corner, corner_side, color_material, status, is_favorite, notes,
        added_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      d.title,
      d.category,
      validRoomId,
      d.url,
      d.image_url,
      store,
      d.price ?? null,
      d.length_cm ?? null,
      d.depth_cm ?? null,
      d.height_cm ?? null,
      d.is_corner ? 1 : 0,
      d.is_corner ? d.corner_side : '',
      d.color_material,
      d.status,
      d.is_favorite ? 1 : 0,
      d.notes,
      req.user!.id,
      nowIso,
      nowIso
    );

  const created = db
    .prepare(`
      SELECT f.*, r.name AS room_name, u.name AS added_by_name
      FROM furnishing_items f
      LEFT JOIN rooms r ON r.id = f.room_id
      LEFT JOIN users u ON u.id = f.added_by
      WHERE f.id = ?
    `)
    .get(info.lastInsertRowid) as FurnishingRow;

  res.status(201).json({ item: hydrateItem(created) });
});

router.patch('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM furnishing_items WHERE id = ?').get(id) as
    | FurnishingRow
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Repérage introuvable' });
    return;
  }

  const parsed = itemSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
    return;
  }

  const d = parsed.data;
  const nowIso = new Date().toISOString();

  const nextIsCorner = d.is_corner !== undefined ? d.is_corner : Boolean(existing.is_corner);
  const nextCornerSide = nextIsCorner
    ? d.corner_side !== undefined
      ? d.corner_side
      : existing.corner_side
    : '';
  const nextUrl = d.url !== undefined ? d.url : existing.url;
  const nextStore =
    d.store !== undefined ? d.store || (nextUrl ? inferStoreFromUrl(nextUrl) : '') : existing.store;

  let nextRoomId = d.room_id !== undefined ? d.room_id : existing.room_id;
  if (nextRoomId) {
    const roomExists = db.prepare('SELECT id FROM rooms WHERE id = ?').get(nextRoomId);
    if (!roomExists) nextRoomId = null;
  }

  db.prepare(`
    UPDATE furnishing_items SET
      title = ?,
      category = ?,
      room_id = ?,
      url = ?,
      image_url = ?,
      store = ?,
      price = ?,
      length_cm = ?,
      depth_cm = ?,
      height_cm = ?,
      is_corner = ?,
      corner_side = ?,
      color_material = ?,
      status = ?,
      is_favorite = ?,
      notes = ?,
      updated_at = ?
    WHERE id = ?
  `).run(
    d.title ?? existing.title,
    d.category ?? existing.category,
    nextRoomId,
    nextUrl,
    d.image_url !== undefined ? d.image_url : existing.image_url,
    nextStore,
    d.price !== undefined ? d.price : existing.price,
    d.length_cm !== undefined ? d.length_cm : existing.length_cm,
    d.depth_cm !== undefined ? d.depth_cm : existing.depth_cm,
    d.height_cm !== undefined ? d.height_cm : existing.height_cm,
    nextIsCorner ? 1 : 0,
    nextCornerSide,
    d.color_material !== undefined ? d.color_material : existing.color_material,
    d.status ?? existing.status,
    d.is_favorite !== undefined ? (d.is_favorite ? 1 : 0) : existing.is_favorite,
    d.notes !== undefined ? d.notes : existing.notes,
    nowIso,
    id
  );

  const updated = db
    .prepare(`
      SELECT f.*, r.name AS room_name, u.name AS added_by_name
      FROM furnishing_items f
      LEFT JOIN rooms r ON r.id = f.room_id
      LEFT JOIN users u ON u.id = f.added_by
      WHERE f.id = ?
    `)
    .get(id) as FurnishingRow;

  res.json({ item: hydrateItem(updated) });
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM furnishing_items WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Repérage introuvable' });
    return;
  }
  res.json({ ok: true });
});

export default router;
