import {
  Cookidoo,
  CookidooAuthException,
  getLocalizationOptions,
  type CookidooAuthData,
  type CookidooCustomRecipe,
  type CookidooLocalizationConfig,
} from 'cookidoo-api-js';
import { db, getAllSettings, getSetting, setSetting } from '../db.js';
import {
  guessCategoryFr,
  parseCookidooIngredient,
  parseFrenchIngredientLine,
} from './ingredientParser.js';
import { hydrateSingleRecipe } from '../routes/recipes.js';
import { extractStepsFromHtml, type ImportedRecipePreview } from './urlImporter.js';

export interface CookidooCachedProfile {
  username: string;
  devices: string[];
  connectedAt: string;
  domain: string;
}

let cachedClient: Cookidoo | null = null;
let cachedKey = '';
let loginInFlight: Promise<unknown> | null = null;

function resolveLocalization(country: string, language: string): CookidooLocalizationConfig {
  const exact = getLocalizationOptions({ country, language });
  if (exact.length > 0) return exact[0];
  const byCountry = getLocalizationOptions({ country });
  if (byCountry.length > 0) return byCountry[0];
  const fr = getLocalizationOptions({ country: 'fr' });
  if (fr.length > 0) return fr[0];
  return {
    countryCode: 'fr',
    language: 'fr-FR',
    url: 'https://cookidoo.fr/foundation/fr-FR',
  };
}

export function resetCookidooClient(): void {
  cachedClient = null;
  cachedKey = '';
  loginInFlight = null;
}

export function getCookidooStatusInfo() {
  const settings = getAllSettings();
  const email = (settings.cookidoo_email || '').trim();
  const hasPassword = Boolean(settings.cookidoo_password);
  const hasTokens = Boolean(settings.cookidoo_auth_tokens);
  const country = settings.cookidoo_country || 'fr';
  const language = settings.cookidoo_language || 'fr-FR';
  const loc = resolveLocalization(country, language);

  let profile: CookidooCachedProfile | null = null;
  if (settings.cookidoo_last_user) {
    try {
      profile = JSON.parse(settings.cookidoo_last_user) as CookidooCachedProfile;
    } catch {
      profile = null;
    }
  }

  return {
    configured: Boolean(email && (hasPassword || hasTokens)),
    connected: Boolean(hasTokens && profile),
    email,
    hasPassword,
    country,
    language,
    domain: loc.url,
    profile,
  };
}

export async function getCookidooClient(forceLogin = false): Promise<Cookidoo> {
  const settings = getAllSettings();
  const email = (settings.cookidoo_email || '').trim();
  const password = settings.cookidoo_password || '';
  const country = settings.cookidoo_country || 'fr';
  const language = settings.cookidoo_language || 'fr-FR';

  if (!email || (!password && !settings.cookidoo_auth_tokens)) {
    throw new Error(
      'Compte Cookidoo non configuré. Renseigne ton email et mot de passe Cookidoo dans Rappels & Réglages.'
    );
  }

  const key = `${email}|${country}|${language}`;
  if (!cachedClient || cachedKey !== key || forceLogin) {
    const localization = resolveLocalization(country, language);
    const client = new Cookidoo(
      { email, password, localization },
      {
        onAuthDataUpdate: (authData: CookidooAuthData) => {
          setSetting('cookidoo_auth_tokens', JSON.stringify(authData));
        },
      }
    );

    if (!forceLogin && settings.cookidoo_auth_tokens) {
      try {
        const parsedTokens = JSON.parse(settings.cookidoo_auth_tokens) as CookidooAuthData;
        if (parsedTokens.accessToken && parsedTokens.refreshToken) {
          client.applyAuthData(parsedTokens);
        }
      } catch {
        // Ignore corrupted token JSON; login will renew it
      }
    }

    cachedClient = client;
    cachedKey = key;
  }

  if (forceLogin || !cachedClient.authData) {
    if (!loginInFlight || forceLogin) {
      const targetClient = cachedClient;
      loginInFlight = targetClient
        .login()
        .catch((err) => {
          if (cachedClient === targetClient) resetCookidooClient();
          if (err instanceof CookidooAuthException) {
            throw new Error(
              'Identifiants Cookidoo refusés. Vérifie ton email et mot de passe Cookidoo.'
            );
          }
          throw new Error(
            `Connexion Cookidoo impossible : ${err instanceof Error ? err.message : String(err)}`
          );
        })
        .finally(() => {
          loginInFlight = null;
        });
    }
    await loginInFlight;
  }

  return cachedClient;
}

export async function connectAndFetchProfile(): Promise<CookidooCachedProfile> {
  const client = await getCookidooClient(true);
  const [userInfo, devices] = await Promise.all([
    client.getUserInfo(),
    client.getDevices().catch(() => []),
  ]);

  const profile: CookidooCachedProfile = {
    username: userInfo.username || getSetting('cookidoo_email', 'Cookidoo'),
    devices: devices.map((d) => String(d.type)),
    connectedAt: new Date().toISOString(),
    domain: client.apiEndpoint.origin,
  };
  setSetting('cookidoo_last_user', JSON.stringify(profile));
  return profile;
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/p>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function mapCookidooCategory(categories: Array<{ name: string }>, title: string): {
  category: string;
  emoji: string;
} {
  const hay = `${categories.map((c) => c.name).join(' ')} ${title}`.toLowerCase();
  if (/soupe|velouté|potage/.test(hay)) return { category: 'Soupe', emoji: '🥣' };
  if (/dessert|pâtisserie|gâteau|glace|crêpe|brioche|pain|viennoiserie/.test(hay))
    return { category: 'Dessert', emoji: '🍰' };
  if (/salade|bowl/.test(hay)) return { category: 'Salade & Bowl', emoji: '🥗' };
  if (/pâte|risotto|riz|nouille/.test(hay)) return { category: 'Pâtes & Riz', emoji: '🍝' };
  if (/gratin|quiche|tarte salée|four/.test(hay)) return { category: 'Four & Gratin', emoji: '🫕' };
  if (/végétarien|vegan/.test(hay)) return { category: 'Végétarien', emoji: '🥬' };
  if (/rapide|express/.test(hay)) return { category: 'Rapide', emoji: '⚡' };
  return { category: 'Plat', emoji: '🍲' };
}

function extractStepsFromCookidooDetails(
  stepGroups?: Array<{ title?: string; recipeSteps?: Array<{ title?: string; formattedText?: string }> }>
): string[] {
  const stepLines: string[] = [];
  for (const group of stepGroups || []) {
    if (group.title) stepLines.push(`— ${group.title} —`);
    for (const st of group.recipeSteps || []) {
      const clean = stripHtmlTags(st.formattedText || st.title || '');
      if (clean) stepLines.push(clean);
    }
  }
  return stepLines;
}

/**
 * Fallback when Cookidoo's standard JSON endpoint omits recipeStepGroups:
 * fetches the recipe page / full JSON authenticated with the client's access token.
 */
async function fetchCookidooStepsFallback(client: Cookidoo, recipeUrl: string): Promise<string[]> {
  if (!recipeUrl) return [];
  const token = client.authData?.accessToken;
  const authHeaders: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
    'Accept-Language': 'fr-FR,fr;q=0.9',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  // 1. Try Vorwerk full JSON media type (some locales return preparationSteps / recipeStepGroups here)
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(recipeUrl, {
      signal: controller.signal,
      headers: {
        ...authHeaders,
        Accept: 'application/vnd.vorwerk.recipe.full+json, application/json',
      },
    });
    clearTimeout(t);
    if (res.ok && (res.headers.get('content-type') || '').includes('json')) {
      const raw = (await res.json()) as Record<string, unknown>;
      const fromGroups = extractStepsFromCookidooDetails(
        (raw.recipeStepGroups || raw.stepGroups) as Array<{
          title?: string;
          recipeSteps?: Array<{ title?: string; formattedText?: string }>;
        }>
      );
      if (fromGroups.length > 0) return fromGroups;

      const rawPrep = raw.preparationSteps || raw.instructions || raw.steps;
      if (Array.isArray(rawPrep)) {
        const lines = rawPrep
          .map((item) => {
            if (typeof item === 'string') return stripHtmlTags(item);
            if (item && typeof item === 'object') {
              const obj = item as Record<string, unknown>;
              return stripHtmlTags(
                String(obj.formattedText || obj.text || obj.description || obj.title || '')
              );
            }
            return '';
          })
          .filter(Boolean);
        if (lines.length > 0) return lines;
      }
    }
  } catch {
    // fall through to HTML extraction
  }

  // 2. Fetch authenticated Cookidoo HTML page and extract #preparation-steps
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(recipeUrl, {
      signal: controller.signal,
      headers: {
        ...authHeaders,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    clearTimeout(t);
    if (res.ok) {
      const html = await res.text();
      const htmlSteps = extractStepsFromHtml(html);
      if (htmlSteps.length > 0) return htmlSteps;
    }
  } catch {
    // ignore fallback failure
  }

  return [];
}

export async function getCookidooRecipePreview(recipeId: string): Promise<ImportedRecipePreview> {
  const client = await getCookidooClient();
  const details = await client.getRecipeDetails(recipeId);

  const prepMinutes = Math.max(0, Math.round((details.activeTime || 0) / 60));
  const totalMinutes = Math.max(0, Math.round((details.totalTime || 0) / 60));
  const cookMinutes = Math.max(0, totalMinutes - prepMinutes);
  const baseServings = Math.max(1, Math.min(24, details.servingSize || 4));
  const mapped = mapCookidooCategory(details.categories || [], details.name);

  let stepLines = extractStepsFromCookidooDetails(details.stepGroups);
  if (stepLines.length === 0 && details.url) {
    stepLines = await fetchCookidooStepsFallback(client, details.url);
  }

  const description =
    details.notes && details.notes.length > 0
      ? stripHtmlTags(details.notes[0]).slice(0, 380)
      : `Recette Cookidoo (${details.difficulty || 'Thermomix'})`;

  return {
    title: details.name,
    description,
    category: mapped.category,
    emoji: mapped.emoji,
    base_servings: baseServings,
    prep_minutes: prepMinutes,
    cook_minutes: cookMinutes,
    steps: stepLines.join('\n'),
    ingredients: (details.ingredients || []).map((ing) =>
      parseCookidooIngredient(ing.name, ing.description)
    ),
    is_thermomix: true,
    source: 'cookidoo',
    source_url: details.url || '',
    external_id: recipeId,
    image_url: details.image || details.thumbnail || '',
    utensils: (details.utensils || []).join(', ').slice(0, 290),
    warning:
      stepLines.length === 0
        ? 'Ingrédients récupérés ! Cookidoo ne partage pas les étapes guidées sur cette recette via l’API : tu peux les coller ci-dessous ou les suivre directement sur ton Thermomix.'
        : undefined,
  };
}

export async function importCookidooRecipeIntoDb(
  recipeId: string,
  userId: number,
  options?: { addToMenu?: boolean; menuServings?: number }
) {
  const client = await getCookidooClient();
  const details = await client.getRecipeDetails(recipeId);

  const prepMinutes = Math.max(0, Math.round((details.activeTime || 0) / 60));
  const totalMinutes = Math.max(0, Math.round((details.totalTime || 0) / 60));
  const cookMinutes = Math.max(0, totalMinutes - prepMinutes);
  const baseServings = Math.max(1, Math.min(24, details.servingSize || 4));
  const mapped = mapCookidooCategory(details.categories || [], details.name);

  let stepLines = extractStepsFromCookidooDetails(details.stepGroups);
  if (stepLines.length === 0 && details.url) {
    stepLines = await fetchCookidooStepsFallback(client, details.url);
  }

  const description =
    details.notes && details.notes.length > 0
      ? stripHtmlTags(details.notes[0]).slice(0, 380)
      : `Recette Cookidoo (${details.difficulty || 'Thermomix'})`;

  const parsedIngredients = (details.ingredients || []).map((ing) =>
    parseCookidooIngredient(ing.name, ing.description)
  );

  const nowIso = new Date().toISOString();
  const existing = db
    .prepare('SELECT id, in_menu, menu_servings FROM recipes WHERE external_id = ?')
    .get(recipeId) as { id: number; in_menu: number; menu_servings: number } | undefined;

  const utensils = (details.utensils || []).join(', ').slice(0, 290);
  const imageUrl = details.image || details.thumbnail || '';
  const defaultServings = Math.max(1, parseInt(getSetting('default_servings', '2'), 10) || 2);
  const targetMenuServings = options?.menuServings || defaultServings;

  let localId = 0;
  const tx = db.transaction(() => {
    if (existing) {
      localId = existing.id;
      db.prepare(`
        UPDATE recipes SET
          title = ?, description = ?, category = ?, emoji = ?,
          base_servings = ?, prep_minutes = ?, cook_minutes = ?,
          steps = ?, is_thermomix = 1, source = 'cookidoo',
          source_url = ?, image_url = ?, utensils = ?,
          in_menu = ?, menu_servings = ?, updated_at = ?
        WHERE id = ?
      `).run(
        details.name,
        description,
        mapped.category,
        mapped.emoji,
        baseServings,
        prepMinutes,
        cookMinutes,
        stepLines.join('\n'),
        details.url || '',
        imageUrl,
        utensils,
        options?.addToMenu ? 1 : existing.in_menu,
        options?.addToMenu ? targetMenuServings : existing.menu_servings,
        nowIso,
        localId
      );
      db.prepare('DELETE FROM recipe_ingredients WHERE recipe_id = ?').run(localId);
    } else {
      const info = db
        .prepare(`
          INSERT INTO recipes (
            title, description, category, emoji, base_servings,
            prep_minutes, cook_minutes, steps, is_favorite,
            in_menu, menu_servings, is_thermomix, source,
            source_url, external_id, image_url, utensils,
            created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 1, 'cookidoo', ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          details.name,
          description,
          mapped.category,
          mapped.emoji,
          baseServings,
          prepMinutes,
          cookMinutes,
          stepLines.join('\n'),
          options?.addToMenu ? 1 : 0,
          targetMenuServings,
          details.url || '',
          recipeId,
          imageUrl,
          utensils,
          userId,
          nowIso,
          nowIso
        );
      localId = Number(info.lastInsertRowid);
    }

    const insertIng = db.prepare(`
      INSERT INTO recipe_ingredients (recipe_id, name, amount, unit, category, optional, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    parsedIngredients.forEach((ing, idx) => {
      insertIng.run(
        localId,
        ing.name,
        ing.amount,
        ing.unit,
        ing.category || guessCategoryFr(ing.name),
        ing.optional ? 1 : 0,
        idx
      );
    });

    // Keep multi-occurrence menu_entries table in sync when Cookidoo adds to menu
    if (options?.addToMenu) {
      const existingMenu = db
        .prepare('SELECT id FROM menu_entries WHERE recipe_id = ? LIMIT 1')
        .get(localId);
      if (!existingMenu) {
        db.prepare(
          'INSERT INTO menu_entries (recipe_id, servings, day_label, created_at) VALUES (?, ?, ?, ?)'
        ).run(localId, Math.min(24, Math.max(1, Math.round(targetMenuServings || 2))), '', nowIso);
      }
    }
  });
  tx();

  return {
    recipe: hydrateSingleRecipe(localId),
    updated: Boolean(existing),
  };
}

export function importCookidooCustomRecipeIntoDb(
  custom: CookidooCustomRecipe,
  userId: number
) {
  const prepMinutes = Math.max(0, Math.round((custom.activeTime || 0) / 60));
  const totalMinutes = Math.max(0, Math.round((custom.totalTime || 0) / 60));
  const cookMinutes = Math.max(0, totalMinutes - prepMinutes);
  const baseServings = Math.max(1, Math.min(24, custom.servingSize || 4));
  const externalId = `custom:${custom.id}`;
  const nowIso = new Date().toISOString();
  const parsedIngredients = (custom.ingredients || []).map((line) =>
    parseFrenchIngredientLine(line)
  );
  const steps = (custom.instructions || []).map((s) => stripHtmlTags(s)).filter(Boolean).join('\n');
  const existing = db
    .prepare('SELECT id FROM recipes WHERE external_id = ?')
    .get(externalId) as { id: number } | undefined;

  let localId = 0;
  const tx = db.transaction(() => {
    if (existing) {
      localId = existing.id;
      db.prepare(`
        UPDATE recipes SET
          title = ?, base_servings = ?, prep_minutes = ?, cook_minutes = ?,
          steps = ?, is_thermomix = 1, source = 'cookidoo', source_url = ?,
          image_url = ?, utensils = ?, updated_at = ?
        WHERE id = ?
      `).run(
        custom.name,
        baseServings,
        prepMinutes,
        cookMinutes,
        steps,
        custom.url || '',
        custom.image || custom.thumbnail || '',
        (custom.tools || []).join(', ').slice(0, 290),
        nowIso,
        localId
      );
      db.prepare('DELETE FROM recipe_ingredients WHERE recipe_id = ?').run(localId);
    } else {
      const info = db
        .prepare(`
          INSERT INTO recipes (
            title, description, category, emoji, base_servings,
            prep_minutes, cook_minutes, steps, is_favorite,
            in_menu, menu_servings, is_thermomix, source,
            source_url, external_id, image_url, utensils,
            created_by, created_at, updated_at
          ) VALUES (?, ?, 'Plat', '🍲', ?, ?, ?, ?, 0, 0, ?, 1, 'cookidoo', ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          custom.name,
          'Importée depuis Cookidoo (Mes créations)',
          baseServings,
          prepMinutes,
          cookMinutes,
          steps,
          baseServings,
          custom.url || '',
          externalId,
          custom.image || custom.thumbnail || '',
          (custom.tools || []).join(', ').slice(0, 290),
          userId,
          nowIso,
          nowIso
        );
      localId = Number(info.lastInsertRowid);
    }

    const insertIng = db.prepare(`
      INSERT INTO recipe_ingredients (recipe_id, name, amount, unit, category, optional, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    parsedIngredients.forEach((ing, idx) => {
      insertIng.run(
        localId,
        ing.name,
        ing.amount,
        ing.unit,
        ing.category || guessCategoryFr(ing.name),
        ing.optional ? 1 : 0,
        idx
      );
    });
  });
  tx();

  return hydrateSingleRecipe(localId);
}
