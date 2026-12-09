export const SHOPPING_CATEGORIES = [
  'Fruits & Légumes',
  'Frais & Crèmerie',
  'Viande & Poisson',
  'Boulangerie',
  'Épicerie salée',
  'Épicerie sucrée',
  'Boissons',
  'Surgelés',
  'Entretien & Ménage',
  'Hygiène & Beauté',
  'Maison & Divers',
] as const;

export const CATEGORY_EMOJI: Record<string, string> = {
  'Fruits & Légumes': '🥦',
  'Frais & Crèmerie': '🧀',
  'Viande & Poisson': '🥩',
  Boulangerie: '🥖',
  'Épicerie salée': '🍝',
  'Épicerie sucrée': '🍫',
  Boissons: '🧃',
  Surgelés: '🧊',
  'Entretien & Ménage': '🧽',
  'Hygiène & Beauté': '🧴',
  'Maison & Divers': '🏠',
};

const KEYWORD_RULES: Array<[string, string[]]> = [
  [
    'Fruits & Légumes',
    [
      'banane', 'pomme', 'poire', 'orange', 'citron', 'tomate', 'carotte', 'oignon', 'ail',
      'salade', 'courgette', 'aubergine', 'poivron', 'avocat', 'fraise', 'framboise', 'raisin',
      'brocoli', 'épinard', 'epinard', 'concombre', 'pomme de terre', 'patate', 'champignon',
      'haricot', 'poireau', 'persil', 'basilic', 'coriandre', 'kiwi', 'mangue', 'clémentine',
    ],
  ],
  [
    'Frais & Crèmerie',
    [
      'lait', 'beurre', 'œuf', 'oeuf', 'yaourt', 'fromage', 'crème', 'creme', 'emmental',
      'comté', 'comte', 'mozzarella', 'parmesan', 'chèvre', 'chevre', 'jambon', 'lardon',
      'pâte feuilletée', 'pate feuilletee', 'ravioli', 'houmous', 'tofu', 'feta', 'ricotta',
    ],
  ],
  [
    'Viande & Poisson',
    [
      'poulet', 'bœuf', 'boeuf', 'steak', 'porc', 'dinde', 'saucisse', 'viande', 'saumon',
      'thon', 'cabillaud', 'crevette', 'poisson', 'escalope', 'rôti', 'roti', 'filet',
    ],
  ],
  [
    'Boulangerie',
    ['pain', 'baguette', 'brioche', 'croissant', 'pain de mie', 'wraps', 'tortilla', 'bun'],
  ],
  [
    'Épicerie salée',
    [
      'pâte', 'pates', 'riz', 'semoule', 'lentille', 'pois chiche', 'huile', 'vinaigre', 'sel',
      'poivre', 'sauce', 'moutarde', 'ketchup', 'mayonnaise', 'farine', 'conserve', 'olive',
      'bouillon', 'épice', 'epice', 'chips', 'cacahuète', 'pesto', 'purée', 'quinoa',
    ],
  ],
  [
    'Épicerie sucrée',
    [
      'café', 'cafe', 'thé', 'the', 'sucre', 'chocolat', 'biscuit', 'gâteau', 'gateau',
      'confiture', 'miel', 'céréale', 'cereale', 'muesli', 'compote', 'nutella', 'pâte à tartiner',
      'amande', 'noix', 'cacao',
    ],
  ],
  [
    'Boissons',
    ['eau', 'jus', 'soda', 'cola', 'bière', 'biere', 'vin', 'sirop', 'limonade', 'lait végétal', 'avoine'],
  ],
  [
    'Surgelés',
    ['surgelé', 'surgele', 'glace', 'frites', 'pizza', 'petits pois', 'épinards hachés'],
  ],
  [
    'Entretien & Ménage',
    [
      'lessive', 'vaisselle', 'pastille', 'lave-vaisselle', 'éponge', 'eponge', 'sac poubelle',
      'poubelle', 'essuie-tout', 'sopalin', 'vinaigre blanc', 'bicarbonate', 'javel', 'sol',
      'vitres', 'wc', 'anticalcaire', 'adoucissant', 'détachant', 'sel régénérant', 'rinçage',
      'serpillière', 'chiffon', 'microfibre', 'nettoyant',
    ],
  ],
  [
    'Hygiène & Beauté',
    [
      'papier toilette', 'pq', 'savon', 'gel douche', 'shampoing', 'shampooing', 'dentifrice',
      'brosse à dents', 'déodorant', 'deodorant', 'coton', 'mouchoir', 'rasoir', 'crème mains',
      'crème visage', 'serviette', 'tampon', 'paracétamol', 'doliprane', 'pansement',
    ],
  ],
  [
    'Maison & Divers',
    [
      'ampoule', 'pile', 'papier cuisson', 'aluminium', 'film étirable', 'terreau', 'engrais',
      'bougie', 'allumette', 'scotch', 'colle', 'filtre',
    ],
  ],
];

export function guessShoppingCategory(itemName: string): string {
  const lower = itemName.toLowerCase().trim();
  if (!lower) return 'Épicerie salée';
  for (const [category, keywords] of KEYWORD_RULES) {
    if (keywords.some((kw) => lower.includes(kw))) {
      return category;
    }
  }
  return 'Épicerie salée';
}
