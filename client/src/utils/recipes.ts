import type { Recipe, StockItem } from '../types';

export const RECIPE_CATEGORIES = [
  'Rapide',
  'Plat',
  'Pâtes & Riz',
  'Végétarien',
  'Salade & Bowl',
  'Four & Gratin',
  'Soupe',
  'Dessert',
] as const;

export const RECIPE_EMOJIS = [
  '🍝', '🍛', '🐟', '🥗', '🥘', '🍕', '🌯', '🍜', '🥧', '🍳', '🥩', '🥣', '🥑', '🧀', '🥞', '🍰',
];

export const COMMON_UNITS = [
  '',
  'g',
  'kg',
  'ml',
  'cl',
  'L',
  'c. à s.',
  'c. à c.',
  'gousse(s)',
  'tranche(s)',
  'boîte(s)',
  'sachet(s)',
  'pincée',
];

export function scaleAmount(
  amount: number | null,
  baseServings: number,
  targetServings: number,
  unit: string
): number | null {
  if (amount === null || !Number.isFinite(amount)) return null;
  const ratio = targetServings / Math.max(1, baseServings);
  const raw = amount * ratio;
  const u = unit.toLowerCase();
  if (u === 'g' || u === 'ml') {
    if (raw >= 50) return Math.round(raw / 5) * 5;
    return Math.round(raw);
  }
  if (u === 'cl') {
    return Math.round(raw * 2) / 2;
  }
  // Round to quarters for pieces / spoons (0.25, 0.5, 0.75, 1, 1.5...)
  return Math.round(raw * 4) / 4;
}

export function formatScaledQuantity(amount: number | null, unit: string): string {
  if (amount === null) return unit.trim();
  let numStr: string;
  if (Math.abs(amount - 0.5) < 0.01) {
    numStr = '½';
  } else if (Math.abs(amount - 0.25) < 0.01) {
    numStr = '¼';
  } else if (Math.abs(amount - 0.75) < 0.01) {
    numStr = '¾';
  } else {
    const rounded = Math.round(amount * 100) / 100;
    numStr = Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
  }
  return unit.trim() ? `${numStr} ${unit.trim()}` : numStr;
}

export interface RecipeContribution {
  title: string;
  emoji: string;
  servings: number;
  dayLabel?: string;
  quantityDisplay: string;
}

export interface AggregatedIngredient {
  key: string;
  name: string;
  amount: number | null;
  unit: string;
  quantityDisplay: string;
  category: string;
  recipes: string[];
  contributions: RecipeContribution[];
  optional: boolean;
  inStockHome: boolean;
}

function normalizeIngredientKey(str: string): string {
  return str
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

export function aggregateRecipesForShopping(
  entries: Array<{ recipe: Recipe; servings: number; dayLabel?: string }>,
  stocks: StockItem[]
): AggregatedIngredient[] {
  const okStockNames = stocks
    .filter((s) => s.status === 'ok')
    .map((s) => normalizeIngredientKey(s.name));

  const map = new Map<
    string,
    {
      name: string;
      amount: number | null;
      unit: string;
      extraParts: string[];
      category: string;
      recipes: Set<string>;
      contributions: RecipeContribution[];
      allOptional: boolean;
    }
  >();

  for (const { recipe, servings, dayLabel } of entries) {
    for (const ing of recipe.ingredients) {
      const normName = normalizeIngredientKey(ing.name);
      const normUnit = normalizeIngredientKey(ing.unit);
      const key = `${normName}__${normUnit}`;
      const scaled = scaleAmount(ing.amount, recipe.base_servings, servings, ing.unit);
      const subQty = formatScaledQuantity(scaled, ing.unit);

      const contribution: RecipeContribution = {
        title: recipe.title,
        emoji: recipe.emoji || '🍽️',
        servings,
        dayLabel: dayLabel?.trim() || undefined,
        quantityDisplay: subQty,
      };

      const existing = map.get(key);
      if (existing) {
        if (existing.amount !== null && scaled !== null) {
          existing.amount += scaled;
        } else if (scaled !== null) {
          existing.amount = scaled;
        }
        existing.recipes.add(recipe.title);
        existing.contributions.push(contribution);
        if (!ing.optional) existing.allOptional = false;
      } else {
        map.set(key, {
          name: ing.name.trim(),
          amount: scaled,
          unit: ing.unit.trim(),
          extraParts: [],
          category: ing.category || 'Épicerie salée',
          recipes: new Set([recipe.title]),
          contributions: [contribution],
          allOptional: ing.optional,
        });
      }
    }
  }

  return Array.from(map.entries()).map(([key, item]) => {
    const lower = normalizeIngredientKey(item.name);
    const inStockHome = okStockNames.some(
      (stockName) =>
        stockName === lower ||
        (lower.length >= 4 && stockName.includes(lower)) ||
        (stockName.length >= 4 && lower.includes(stockName))
    );
    return {
      key,
      name: item.name,
      amount: item.amount,
      unit: item.unit,
      quantityDisplay: formatScaledQuantity(item.amount, item.unit),
      category: item.category,
      recipes: Array.from(item.recipes),
      contributions: item.contributions,
      optional: item.allOptional,
      inStockHome,
    };
  });
}

/**
 * Builds a structured note preserving EVERY recipe name, serving count, optional day label,
 * and per-recipe sub-quantity so the shopping list always shows which recipe needs what.
 */
export function formatRecipeShoppingNote(item: AggregatedIngredient): string {
  if (item.contributions.length === 0) return '';

  // Detect duplicate identical (title + day + servings) occurrences so each stays distinguishable
  const dupCounts = new Map<string, number>();
  for (const c of item.contributions) {
    const k = `${c.title}__${c.dayLabel || ''}__${c.servings}`;
    dupCounts.set(k, (dupCounts.get(k) || 0) + 1);
  }
  const dupSeen = new Map<string, number>();

  const tags = item.contributions.map((c) => {
    const k = `${c.title}__${c.dayLabel || ''}__${c.servings}`;
    const idx = (dupSeen.get(k) || 0) + 1;
    dupSeen.set(k, idx);
    const occLabel = (dupCounts.get(k) || 0) > 1 ? ` #${idx}` : '';
    const meta = [c.dayLabel, `${c.servings}p${occLabel}`].filter(Boolean).join(', ');
    if (item.contributions.length === 1) {
      return `${c.title} (${meta})`;
    }
    const detail = c.quantityDisplay ? `${meta}: ${c.quantityDisplay}` : meta;
    return `${c.title} (${detail})`;
  });

  const full = `🍽️ ${tags.join(' · ')}`;
  if (full.length <= 590) return full;

  // Gracefully trim only if extraordinarily long (10+ recipes on same ingredient)
  let acc = '🍽️ ';
  let shown = 0;
  for (const tag of tags) {
    const sep = shown === 0 ? '' : ' · ';
    if (acc.length + sep.length + tag.length > 560) break;
    acc += sep + tag;
    shown += 1;
  }
  const remaining = tags.length - shown;
  return remaining > 0 ? `${acc} · +${remaining} autres` : acc;
}

export interface ParsedRecipeTag {
  raw: string;
  recipeName: string;
  detail: string;
  servingsMeta: string;
  subQty: string;
}

export interface ParsedShoppingNote {
  recipeTags: ParsedRecipeTag[];
  plainNotes: string[];
}

function parseSingleRecipeTag(raw: string): ParsedRecipeTag {
  const clean = raw.trim();
  const m = clean.match(/^(.+?)\s*\(([^()]+)\)$/);
  if (!m) {
    return { raw: clean, recipeName: clean, detail: '', servingsMeta: '', subQty: '' };
  }
  const recipeName = m[1].trim();
  const detail = m[2].trim();
  const colonIdx = detail.indexOf(':');
  if (colonIdx !== -1) {
    return {
      raw: clean,
      recipeName,
      detail,
      servingsMeta: detail.slice(0, colonIdx).trim(),
      subQty: detail.slice(colonIdx + 1).trim(),
    };
  }
  return { raw: clean, recipeName, detail, servingsMeta: detail, subQty: '' };
}

/**
 * Parses a shopping item's `note` field into structured recipe tags + optional plain user notes.
 * Backward-compatible with legacy "Pour : <Title>" and "Pour N recettes" notes.
 */
export function parseShoppingRecipeTags(note: string | null | undefined): ParsedShoppingNote {
  const trimmed = (note || '').trim();
  if (!trimmed) return { recipeTags: [], plainNotes: [] };

  const recipeTags: ParsedRecipeTag[] = [];
  const plainNotes: string[] = [];

  if (trimmed.startsWith('🍽️')) {
    const [recipeSection, ...rest] = trimmed.replace(/^🍽️\s*/, '').split(/\s*\|\s*/);
    for (const part of (recipeSection || '').split(/\s*·\s*/)) {
      const clean = part.trim();
      if (clean) recipeTags.push(parseSingleRecipeTag(clean));
    }
    for (const plain of rest) {
      const clean = plain.trim();
      if (clean) plainNotes.push(clean);
    }
    return { recipeTags, plainNotes };
  }

  // Legacy format: "Pour : Risotto, Pour : Salade" or "Pour 2 recettes"
  if (/^pour\s*:/i.test(trimmed)) {
    const parts = trimmed.split(/,\s*(?=pour\s*:)/i);
    for (const p of parts) {
      const name = p.replace(/^pour\s*:\s*/i, '').trim();
      if (name) recipeTags.push(parseSingleRecipeTag(name));
    }
    return { recipeTags, plainNotes };
  }

  if (/^pour\s+\d+\s+recettes?$/i.test(trimmed)) {
    recipeTags.push({
      raw: trimmed,
      recipeName: trimmed,
      detail: '',
      servingsMeta: '',
      subQty: '',
    });
    return { recipeTags, plainNotes };
  }

  plainNotes.push(trimmed);
  return { recipeTags, plainNotes };
}
