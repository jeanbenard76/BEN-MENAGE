import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { db, getSetting, setSetting } from '../db.js';
import { requireAuth } from '../auth.js';
import { normalizeFr } from '../utils/dates.js';
import {
  extractCookidooRecipeIdFromUrl,
  importRecipeFromUrl,
  parseRecipeFromText,
} from '../services/urlImporter.js';
import {
  getCookidooRecipePreview,
  getCookidooStatusInfo,
} from '../services/cookidooService.js';

const router = Router();
router.use(requireAuth);

export interface RecipeRow {
  id: number;
  title: string;
  description: string;
  category: string;
  emoji: string;
  base_servings: number;
  prep_minutes: number;
  cook_minutes: number;
  steps: string;
  is_favorite: number;
  in_menu: number;
  menu_servings: number;
  is_thermomix: number;
  source: string;
  source_url: string;
  external_id: string | null;
  image_url: string;
  share_token: string | null;
  utensils: string;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

interface IngredientRow {
  id: number;
  recipe_id: number;
  name: string;
  amount: number | null;
  unit: string;
  category: string;
  optional: number;
  sort_order: number;
}

export interface MenuEntryRow {
  id: number;
  recipe_id: number;
  servings: number;
  day_label: string;
  created_at: string;
}

function getAllMenuEntries(): MenuEntryRow[] {
  return db.prepare('SELECT * FROM menu_entries ORDER BY id ASC').all() as MenuEntryRow[];
}

function syncRecipeInMenuFlags(): void {
  db.exec(`
    UPDATE recipes
    SET in_menu = CASE
      WHEN EXISTS (SELECT 1 FROM menu_entries me WHERE me.recipe_id = recipes.id) THEN 1
      ELSE 0
    END,
    menu_servings = COALESCE(
      (SELECT me.servings FROM menu_entries me WHERE me.recipe_id = recipes.id ORDER BY me.id ASC LIMIT 1),
      menu_servings
    );
  `);
}

function hydrateRecipes(rows: RecipeRow[]) {
  if (rows.length === 0) return [];
  const allIngredients = db
    .prepare('SELECT * FROM recipe_ingredients ORDER BY sort_order ASC, id ASC')
    .all() as IngredientRow[];

  const byRecipe = new Map<number, IngredientRow[]>();
  for (const ing of allIngredients) {
    const arr = byRecipe.get(ing.recipe_id) || [];
    arr.push(ing);
    byRecipe.set(ing.recipe_id, arr);
  }

  return rows.map((r) => ({
    ...r,
    is_favorite: Boolean(r.is_favorite),
    in_menu: Boolean(r.in_menu),
    is_thermomix: Boolean(r.is_thermomix),
    ingredients: (byRecipe.get(r.id) || []).map((i) => ({
      ...i,
      optional: Boolean(i.optional),
    })),
  }));
}

export function hydrateSingleRecipe(id: number) {
  const row = db.prepare('SELECT * FROM recipes WHERE id = ?').get(id) as RecipeRow | undefined;
  if (!row) return null;
  const ingredients = db
    .prepare('SELECT * FROM recipe_ingredients WHERE recipe_id = ? ORDER BY sort_order ASC, id ASC')
    .all(id) as IngredientRow[];
  return {
    ...row,
    is_favorite: Boolean(row.is_favorite),
    in_menu: Boolean(row.in_menu),
    is_thermomix: Boolean(row.is_thermomix),
    ingredients: ingredients.map((i) => ({ ...i, optional: Boolean(i.optional) })),
  };
}

router.get('/', (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM recipes ORDER BY in_menu DESC, is_favorite DESC, title ASC')
    .all() as RecipeRow[];
  const defaultServings = Math.max(1, parseInt(getSetting('default_servings', '2'), 10) || 2);
  res.json({
    recipes: hydrateRecipes(rows),
    menuEntries: getAllMenuEntries(),
    defaultServings,
  });
});

const createMenuEntrySchema = z.object({
  recipe_id: z.number().int().positive(),
  servings: z.number().int().min(1).max(24).optional(),
  day_label: z.string().trim().max(40).optional().default(''),
});

router.post('/menu', (req, res) => {
  const parsed = createMenuEntrySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
    return;
  }

  const d = parsed.data;
  const recipeExists = db
    .prepare('SELECT id, base_servings FROM recipes WHERE id = ?')
    .get(d.recipe_id) as { id: number; base_servings: number } | undefined;
  if (!recipeExists) {
    res.status(404).json({ error: 'Recette introuvable' });
    return;
  }

  const defaultServings = Math.max(1, parseInt(getSetting('default_servings', '2'), 10) || 2);
  const servings = d.servings ?? defaultServings;
  const nowIso = new Date().toISOString();

  let newId = 0;
  const tx = db.transaction(() => {
    const info = db
      .prepare('INSERT INTO menu_entries (recipe_id, servings, day_label, created_at) VALUES (?, ?, ?, ?)')
      .run(d.recipe_id, servings, d.day_label, nowIso);
    newId = Number(info.lastInsertRowid);
    syncRecipeInMenuFlags();
  });
  tx();

  const entry = db.prepare('SELECT * FROM menu_entries WHERE id = ?').get(newId) as MenuEntryRow;
  res.status(201).json({ entry, menuEntries: getAllMenuEntries() });
});

const updateMenuEntrySchema = z.object({
  servings: z.number().int().min(1).max(24).optional(),
  day_label: z.string().trim().max(40).optional(),
});

router.patch('/menu/:entryId', (req, res) => {
  const entryId = Number(req.params.entryId);
  const existing = db.prepare('SELECT * FROM menu_entries WHERE id = ?').get(entryId) as
    | MenuEntryRow
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Occurrence du menu introuvable' });
    return;
  }

  const parsed = updateMenuEntrySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
    return;
  }

  const d = parsed.data;
  const tx = db.transaction(() => {
    db.prepare('UPDATE menu_entries SET servings = ?, day_label = ? WHERE id = ?').run(
      d.servings ?? existing.servings,
      d.day_label !== undefined ? d.day_label : existing.day_label,
      entryId
    );
    syncRecipeInMenuFlags();
  });
  tx();

  const entry = db.prepare('SELECT * FROM menu_entries WHERE id = ?').get(entryId) as MenuEntryRow;
  res.json({ entry, menuEntries: getAllMenuEntries() });
});

router.delete('/menu/:entryId', (req, res) => {
  const entryId = Number(req.params.entryId);
  const tx = db.transaction(() => {
    const result = db.prepare('DELETE FROM menu_entries WHERE id = ?').run(entryId);
    syncRecipeInMenuFlags();
    return result.changes;
  });
  const changes = tx();
  if (changes === 0) {
    res.status(404).json({ error: 'Occurrence du menu introuvable' });
    return;
  }
  res.json({ ok: true, menuEntries: getAllMenuEntries() });
});

router.put('/default-servings', (req, res) => {
  const servings = Math.min(20, Math.max(1, Math.round(Number(req.body?.servings) || 2)));
  setSetting('default_servings', String(servings));
  res.json({ defaultServings: servings });
});

// Universal URL Recipe Importer (Cookidoo API if connected, else Schema.org JSON-LD)
router.post('/import-url', async (req, res) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  if (!rawUrl) {
    res.status(400).json({ error: 'Colle l’URL d’une page de recette.' });
    return;
  }

  try {
    // If it's a Cookidoo URL and Cookidoo account is configured, fetch complete recipe via Cookidoo API!
    const cookidooId = extractCookidooRecipeIdFromUrl(rawUrl);
    if (cookidooId && getCookidooStatusInfo().configured) {
      try {
        const preview = await getCookidooRecipePreview(cookidooId);
        res.json({ preview });
        return;
      } catch {
        // Fall back to public HTML Schema.org fetch below
      }
    }

    const preview = await importRecipeFromUrl(rawUrl);
    res.json({ preview });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Impossible d’importer cette URL.',
    });
  }
});

// Smart offline copy-paste recipe text parser
router.post('/parse-text', (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  const title = typeof req.body?.title === 'string' ? req.body.title : undefined;
  const servings = req.body?.servings ? Number(req.body.servings) : undefined;
  if (!text.trim()) {
    res.status(400).json({ error: 'Colle le texte d’une recette à analyser.' });
    return;
  }
  try {
    const preview = parseRecipeFromText(text, title, servings);
    res.json({ preview });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Impossible d’analyser ce texte.',
    });
  }
});

const ingredientSchema = z.object({
  name: z.string().trim().min(1, 'Nom d’ingrédient requis').max(120),
  amount: z.number().positive().nullable().optional(),
  unit: z.string().trim().max(30).optional().default(''),
  category: z.string().trim().max(60).optional().default('Épicerie salée'),
  optional: z.boolean().optional().default(false),
});

const recipeBodySchema = z.object({
  title: z.string().trim().min(1, 'Titre requis').max(140),
  description: z.string().trim().max(400).optional().default(''),
  category: z.string().trim().max(40).optional().default('Plat'),
  emoji: z.string().trim().max(10).optional().default('🍽️'),
  base_servings: z.number().int().min(1).max(24).optional().default(2),
  prep_minutes: z.number().int().min(0).max(600).optional().default(15),
  cook_minutes: z.number().int().min(0).max(600).optional().default(20),
  steps: z.string().max(10000).optional().default(''),
  is_favorite: z.boolean().optional(),
  in_menu: z.boolean().optional(),
  menu_servings: z.number().int().min(1).max(24).optional(),
  is_thermomix: z.boolean().optional().default(false),
  source: z.enum(['manual', 'url', 'cookidoo']).optional().default('manual'),
  source_url: z
    .string()
    .trim()
    .max(500)
    .optional()
    .default('')
    .refine((v) => !v || /^https?:\/\//i.test(v), 'URL source invalide (http/https requis)'),
  external_id: z.string().trim().max(100).nullable().optional(),
  image_url: z
    .string()
    .trim()
    .max(500)
    .optional()
    .default('')
    .refine((v) => !v || /^https?:\/\//i.test(v), 'URL image invalide (http/https requis)'),
  utensils: z.string().trim().max(300).optional().default(''),
  ingredients: z.array(ingredientSchema).optional(),
});

router.post('/', (req, res) => {
  const parsed = recipeBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
    return;
  }

  const d = parsed.data;
  const nowIso = new Date().toISOString();

  const insertRecipe = db.prepare(`
    INSERT INTO recipes (
      title, description, category, emoji, base_servings,
      prep_minutes, cook_minutes, steps, is_favorite, in_menu, menu_servings,
      is_thermomix, source, source_url, external_id, image_url, utensils,
      created_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertIng = db.prepare(`
    INSERT INTO recipe_ingredients (recipe_id, name, amount, unit, category, optional, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  let newId = 0;
  const tx = db.transaction(() => {
    const info = insertRecipe.run(
      d.title,
      d.description,
      d.category,
      d.emoji || '🍽️',
      d.base_servings,
      d.prep_minutes,
      d.cook_minutes,
      d.steps,
      d.is_favorite ? 1 : 0,
      d.in_menu ? 1 : 0,
      d.menu_servings ?? d.base_servings,
      d.is_thermomix ? 1 : 0,
      d.source,
      d.source_url,
      d.external_id ?? null,
      d.image_url,
      d.utensils,
      req.user!.id,
      nowIso,
      nowIso
    );
    newId = Number(info.lastInsertRowid);
    (d.ingredients || []).forEach((ing, idx) => {
      insertIng.run(
        newId,
        ing.name,
        ing.amount ?? null,
        ing.unit || '',
        ing.category || 'Épicerie salée',
        ing.optional ? 1 : 0,
        idx
      );
    });
    if (d.in_menu) {
      db.prepare(
        'INSERT INTO menu_entries (recipe_id, servings, day_label, created_at) VALUES (?, ?, ?, ?)'
      ).run(newId, d.menu_servings ?? d.base_servings, '', nowIso);
    }
  });
  tx();

  res.status(201).json({ recipe: hydrateSingleRecipe(newId) });
});

router.patch('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM recipes WHERE id = ?').get(id) as
    | RecipeRow
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Recette introuvable' });
    return;
  }

  const parsed = recipeBodySchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
    return;
  }

  const d = parsed.data;
  const nowIso = new Date().toISOString();

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE recipes SET
        title = ?,
        description = ?,
        category = ?,
        emoji = ?,
        base_servings = ?,
        prep_minutes = ?,
        cook_minutes = ?,
        steps = ?,
        is_favorite = ?,
        in_menu = ?,
        menu_servings = ?,
        is_thermomix = ?,
        source = ?,
        source_url = ?,
        image_url = ?,
        utensils = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      d.title ?? existing.title,
      d.description !== undefined ? d.description : existing.description,
      d.category ?? existing.category,
      d.emoji ?? existing.emoji,
      d.base_servings ?? existing.base_servings,
      d.prep_minutes ?? existing.prep_minutes,
      d.cook_minutes ?? existing.cook_minutes,
      d.steps !== undefined ? d.steps : existing.steps,
      d.is_favorite !== undefined ? (d.is_favorite ? 1 : 0) : existing.is_favorite,
      d.in_menu !== undefined ? (d.in_menu ? 1 : 0) : existing.in_menu,
      d.menu_servings ?? existing.menu_servings,
      d.is_thermomix !== undefined ? (d.is_thermomix ? 1 : 0) : existing.is_thermomix,
      d.source ?? existing.source,
      d.source_url !== undefined ? d.source_url : existing.source_url,
      d.image_url !== undefined ? d.image_url : existing.image_url,
      d.utensils !== undefined ? d.utensils : existing.utensils,
      nowIso,
      id
    );

    if (d.ingredients !== undefined) {
      db.prepare('DELETE FROM recipe_ingredients WHERE recipe_id = ?').run(id);
      const insertIng = db.prepare(`
        INSERT INTO recipe_ingredients (recipe_id, name, amount, unit, category, optional, sort_order)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      d.ingredients.forEach((ing, idx) => {
        insertIng.run(
          id,
          ing.name,
          ing.amount ?? null,
          ing.unit || '',
          ing.category || 'Épicerie salée',
          ing.optional ? 1 : 0,
          idx
        );
      });
    }
    if (d.in_menu === false) {
      db.prepare('DELETE FROM menu_entries WHERE recipe_id = ?').run(id);
    } else if (d.in_menu === true) {
      const count = (
        db.prepare('SELECT COUNT(*) as c FROM menu_entries WHERE recipe_id = ?').get(id) as {
          c: number;
        }
      ).c;
      if (count === 0) {
        db.prepare(
          'INSERT INTO menu_entries (recipe_id, servings, day_label, created_at) VALUES (?, ?, ?, ?)'
        ).run(id, d.menu_servings ?? existing.menu_servings, '', nowIso);
      }
    } else if (d.menu_servings !== undefined) {
      const entries = db
        .prepare('SELECT id FROM menu_entries WHERE recipe_id = ? ORDER BY id ASC')
        .all(id) as Array<{ id: number }>;
      if (entries.length === 1) {
        db.prepare('UPDATE menu_entries SET servings = ? WHERE id = ?').run(
          d.menu_servings,
          entries[0].id
        );
      }
    }
    syncRecipeInMenuFlags();
  });
  tx();

  res.json({ recipe: hydrateSingleRecipe(id) });
});

// Generate or return a public Schema.org JSON-LD share link for Cookidoo "Mes créations" import
router.post('/:id/share', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, share_token FROM recipes WHERE id = ?').get(id) as
    | { id: number; share_token: string | null }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Recette introuvable' });
    return;
  }

  let token = existing.share_token;
  if (!token) {
    token = crypto.randomBytes(12).toString('hex');
    db.prepare('UPDATE recipes SET share_token = ?, updated_at = ? WHERE id = ?').run(
      token,
      new Date().toISOString(),
      id
    );
  }

  const baseUrl = (getSetting('app_url', '') || `${req.protocol}://${req.get('host')}`).replace(
    /\/+$/,
    ''
  );
  res.json({
    share_token: token,
    share_url: `${baseUrl}/r/${token}`,
  });
});

router.delete('/:id/share', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE recipes SET share_token = NULL, updated_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    id
  );
  res.json({ ok: true });
});

router.post('/clear-menu', (_req, res) => {
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM menu_entries').run();
    db.prepare('UPDATE recipes SET in_menu = 0').run();
  });
  tx();
  res.json({ ok: true });
});

function parseQtyUnit(qtyStr: string): { amount: number; unit: string } | null {
  const cleaned = qtyStr.trim().replace(',', '.').replace(/^½/, '0.5');
  const m = cleaned.match(/^(\d+(?:\.\d+)?)\s*(.*)$/);
  if (!m) return null;
  const amount = parseFloat(m[1]);
  if (!Number.isFinite(amount)) return null;
  return { amount, unit: m[2].trim().toLowerCase() };
}

function formatNumberFr(val: number): string {
  if (Math.abs(val - 0.5) < 0.01) return '½';
  const rounded = Math.round(val * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
}

export function mergeShoppingQuantities(existingQty: string, incomingQty: string): string {
  const a = existingQty.trim();
  const b = incomingQty.trim();
  if (!a) return b;
  if (!b) return a;
  const pa = parseQtyUnit(a);
  const pb = parseQtyUnit(b);
  if (pa && pb && pa.unit === pb.unit) {
    const sum = pa.amount + pb.amount;
    return pa.unit ? `${formatNumberFr(sum)} ${pa.unit}` : formatNumberFr(sum);
  }
  return `${a} + ${b}`;
}

export function mergeShoppingNotes(existingNote: string, incomingNote: string): string {
  const ex = existingNote.trim();
  const inc = incomingNote.trim();
  if (!inc) return ex;
  if (!ex) return inc;
  if (ex === inc) return ex;

  const recipeTags: string[] = [];
  const plainNotes: string[] = [];
  const seenRecipe = new Set<string>();
  const seenPlain = new Set<string>();

  const ingest = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    // Support combined format: "🍽️ Recipe A (2p) · Recipe B (4p) | manual note"
    if (trimmed.startsWith('🍽️')) {
      const [recipePart, ...restParts] = trimmed.replace(/^🍽️\s*/, '').split(/\s*\|\s*/);
      for (const part of (recipePart || '').split(/\s*·\s*/)) {
        const clean = part.trim();
        if (!clean) continue;
        const key = normalizeFr(clean);
        if (!seenRecipe.has(key)) {
          seenRecipe.add(key);
          recipeTags.push(clean);
        }
      }
      for (const plain of restParts) {
        const clean = plain.trim();
        if (!clean) continue;
        const key = normalizeFr(clean);
        if (!seenPlain.has(key)) {
          seenPlain.add(key);
          plainNotes.push(clean);
        }
      }
      return;
    }
    if (/^pour\s*:/i.test(trimmed)) {
      const clean = trimmed.replace(/^pour\s*:\s*/i, '').trim();
      if (clean) {
        const key = normalizeFr(clean);
        if (!seenRecipe.has(key)) {
          seenRecipe.add(key);
          recipeTags.push(clean);
        }
      }
      return;
    }
    const key = normalizeFr(trimmed);
    if (!seenPlain.has(key)) {
      seenPlain.add(key);
      plainNotes.push(trimmed);
    }
  };

  ingest(ex);
  ingest(inc);

  const chunks: string[] = [];
  if (recipeTags.length > 0) {
    chunks.push(`🍽️ ${recipeTags.join(' · ')}`);
  }
  if (plainNotes.length > 0) {
    chunks.push(plainNotes.join(' · '));
  }
  const merged = chunks.join(' | ');
  return merged.length > 600 ? `${merged.slice(0, 597)}…` : merged;
}

const addToShoppingSchema = z.object({
  list_id: z.number().int().positive().optional(),
  clearMenu: z.boolean().optional().default(false),
  items: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        quantity: z.string().trim().max(80).optional().default(''),
        category: z.string().trim().max(60).optional().default('Épicerie salée'),
        note: z.string().trim().max(600).optional().default(''),
      })
    )
    .min(1, 'Sélectionne au moins un ingrédient'),
});

router.post('/add-to-shopping', (req, res) => {
  const parsed = addToShoppingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
    return;
  }

  const { items, clearMenu } = parsed.data;
  let listRow: { id: number; name: string } | undefined;

  if (parsed.data.list_id) {
    listRow = db
      .prepare('SELECT id, name FROM shopping_lists WHERE id = ?')
      .get(parsed.data.list_id) as { id: number; name: string } | undefined;
  }
  if (!listRow) {
    listRow = db
      .prepare('SELECT id, name FROM shopping_lists ORDER BY sort_order ASC, id ASC LIMIT 1')
      .get() as { id: number; name: string } | undefined;
  }
  if (!listRow) {
    res.status(400).json({ error: 'Aucune liste de courses trouvée.' });
    return;
  }

  const nowIso = new Date().toISOString();
  let addedCount = 0;
  let mergedCount = 0;

  const existingRows = db
    .prepare('SELECT id, name, quantity, note FROM shopping_items WHERE list_id = ? AND checked = 0')
    .all(listRow.id) as Array<{ id: number; name: string; quantity: string; note: string }>;
  const existingMap = new Map<string, { id: number; quantity: string; note: string }>();
  for (const row of existingRows) {
    existingMap.set(normalizeFr(row.name), { id: row.id, quantity: row.quantity, note: row.note });
  }
  const updateItem = db.prepare(
    'UPDATE shopping_items SET quantity = ?, note = ? WHERE id = ?'
  );
  const insertItem = db.prepare(`
    INSERT INTO shopping_items (list_id, name, quantity, category, note, checked, added_by, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?, ?)
  `);

  const tx = db.transaction(() => {
    for (const item of items) {
      const key = normalizeFr(item.name);
      const existing = existingMap.get(key);
      if (existing) {
        const mergedQty = mergeShoppingQuantities(existing.quantity, item.quantity);
        const mergedNote = mergeShoppingNotes(existing.note, item.note);
        updateItem.run(mergedQty, mergedNote, existing.id);
        existing.quantity = mergedQty;
        existing.note = mergedNote;
        mergedCount += 1;
      } else {
        const info = insertItem.run(
          listRow!.id,
          item.name,
          item.quantity,
          item.category,
          item.note,
          req.user!.id,
          nowIso
        );
        existingMap.set(key, {
          id: Number(info.lastInsertRowid),
          quantity: item.quantity,
          note: item.note,
        });
        addedCount += 1;
      }
    }

    if (clearMenu) {
      db.prepare('DELETE FROM menu_entries').run();
      db.prepare('UPDATE recipes SET in_menu = 0').run();
    }
  });
  tx();

  res.status(201).json({
    ok: true,
    addedCount,
    mergedCount,
    listName: listRow.name,
  });
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM recipes WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Recette introuvable' });
    return;
  }
  res.json({ ok: true });
});

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Public Schema.org JSON-LD recipe page for official Cookidoo "Mes créations -> Importer une recette"
 */
export function renderPublicRecipePage(req: Request, res: Response): void {
  const token = String(req.params.token || '').trim();
  if (!/^[a-f0-9]{16,64}$/i.test(token)) {
    res.status(404).send('Recette introuvable');
    return;
  }

  const row = db.prepare('SELECT * FROM recipes WHERE share_token = ?').get(token) as
    | RecipeRow
    | undefined;
  if (!row) {
    res.status(404).send('Recette introuvable ou partage désactivé.');
    return;
  }

  const ingredients = db
    .prepare('SELECT * FROM recipe_ingredients WHERE recipe_id = ? ORDER BY sort_order ASC, id ASC')
    .all(row.id) as IngredientRow[];

  const ingredientStrings = ingredients.map((i) => {
    const qty =
      i.amount !== null
        ? `${Number.isInteger(i.amount) ? i.amount : String(i.amount).replace('.', ',')} ${i.unit}`.trim()
        : i.unit.trim();
    return qty ? `${qty} ${i.name}` : i.name;
  });

  const stepsList = row.steps
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  const jsonLd = {
    '@context': 'https://schema.org/',
    '@type': 'Recipe',
    name: row.title,
    description: row.description || `Recette ${row.title}`,
    ...(row.image_url ? { image: [row.image_url] } : {}),
    recipeYield: `${row.base_servings} portions`,
    prepTime: `PT${Math.max(0, row.prep_minutes)}M`,
    cookTime: `PT${Math.max(0, row.cook_minutes)}M`,
    totalTime: `PT${Math.max(0, row.prep_minutes + row.cook_minutes)}M`,
    recipeCategory: row.category,
    keywords: row.is_thermomix ? 'Thermomix, Cookidoo' : 'Maison',
    recipeIngredient: ingredientStrings,
    recipeInstructions: stepsList.map((text, idx) => ({
      '@type': 'HowToStep',
      position: idx + 1,
      text,
    })),
  };

  const safeJsonLd = JSON.stringify(jsonLd, null, 2).replace(/<\//g, '<\\/');

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(row.title)} — Ben'Ménage</title>
  <script type="application/ld+json">${safeJsonLd}</script>
  <style>
    body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#FAF8F5;color:#1F2421;margin:0;padding:24px;}
    .card{max-width:680px;margin:0 auto;background:#fff;border:1px solid #EAE4DC;border-radius:18px;padding:28px;}
    .badge{display:inline-block;padding:4px 10px;border-radius:999px;background:#EEF5F1;color:#2E5F48;font-size:12px;font-weight:700;}
    h1{margin:10px 0 6px;font-size:26px;}
    .meta{color:#5D6660;font-size:13px;margin-bottom:20px;}
    ul,ol{padding-left:20px;line-height:1.6;}
    li{margin-bottom:6px;}
    .hint{margin-top:24px;padding:12px 14px;border-radius:12px;background:#FAF8F5;border:1px solid #EAE4DC;font-size:12px;color:#5D6660;}
  </style>
</head>
<body>
  <article class="card">
    <span class="badge">${row.is_thermomix ? 'Thermomix · ' : ''}${escapeHtml(row.category)}</span>
    <h1>${escapeHtml(row.emoji)} ${escapeHtml(row.title)}</h1>
    <div class="meta">${row.base_servings} personnes · Préparation ${row.prep_minutes} min · Cuisson ${row.cook_minutes} min</div>
    ${row.description ? `<p>${escapeHtml(row.description)}</p>` : ''}
    <h2>Ingrédients</h2>
    <ul>${ingredientStrings.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul>
    <h2>Préparation</h2>
    <ol>${stepsList.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol>
    <div class="hint">Cette page contient un balisage structuré <strong>Schema.org / JSON-LD</strong> : tu peux coller son URL directement dans <strong>Cookidoo &rarr; Mes créations &rarr; Importer une recette</strong>.</div>
  </article>
</body>
</html>`);
}

export default router;
