import { Router } from 'express';
import { z } from 'zod';
import { db, getSetting, setSetting } from '../db.js';
import { requireAuth } from '../auth.js';
import { getTodayDateStr, normalizeFr } from '../utils/dates.js';
import {
  connectAndFetchProfile,
  getCookidooClient,
  getCookidooStatusInfo,
  importCookidooCustomRecipeIntoDb,
  importCookidooRecipeIntoDb,
  resetCookidooClient,
} from '../services/cookidooService.js';
import { parseCookidooIngredient, parseFrenchIngredientLine } from '../services/ingredientParser.js';
import { mergeShoppingQuantities } from './recipes.js';

const router = Router();
router.use(requireAuth);

router.get('/status', (_req, res) => {
  res.json(getCookidooStatusInfo());
});

const configSchema = z.object({
  email: z.string().trim().email('Email Cookidoo invalide'),
  password: z.string().max(200).optional(),
  country: z.string().trim().min(2).max(5).optional().default('fr'),
  language: z.string().trim().min(2).max(10).optional().default('fr-FR'),
});

router.put('/config', (req, res) => {
  const parsed = configSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Configuration invalide' });
    return;
  }

  const prevEmail = getSetting('cookidoo_email', '');
  const prevCountry = getSetting('cookidoo_country', 'fr');
  const prevLang = getSetting('cookidoo_language', 'fr-FR');

  setSetting('cookidoo_email', parsed.data.email);
  if (parsed.data.password && parsed.data.password.length > 0) {
    setSetting('cookidoo_password', parsed.data.password);
  }
  setSetting('cookidoo_country', parsed.data.country);
  setSetting('cookidoo_language', parsed.data.language);

  if (
    prevEmail !== parsed.data.email ||
    prevCountry !== parsed.data.country ||
    prevLang !== parsed.data.language ||
    (parsed.data.password && parsed.data.password.length > 0)
  ) {
    setSetting('cookidoo_auth_tokens', '');
    setSetting('cookidoo_last_user', '');
    resetCookidooClient();
  }

  res.json(getCookidooStatusInfo());
});

router.post('/connect', async (_req, res) => {
  try {
    const profile = await connectAndFetchProfile();
    res.json({ ok: true, profile, status: getCookidooStatusInfo() });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Échec de connexion Cookidoo',
    });
  }
});

router.post('/disconnect', (_req, res) => {
  setSetting('cookidoo_password', '');
  setSetting('cookidoo_auth_tokens', '');
  setSetting('cookidoo_last_user', '');
  resetCookidooClient();
  res.json({ ok: true, status: getCookidooStatusInfo() });
});

router.get('/search', async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const page = Math.max(0, Number(req.query.page) || 0);
  try {
    const client = await getCookidooClient();
    const result = await client.searchRecipes({
      query: query || undefined,
      page,
      pageSize: 18,
    });

    const importedIds = new Set(
      (
        db
          .prepare('SELECT external_id FROM recipes WHERE external_id IS NOT NULL')
          .all() as Array<{ external_id: string }>
      ).map((r) => r.external_id)
    );

    res.json({
      total: result.total,
      recipes: result.recipes.map((r) => ({
        ...r,
        alreadyImported: importedIds.has(r.id),
      })),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Recherche Cookidoo impossible',
    });
  }
});

router.post('/import/:recipeId', async (req, res) => {
  const recipeId = String(req.params.recipeId || '').trim();
  if (!recipeId) {
    res.status(400).json({ error: 'Identifiant de recette manquant' });
    return;
  }

  try {
    const rawServings = Number(req.body?.servings);
    const menuServings =
      Number.isFinite(rawServings) && rawServings >= 1
        ? Math.min(24, Math.max(1, Math.round(rawServings)))
        : undefined;
    const { recipe, updated } = await importCookidooRecipeIntoDb(recipeId, req.user!.id, {
      addToMenu: Boolean(req.body?.addToMenu),
      menuServings,
    });
    res.status(updated ? 200 : 201).json({ recipe, updated });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Import Cookidoo impossible',
    });
  }
});

router.get('/calendar', async (req, res) => {
  const day =
    typeof req.query.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.day)
      ? req.query.day
      : getTodayDateStr();

  try {
    const client = await getCookidooClient();
    const days = await client.getRecipesInCalendarWeek(day);
    const importedIds = new Set(
      (
        db
          .prepare('SELECT external_id FROM recipes WHERE external_id IS NOT NULL')
          .all() as Array<{ external_id: string }>
      ).map((r) => r.external_id)
    );

    res.json({
      day,
      days: days.map((d) => ({
        ...d,
        recipes: d.recipes.map((r) => ({
          ...r,
          alreadyImported: importedIds.has(r.id),
        })),
      })),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Impossible de charger « Ma semaine » Cookidoo',
    });
  }
});

router.post('/calendar/plan', async (req, res) => {
  const externalId = typeof req.body?.externalId === 'string' ? req.body.externalId.trim() : '';
  const day =
    typeof req.body?.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.day)
      ? req.body.day
      : getTodayDateStr();

  if (!externalId) {
    res.status(400).json({ error: 'Identifiant Cookidoo manquant' });
    return;
  }

  try {
    const client = await getCookidooClient();
    if (externalId.startsWith('custom:')) {
      await client.addCustomRecipesToCalendar(day, [externalId.slice(7)]);
    } else {
      await client.addRecipesToCalendar(day, [externalId]);
    }
    res.json({ ok: true, day });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Impossible de planifier dans Cookidoo',
    });
  }
});

router.post('/calendar/import-week', async (req, res) => {
  const day =
    typeof req.body?.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.day)
      ? req.body.day
      : getTodayDateStr();

  try {
    const client = await getCookidooClient();
    const days = await client.getRecipesInCalendarWeek(day);
    const uniqueIds = new Set<string>();
    for (const d of days) {
      for (const r of d.recipes) uniqueIds.add(r.id);
    }

    if (uniqueIds.size === 0) {
      res.json({ importedCount: 0, message: 'Aucune recette planifiée cette semaine sur Cookidoo.' });
      return;
    }

    let importedCount = 0;
    for (const recipeId of uniqueIds) {
      await importCookidooRecipeIntoDb(recipeId, req.user!.id, { addToMenu: true });
      importedCount += 1;
    }

    res.json({
      importedCount,
      message: `${importedCount} recette${importedCount > 1 ? 's' : ''} de « Ma semaine » importée${
        importedCount > 1 ? 's' : ''
      } et ajoutée${importedCount > 1 ? 's' : ''} au menu !`,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Erreur import semaine Cookidoo',
    });
  }
});

router.get('/collections', async (_req, res) => {
  try {
    const client = await getCookidooClient();
    const [customCollections, managedCollections, customRecipes] = await Promise.all([
      client.getCustomCollections(0).catch(() => []),
      client.getManagedCollections(0).catch(() => []),
      client.listCustomRecipes().catch(() => []),
    ]);

    const importedIds = new Set(
      (
        db
          .prepare('SELECT external_id FROM recipes WHERE external_id IS NOT NULL')
          .all() as Array<{ external_id: string }>
      ).map((r) => r.external_id)
    );

    res.json({
      customCollections,
      managedCollections,
      customRecipes: customRecipes.map((r) => ({
        ...r,
        alreadyImported: importedIds.has(`custom:${r.id}`),
      })),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Impossible de charger les collections Cookidoo',
    });
  }
});

router.post('/import-custom/:customId', async (req, res) => {
  const customId = String(req.params.customId || '').trim();
  try {
    const client = await getCookidooClient();
    const custom = await client.getCustomRecipe(customId);
    const recipe = importCookidooCustomRecipeIntoDb(custom, req.user!.id);
    res.status(201).json({ recipe });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Import création Cookidoo impossible',
    });
  }
});

router.post('/sync-shopping', async (req, res) => {
  try {
    const client = await getCookidooClient();
    const [ingItems, additionalItems] = await Promise.all([
      client.getIngredientItems(),
      client.getAdditionalItems(),
    ]);

    const toBuyIngs = ingItems.filter((i) => !i.isOwned);
    const toBuyExtra = additionalItems.filter((i) => !i.isOwned);

    if (toBuyIngs.length === 0 && toBuyExtra.length === 0) {
      res.json({
        addedCount: 0,
        mergedCount: 0,
        message: 'La liste de courses Cookidoo est vide (ou tout est déjà coché).',
      });
      return;
    }

    let listRow: { id: number; name: string } | undefined;
    if (req.body?.list_id) {
      listRow = db
        .prepare('SELECT id, name FROM shopping_lists WHERE id = ?')
        .get(Number(req.body.list_id)) as { id: number; name: string } | undefined;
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

    const normalizedItems = [
      ...toBuyIngs.map((i) => {
        const parsed = parseCookidooIngredient(i.name, i.description);
        const qtyStr =
          parsed.amount !== null
            ? `${Number.isInteger(parsed.amount) ? parsed.amount : String(parsed.amount).replace('.', ',')} ${parsed.unit}`.trim()
            : parsed.unit;
        return {
          name: parsed.name,
          quantity: qtyStr,
          category: parsed.category,
          note: 'Cookidoo',
        };
      }),
      ...toBuyExtra.map((i) => {
        const parsed = parseFrenchIngredientLine(i.name);
        const qtyStr =
          parsed.amount !== null
            ? `${Number.isInteger(parsed.amount) ? parsed.amount : String(parsed.amount).replace('.', ',')} ${parsed.unit}`.trim()
            : parsed.unit;
        return {
          name: parsed.name,
          quantity: qtyStr,
          category: parsed.category,
          note: 'Cookidoo',
        };
      }),
    ];

    const tx = db.transaction(() => {
      for (const item of normalizedItems) {
        const key = normalizeFr(item.name);
        const existing = existingMap.get(key);
        if (existing) {
          const mergedQty = mergeShoppingQuantities(existing.quantity, item.quantity);
          updateItem.run(
            mergedQty,
            existing.note || item.note,
            existing.id
          );
          existing.quantity = mergedQty;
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
    });
    tx();

    res.json({
      addedCount,
      mergedCount,
      listName: listRow.name,
      message: `Liste Cookidoo synchronisée vers « ${listRow.name} » (${addedCount} ajouté${
        addedCount > 1 ? 's' : ''
      }, ${mergedCount} fusionné${mergedCount > 1 ? 's' : ''}).`,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Erreur synchro courses Cookidoo',
    });
  }
});

export default router;
