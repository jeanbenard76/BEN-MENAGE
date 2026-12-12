export interface ParsedIngredient {
  name: string;
  amount: number | null;
  unit: string;
  category: string;
  optional: boolean;
}

const KEYWORD_RULES: Array<[string, string[]]> = [
  [
    'Fruits & Légumes',
    [
      'banane', 'pomme', 'poire', 'orange', 'citron', 'tomate', 'carotte', 'oignon', 'ail',
      'échalote', 'echalote', 'salade', 'courgette', 'aubergine', 'poivron', 'avocat', 'fraise',
      'framboise', 'raisin', 'brocoli', 'épinard', 'epinard', 'concombre', 'pomme de terre',
      'patate', 'champignon', 'haricot vert', 'poireau', 'persil', 'basilic', 'coriandre',
      'ciboulette', 'thym', 'romarin', 'menthe', 'courge', 'butternut', 'potiron', 'chou',
      'céleri', 'celeri', 'radis', 'navet', 'fenouil', 'roquette', 'mâche', 'laitue', 'gingembre',
    ],
  ],
  [
    'Frais & Crèmerie',
    [
      'lait', 'beurre', 'œuf', 'oeuf', 'yaourt', 'fromage', 'crème', 'creme', 'emmental',
      'comté', 'comte', 'mozzarella', 'burrata', 'parmesan', 'pecorino', 'chèvre', 'chevre',
      'feta', 'ricotta', 'mascarpone', 'jambon', 'lardon', 'guanciale', 'bacon', 'pâte brisée',
      'pâte feuilletée', 'pate brisee', 'pate feuilletee', 'gnocchi', 'ravioli', 'houmous', 'tofu',
    ],
  ],
  [
    'Viande & Poisson',
    [
      'poulet', 'bœuf', 'boeuf', 'steak', 'porc', 'dinde', 'veau', 'agneau', 'canard', 'saucisse',
      'viande', 'saumon', 'thon', 'cabillaud', 'colin', 'crevette', 'gambas', 'poisson', 'escalope',
      'rôti', 'filet', 'aiguillette', 'pavé', 'haché', 'chorizo', 'merguez',
    ],
  ],
  [
    'Boulangerie',
    ['pain', 'baguette', 'brioche', 'croissant', 'pain de mie', 'wrap', 'tortilla', 'bun', 'croûton'],
  ],
  [
    'Surgelés',
    ['surgelé', 'surgele', 'edamame', 'petits pois', 'glace', 'frites'],
  ],
  [
    'Boissons',
    ['vin', 'bière', 'biere', 'cidre', 'jus', 'eau gazeuse', 'lait d’avoine', 'lait végétal'],
  ],
  [
    'Épicerie sucrée',
    [
      'miel', 'sucre', 'chocolat', 'cacao', 'confiture', 'vanille', 'amande', 'noisette', 'noix',
      'céréale', 'muesli', 'biscuit', 'sirop d’érable', 'compote', 'café', 'thé',
    ],
  ],
  [
    'Épicerie salée',
    [
      'pâte', 'spaghetti', 'penne', 'coquillette', 'tagliatelle', 'nouille', 'riz', 'semoule',
      'quinoa', 'lentille', 'pois chiche', 'haricot rouge', 'maïs', 'huile', 'vinaigre', 'sel',
      'poivre', 'sauce', 'moutarde', 'ketchup', 'mayonnaise', 'farine', 'levure', 'conserve',
      'olive', 'bouillon', 'curry', 'cumin', 'paprika', 'muscade', 'pesto', 'pignon', 'sésame',
      'lait de coco', 'tomates concassées', 'concentré de tomate',
    ],
  ],
];

const SPECIFIC_OVERRIDES: Array<[string, string[]]> = [
  ['Épicerie salée', ['lait de coco', 'tomates concassées', 'tomate concassée', 'concentré de tomate', 'coulis de tomate', 'purée de tomate', 'sauce tomate', 'noix de muscade']],
  ['Boissons', ['lait d’avoine', "lait d'avoine", 'lait végétal', 'lait vegetal', 'lait d’amande', "lait d'amande", 'lait de soja', 'jus de citron']],
  ['Viande & Poisson', ['noix de saint-jacques', 'saint-jacques', 'volaille', 'caille']],
];

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesKeyword(lower: string, kw: string): boolean {
  // Use French-aware word-start boundary so "ail" doesn't match "volaille" or "caille"
  const re = new RegExp(`(^|[^a-zà-ÿœæ])${escapeRegex(kw)}`, 'i');
  return re.test(lower);
}

export function guessCategoryFr(itemName: string): string {
  const lower = itemName.toLowerCase().trim();
  if (!lower) return 'Épicerie salée';
  for (const [cat, keywords] of SPECIFIC_OVERRIDES) {
    if (keywords.some((kw) => matchesKeyword(lower, kw))) return cat;
  }
  for (const [cat, keywords] of KEYWORD_RULES) {
    if (keywords.some((kw) => matchesKeyword(lower, kw))) return cat;
  }
  return 'Épicerie salée';
}

const UNICODE_FRACTIONS: Record<string, number> = {
  '¼': 0.25,
  '½': 0.5,
  '¾': 0.75,
  '⅓': 0.33,
  '⅔': 0.67,
  '⅛': 0.125,
};

function parseLeadingNumber(token: string): number | null {
  const trimmed = token.trim();
  if (UNICODE_FRACTIONS[trimmed]) return UNICODE_FRACTIONS[trimmed];
  // e.g. "1/2", "3/4"
  const fracMatch = trimmed.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fracMatch) {
    const den = Number(fracMatch[2]);
    return den > 0 ? Number(fracMatch[1]) / den : null;
  }
  // e.g. "1½"
  const mixedUnicode = trimmed.match(/^(\d+)([¼½¾⅓⅔⅛])$/);
  if (mixedUnicode) {
    return Number(mixedUnicode[1]) + (UNICODE_FRACTIONS[mixedUnicode[2]] || 0);
  }
  // e.g. "250", "1,5", "1.5", "200-250" (take first or avg)
  const rangeMatch = trimmed.match(/^(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)$/);
  if (rangeMatch) {
    return parseFloat(rangeMatch[1].replace(',', '.'));
  }
  const num = parseFloat(trimmed.replace(',', '.'));
  return Number.isFinite(num) && num > 0 ? num : null;
}

const UNIT_ALIASES: Array<[RegExp, string]> = [
  [/^(?:kg|kilogrammes?|kilos?)\.?$/i, 'kg'],
  [/^(?:g|gr|grammes?)\.?$/i, 'g'],
  [/^(?:mg)\.?$/i, 'mg'],
  [/^(?:ml|millilitres?)\.?$/i, 'ml'],
  [/^(?:cl|centilitres?)\.?$/i, 'cl'],
  [/^(?:dl|décilitres?)\.?$/i, 'dl'],
  [/^(?:l|litres?)\.?$/i, 'L'],
  [/^(?:c\.?\s*à\s*s\.?|cas|cuillères?\s+à\s+soupe|tbsp\.?)$/i, 'c. à s.'],
  [/^(?:c\.?\s*à\s*c\.?|cac|cuillères?\s+à\s+café|tsp\.?)$/i, 'c. à c.'],
  [/^(?:pincées?)$/i, 'pincée'],
  [/^(?:gousses?)$/i, 'gousse(s)'],
  [/^(?:tranches?)$/i, 'tranche(s)'],
  [/^(?:bo[îi]tes?)$/i, 'boîte(s)'],
  [/^(?:sachets?)$/i, 'sachet(s)'],
  [/^(?:brins?|branches?)$/i, 'brin(s)'],
  [/^(?:feuilles?)$/i, 'feuille(s)'],
  [/^(?:verres?)$/i, 'verre(s)'],
  [/^(?:cubes?)$/i, 'cube(s)'],
];

function normalizeUnit(raw: string): string | null {
  const cleaned = raw.trim();
  for (const [re, canonical] of UNIT_ALIASES) {
    if (re.test(cleaned)) return canonical;
  }
  return null;
}

function capitalizeFirst(str: string): string {
  const s = str.trim();
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Parses a raw French ingredient line like:
 * - "250 g de tomates cerises"
 * - "2 c. à s. d'huile d'olive"
 * - "1/2 citron bio"
 * - "3 œufs"
 */
export function parseFrenchIngredientLine(rawLine: string): ParsedIngredient {
  const clean = rawLine
    .replace(/<[^>]+>/g, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const optional = /\(?(?:facultatif|optionnel|selon le go[ûu]t|au go[ûu]t)\)?/i.test(clean);

  // Match leading quantity (including "1 1/2", "200", "1,5", "½", "200-250")
  const qtyMatch = clean.match(
    /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+[¼½¾⅓⅔⅛]|[¼½¾⅓⅔⅛]|\d+(?:[.,]\d+)?(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?)\s*(.*)$/
  );

  let amount: number | null = null;
  let rest = clean;

  if (qtyMatch) {
    const qtyToken = qtyMatch[1].trim();
    if (qtyToken.includes(' ') && qtyToken.includes('/')) {
      const [whole, frac] = qtyToken.split(/\s+/);
      const fracVal = parseLeadingNumber(frac) || 0;
      amount = Number(whole) + fracVal;
    } else {
      amount = parseLeadingNumber(qtyToken);
    }
    rest = qtyMatch[2].trim();
  }

  let unit = '';
  if (amount !== null && rest) {
    // Check multi-word French spoon units first ("c. à s.", "cuillères à soupe")
    const multiUnitMatch = rest.match(
      /^(c\.?\s*à\s*s\.?|c\.?\s*à\s*c\.?|cuillères?\s+à\s+soupe|cuillères?\s+à\s+café)\b\s*(.*)$/i
    );
    if (multiUnitMatch) {
      unit = normalizeUnit(multiUnitMatch[1]) || multiUnitMatch[1];
      rest = multiUnitMatch[2].trim();
    } else {
      const firstWordMatch = rest.match(/^([^\s,()]+)\s*(.*)$/);
      if (firstWordMatch) {
        const candidateUnit = normalizeUnit(firstWordMatch[1]);
        if (candidateUnit) {
          unit = candidateUnit;
          rest = firstWordMatch[2].trim();
        }
      }
    }
  }

  // Strip leading French preposition ("de ", "d'", "d’", "du ", "des ")
  rest = rest.replace(/^(?:de\s+la\s+|de\s+l['’]|d['’]|de\s+|du\s+|des\s+)/i, '').trim();

  // Remove trailing optional marker from display name for cleanliness
  const nameClean = capitalizeFirst(
    rest
      .replace(/\s*\(?(?:facultatif|optionnel)\)?\s*$/i, '')
      .replace(/^[,\-–•]+\s*/, '')
      .trim() || clean
  );

  return {
    name: nameClean.slice(0, 120),
    amount,
    unit: unit.slice(0, 30),
    category: guessCategoryFr(nameClean),
    optional,
  };
}

/**
 * Parses Cookidoo's separate (name, description) pair where description is e.g. "200 g" or "2 c. à soupe"
 */
export function parseCookidooIngredient(name: string, description: string): ParsedIngredient {
  const cleanName = capitalizeFirst(name.replace(/\s+/g, ' ').trim());
  const cleanDesc = (description || '').replace(/\s+/g, ' ').trim();

  // If description is empty or literally identical to name, no numeric quantity
  if (!cleanDesc || cleanDesc.toLowerCase() === cleanName.toLowerCase()) {
    return {
      name: cleanName.slice(0, 120),
      amount: null,
      unit: '',
      category: guessCategoryFr(cleanName),
      optional: false,
    };
  }

  // Try parsing the description as "amount unit"
  const parsed = parseFrenchIngredientLine(`${cleanDesc} ${cleanName}`);
  return {
    name: cleanName.slice(0, 120),
    amount: parsed.amount,
    unit: parsed.unit,
    category: guessCategoryFr(cleanName),
    optional: parsed.optional,
  };
}

export function detectThermomixContent(text: string, url = ''): boolean {
  const hay = `${url} ${text}`.toLowerCase();
  return (
    hay.includes('cookidoo') ||
    hay.includes('cookomix') ||
    hay.includes('espace-recettes') ||
    hay.includes('yummix') ||
    hay.includes('vorwerk') ||
    hay.includes('thermomix') ||
    hay.includes('varoma') ||
    hay.includes('sens inverse') ||
    hay.includes('gobelet doseur') ||
    hay.includes('mode pétrin') ||
    /\b(?:vit\.?|vitesse)\s*(?:mijotage|cuillère|\d)/i.test(hay)
  );
}
