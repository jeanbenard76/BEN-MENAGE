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

export interface AggregatedIngredient {
  key: string;
  name: string;
  amount: number | null;
  unit: string;
  quantityDisplay: string;
  category: string;
  recipes: string[];
  optional: boolean;
  inStockHome: boolean;
}

export function aggregateRecipesForShopping(
  entries: Array<{ recipe: Recipe; servings: number }>,
  stocks: StockItem[]
): AggregatedIngredient[] {
  const okStockNames = stocks
    .filter((s) => s.status === 'ok')
    .map((s) => s.name.toLowerCase());

  const map = new Map<
    string,
    {
      name: string;
      amount: number | null;
      unit: string;
      extraParts: string[];
      category: string;
      recipes: Set<string>;
      allOptional: boolean;
    }
  >();

  for (const { recipe, servings } of entries) {
    for (const ing of recipe.ingredients) {
      const normName = ing.name.trim().toLowerCase();
      const normUnit = ing.unit.trim().toLowerCase();
      const key = `${normName}__${normUnit}`;
      const scaled = scaleAmount(ing.amount, recipe.base_servings, servings, ing.unit);

      const existing = map.get(key);
      if (existing) {
        if (existing.amount !== null && scaled !== null) {
          existing.amount += scaled;
        } else if (scaled !== null) {
          existing.amount = scaled;
        }
        existing.recipes.add(recipe.title);
        if (!ing.optional) existing.allOptional = false;
      } else {
        map.set(key, {
          name: ing.name.trim(),
          amount: scaled,
          unit: ing.unit.trim(),
          extraParts: [],
          category: ing.category || 'Épicerie salée',
          recipes: new Set([recipe.title]),
          allOptional: ing.optional,
        });
      }
    }
  }

  return Array.from(map.entries()).map(([key, item]) => {
    const lower = item.name.toLowerCase();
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
      optional: item.allOptional,
      inStockHome,
    };
  });
}
