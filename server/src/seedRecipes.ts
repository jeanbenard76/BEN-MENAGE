import type Database from 'better-sqlite3';

interface SeedIngredient {
  name: string;
  amount: number | null;
  unit: string;
  category: string;
  optional?: boolean;
}

interface SeedRecipe {
  title: string;
  description: string;
  category: string;
  emoji: string;
  base_servings: number;
  prep_minutes: number;
  cook_minutes: number;
  steps: string[];
  ingredients: SeedIngredient[];
  is_thermomix?: boolean;
  utensils?: string;
}

const SEED_RECIPES: SeedRecipe[] = [
  {
    title: 'Pâtes carbonara traditionnelles',
    description: 'Crémeuses sans crème : œufs, pecorino/parmesan, lardons ou guanciale et poivre fraîchement moulu.',
    category: 'Pâtes & Riz',
    emoji: '🍝',
    base_servings: 2,
    prep_minutes: 10,
    cook_minutes: 12,
    steps: [
      'Faire cuire les spaghetti dans un grand volume d’eau salée al dente (garder une louche d’eau de cuisson).',
      'Faire dorer les lardons ou le guanciale à sec dans une grande poêle.',
      'Battre les œufs entiers + un jaune avec le parmesan/pecorino râpé et beaucoup de poivre noir.',
      'Hors du feu, verser les pâtes égouttées dans la poêle avec les lardons, ajouter le mélange œufs-fromage et un peu d’eau de cuisson pour émulsionner en sauce crémeuse.',
    ],
    ingredients: [
      { name: 'Spaghetti', amount: 220, unit: 'g', category: 'Épicerie salée' },
      { name: 'Lardons fumés ou guanciale', amount: 150, unit: 'g', category: 'Frais & Crèmerie' },
      { name: 'Œufs', amount: 3, unit: '', category: 'Frais & Crèmerie' },
      { name: 'Parmesan ou pecorino râpé', amount: 70, unit: 'g', category: 'Frais & Crèmerie' },
      { name: 'Poivre noir', amount: null, unit: '', category: 'Épicerie salée' },
    ],
  },
  {
    title: 'Curry de poulet coco & riz basmati',
    description: 'Un grand classique réconfortant, parfumé et prêt en 30 minutes.',
    category: 'Plat',
    emoji: '🍛',
    base_servings: 2,
    prep_minutes: 10,
    cook_minutes: 20,
    steps: [
      'Émincer l’oignon et l’ail, couper le poulet en dés.',
      'Faire revenir l’oignon dans un filet d’huile, ajouter le poulet, l’ail et le curry en poudre.',
      'Verser les tomates concassées et le lait de coco, puis laisser mijoter 15 min à feu doux.',
      'Pendant ce temps, cuire le riz basmati. Servir chaud avec un peu de coriandre fraîche.',
    ],
    ingredients: [
      { name: 'Filets de poulet', amount: 300, unit: 'g', category: 'Viande & Poisson' },
      { name: 'Lait de coco', amount: 200, unit: 'ml', category: 'Épicerie salée' },
      { name: 'Tomates concassées', amount: 200, unit: 'g', category: 'Épicerie salée' },
      { name: 'Riz basmati', amount: 160, unit: 'g', category: 'Épicerie salée' },
      { name: 'Oignon', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Ail', amount: 2, unit: 'gousse(s)', category: 'Fruits & Légumes' },
      { name: 'Curry en poudre', amount: 2, unit: 'c. à c.', category: 'Épicerie salée' },
      { name: 'Coriandre fraîche', amount: null, unit: '', category: 'Fruits & Légumes', optional: true },
    ],
  },
  {
    title: 'Gnocchis poêlés, pesto rosso, burrata & roquette',
    description: 'Prêt en 15 minutes chrono pour les soirs de semaine sans prise de tête.',
    category: 'Rapide',
    emoji: '🧀',
    base_servings: 2,
    prep_minutes: 5,
    cook_minutes: 10,
    steps: [
      'Faire dorer les gnocchis à la poêle dans un filet d’huile d’olive pendant 6 à 8 min.',
      'Ajouter les tomates cerises coupées en deux 2 minutes avant la fin de la cuisson.',
      'Hors du feu, mélanger avec le pesto rosso.',
      'Servir sur un lit de roquette avec la burrata déchirée par-dessus et quelques pignons.',
    ],
    ingredients: [
      { name: 'Gnocchis à poêler', amount: 350, unit: 'g', category: 'Frais & Crèmerie' },
      { name: 'Pesto rosso', amount: 90, unit: 'g', category: 'Épicerie salée' },
      { name: 'Burrata', amount: 1, unit: '', category: 'Frais & Crèmerie' },
      { name: 'Tomates cerises', amount: 200, unit: 'g', category: 'Fruits & Légumes' },
      { name: 'Roquette', amount: 60, unit: 'g', category: 'Fruits & Légumes' },
      { name: 'Pignons de pin', amount: 20, unit: 'g', category: 'Épicerie salée', optional: true },
    ],
  },
  {
    title: 'Saumon rôti miel-citron & légumes au four',
    description: 'Tout cuit sur la même plaque au four : peu de vaisselle et résultat ultra savoureux.',
    category: 'Four & Gratin',
    emoji: '🐟',
    base_servings: 2,
    prep_minutes: 12,
    cook_minutes: 25,
    steps: [
      'Préchauffer le four à 200°C. Couper pommes de terre, carottes et courgettes en dés réguliers.',
      'Mélanger les légumes avec huile d’olive, sel, poivre et herbes de Provence, puis enfourner 15 min.',
      'Déposer les pavés de saumon sur la plaque, badigeonner d’un mélange miel + jus de citron + ail.',
      'Poursuivre la cuisson 10 à 12 min jusqu’à ce que le saumon soit tendre et doré.',
    ],
    ingredients: [
      { name: 'Pavés de saumon', amount: 2, unit: '', category: 'Viande & Poisson' },
      { name: 'Pommes de terre', amount: 350, unit: 'g', category: 'Fruits & Légumes' },
      { name: 'Courgette', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Carottes', amount: 2, unit: '', category: 'Fruits & Légumes' },
      { name: 'Citron', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Miel liquide', amount: 1.5, unit: 'c. à s.', category: 'Épicerie sucrée' },
      { name: 'Huile d’olive', amount: 2, unit: 'c. à s.', category: 'Épicerie salée' },
    ],
  },
  {
    title: 'Poulet teriyaki, brocolis & nouilles sautées',
    description: 'Style wok maison, équilibré et plein de goût en 25 minutes.',
    category: 'Rapide',
    emoji: '🍜',
    base_servings: 2,
    prep_minutes: 10,
    cook_minutes: 15,
    steps: [
      'Cuire les nouilles selon le paquet et blanchir les fleurettes de brocoli 4 min à l’eau bouillante.',
      'Mélanger dans un bol : sauce soja, miel, ail haché et un trait d’eau.',
      'Faire sauter les dés de poulet à feu vif dans un wok ou une grande poêle.',
      'Ajouter les brocolis, les nouilles égouttées et la sauce. Faire caraméliser 2 min et parsemer de sésame.',
    ],
    ingredients: [
      { name: 'Filets de poulet', amount: 280, unit: 'g', category: 'Viande & Poisson' },
      { name: 'Nouilles udon ou asiatiques', amount: 200, unit: 'g', category: 'Épicerie salée' },
      { name: 'Brocoli', amount: 250, unit: 'g', category: 'Fruits & Légumes' },
      { name: 'Sauce soja', amount: 4, unit: 'c. à s.', category: 'Épicerie salée' },
      { name: 'Miel liquide', amount: 1.5, unit: 'c. à s.', category: 'Épicerie sucrée' },
      { name: 'Ail', amount: 2, unit: 'gousse(s)', category: 'Fruits & Légumes' },
      { name: 'Graines de sésame', amount: 1, unit: 'c. à s.', category: 'Épicerie salée', optional: true },
    ],
  },
  {
    title: 'Risotto crémeux aux champignons & parmesan',
    description: 'Onctueux et parfumé, parfait pour un dîner cocooning.',
    category: 'Pâtes & Riz',
    emoji: '🍄',
    base_servings: 2,
    prep_minutes: 10,
    cook_minutes: 25,
    steps: [
      'Faire revenir les champignons émincés dans une noisette de beurre et réserver.',
      'Dans la même casserole, faire suer l’échalote, ajouter le riz arborio et le nacrer 2 min.',
      'Déglacer au vin blanc puis ajouter le bouillon chaud louche par louche pendant ~18 min en remuant.',
      'Hors du feu, incorporer les champignons, le parmesan râpé et une noix de beurre.',
    ],
    ingredients: [
      { name: 'Riz arborio (risotto)', amount: 180, unit: 'g', category: 'Épicerie salée' },
      { name: 'Champignons de Paris', amount: 250, unit: 'g', category: 'Fruits & Légumes' },
      { name: 'Échalote', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Vin blanc sec', amount: 10, unit: 'cl', category: 'Boissons' },
      { name: 'Bouillon de légumes (cube)', amount: 1, unit: '', category: 'Épicerie salée' },
      { name: 'Parmesan râpé', amount: 60, unit: 'g', category: 'Frais & Crèmerie' },
      { name: 'Beurre', amount: 25, unit: 'g', category: 'Frais & Crèmerie' },
    ],
  },
  {
    title: 'Quiche lorraine maison & salade verte',
    description: 'Idéale chaude le soir et excellente en reste pour le déjeuner du lendemain.',
    category: 'Four & Gratin',
    emoji: '🥧',
    base_servings: 4,
    prep_minutes: 10,
    cook_minutes: 35,
    steps: [
      'Préchauffer le four à 190°C. Foncer un moule avec la pâte brisée et piquer le fond.',
      'Faire revenir rapidement les lardons à sec puis les répartir sur la pâte.',
      'Fouetter les œufs avec la crème fraîche, le lait, une pincée de muscade et du poivre.',
      'Verser l’appareil sur les lardons, parsemer d’emmental râpé et enfourner 30–35 min. Servir avec la salade.',
    ],
    ingredients: [
      { name: 'Pâte brisée', amount: 1, unit: '', category: 'Frais & Crèmerie' },
      { name: 'Lardons fumés', amount: 200, unit: 'g', category: 'Frais & Crèmerie' },
      { name: 'Œufs', amount: 3, unit: '', category: 'Frais & Crèmerie' },
      { name: 'Crème fraîche épaisse', amount: 20, unit: 'cl', category: 'Frais & Crèmerie' },
      { name: 'Lait', amount: 15, unit: 'cl', category: 'Frais & Crèmerie' },
      { name: 'Emmental râpé', amount: 80, unit: 'g', category: 'Frais & Crèmerie' },
      { name: 'Salade verte', amount: 1, unit: '', category: 'Fruits & Légumes' },
    ],
  },
  {
    title: 'Poke bowl saumon, avocat & riz vinaigré',
    description: 'Frais, coloré et prêt rapidement avec des ingrédients simples.',
    category: 'Salade & Bowl',
    emoji: '🥑',
    base_servings: 2,
    prep_minutes: 15,
    cook_minutes: 12,
    steps: [
      'Cuire le riz, laisser tiédir puis assaisonner avec un trait de vinaigre de riz.',
      'Couper le saumon en cubes, l’avocat en tranches, le concombre en rondelles et râper la carotte.',
      'Dresser le riz dans deux grands bols puis disposer harmonieusement tous les toppings.',
      'Arroser de sauce soja et parsemer de graines de sésame.',
    ],
    ingredients: [
      { name: 'Riz rond ou basmati', amount: 160, unit: 'g', category: 'Épicerie salée' },
      { name: 'Saumon frais ou fumé', amount: 220, unit: 'g', category: 'Viande & Poisson' },
      { name: 'Avocat', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Concombre', amount: 0.5, unit: '', category: 'Fruits & Légumes' },
      { name: 'Carotte', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Edamame ou fèves surgelées', amount: 100, unit: 'g', category: 'Surgelés' },
      { name: 'Sauce soja', amount: 2, unit: 'c. à s.', category: 'Épicerie salée' },
      { name: 'Vinaigre de riz', amount: 1, unit: 'c. à s.', category: 'Épicerie salée' },
    ],
  },
  {
    title: 'Chili sin carne aux haricots rouges & riz',
    description: 'Végétarien, rassasiant, économique et encore meilleur réchauffé le lendemain.',
    category: 'Végétarien',
    emoji: '🌶️',
    base_servings: 2,
    prep_minutes: 10,
    cook_minutes: 25,
    steps: [
      'Émincer oignon, ail et poivron rouge puis les faire revenir dans un filet d’huile d’olive.',
      'Ajouter cumin et paprika fumé, puis verser les tomates concassées, les haricots rouges rincés et le maïs.',
      'Laisser mijoter 20 min à feu doux en remuant de temps en temps.',
      'Servir avec le riz cuit et éventuellement un peu d’avocat ou de fromage râpé.',
    ],
    ingredients: [
      { name: 'Haricots rouges en boîte', amount: 250, unit: 'g', category: 'Épicerie salée' },
      { name: 'Maïs en boîte', amount: 140, unit: 'g', category: 'Épicerie salée' },
      { name: 'Tomates concassées', amount: 400, unit: 'g', category: 'Épicerie salée' },
      { name: 'Poivron rouge', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Oignon', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Ail', amount: 2, unit: 'gousse(s)', category: 'Fruits & Légumes' },
      { name: 'Riz', amount: 150, unit: 'g', category: 'Épicerie salée' },
      { name: 'Cumin & paprika', amount: 2, unit: 'c. à c.', category: 'Épicerie salée' },
    ],
  },
  {
    title: 'Wraps poulet grillé, avocat & fromage frais',
    description: 'Idéal le midi ou un soir léger, prêts en 15 minutes.',
    category: 'Rapide',
    emoji: '🌯',
    base_servings: 2,
    prep_minutes: 10,
    cook_minutes: 6,
    steps: [
      'Poêler les aiguillettes de poulet avec un peu de paprika, sel et poivre.',
      'Couper l’avocat et la tomate en lamelles, arroser l’avocat d’un filet de citron vert.',
      'Tartiner les tortillas de fromage frais, garnir de salade, tomate, avocat et poulet chaud.',
      'Rouler bien serré et couper en deux en biais.',
    ],
    ingredients: [
      { name: 'Tortillas / Wraps', amount: 4, unit: '', category: 'Boulangerie' },
      { name: 'Aiguillettes de poulet', amount: 250, unit: 'g', category: 'Viande & Poisson' },
      { name: 'Avocat', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Tomate', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Salade (mâche ou laitue)', amount: 50, unit: 'g', category: 'Fruits & Légumes' },
      { name: 'Fromage frais (type St Môret)', amount: 80, unit: 'g', category: 'Frais & Crèmerie' },
      { name: 'Citron vert', amount: 0.5, unit: '', category: 'Fruits & Légumes' },
    ],
  },
  {
    title: 'Shakshuka aux œufs, poivrons & feta',
    description: 'Poêlée méditerranéenne ultra savoureuse à saucer avec du bon pain frais.',
    category: 'Végétarien',
    emoji: '🍳',
    base_servings: 2,
    prep_minutes: 10,
    cook_minutes: 20,
    steps: [
      'Faire revenir l’oignon, l’ail et le poivron en lamelles 8 min dans l’huile d’olive.',
      'Ajouter les tomates concassées et le cumin, laisser compoter 10 min.',
      'Creuser des petits puits dans la sauce, y casser les œufs, émietter la feta et couvrir 5 min jusqu’à ce que le blanc prenne.',
      'Servir directement dans la poêle avec du pain grillé.',
    ],
    ingredients: [
      { name: 'Œufs', amount: 4, unit: '', category: 'Frais & Crèmerie' },
      { name: 'Tomates concassées', amount: 400, unit: 'g', category: 'Épicerie salée' },
      { name: 'Poivron rouge', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Oignon', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Feta', amount: 100, unit: 'g', category: 'Frais & Crèmerie' },
      { name: 'Baguette ou pain de campagne', amount: 1, unit: '', category: 'Boulangerie' },
      { name: 'Ail', amount: 2, unit: 'gousse(s)', category: 'Fruits & Légumes' },
    ],
  },
  {
    title: 'Gratin de pâtes jambon-comté',
    description: 'Le plat réconfortant par excellence, doré et croustillant sur le dessus.',
    category: 'Four & Gratin',
    emoji: '🫕',
    base_servings: 2,
    prep_minutes: 10,
    cook_minutes: 25,
    steps: [
      'Préchauffer le four à 200°C et cuire les pâtes 2 min de moins que le temps indiqué.',
      'Mélanger les pâtes égouttées avec le jambon coupé en dés, la crème fraîche, le lait et la moitié du comté.',
      'Verser dans un plat à gratin, recouvrir du reste de comté râpé et d’une pincée de muscade.',
      'Enfourner 18–20 min jusqu’à obtenir une belle croûte dorée.',
    ],
    ingredients: [
      { name: 'Coquillettes ou penne', amount: 220, unit: 'g', category: 'Épicerie salée' },
      { name: 'Jambon blanc', amount: 3, unit: 'tranche(s)', category: 'Frais & Crèmerie' },
      { name: 'Comté râpé', amount: 100, unit: 'g', category: 'Frais & Crèmerie' },
      { name: 'Crème fraîche liquide', amount: 20, unit: 'cl', category: 'Frais & Crèmerie' },
      { name: 'Lait', amount: 10, unit: 'cl', category: 'Frais & Crèmerie' },
      { name: 'Beurre', amount: 15, unit: 'g', category: 'Frais & Crèmerie' },
    ],
  },
  {
    title: 'Velouté de butternut rôti, chèvre & noisettes',
    description: 'Doux, velouté et parfait pour les soirées fraîches.',
    category: 'Soupe',
    emoji: '🥣',
    base_servings: 2,
    prep_minutes: 12,
    cook_minutes: 25,
    steps: [
      'Éplucher et couper la courge butternut en cubes, émincer l’oignon.',
      'Faire revenir l’oignon 3 min, ajouter la butternut et couvrir d’eau avec le bouillon de légumes.',
      'Laisser cuire 20 min jusqu’à ce que la courge soit tendre, puis mixer finement avec la crème.',
      'Servir avec du chèvre frais émietté et quelques noisettes concassées.',
    ],
    ingredients: [
      { name: 'Courge butternut', amount: 600, unit: 'g', category: 'Fruits & Légumes' },
      { name: 'Oignon', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Bouillon de légumes (cube)', amount: 1, unit: '', category: 'Épicerie salée' },
      { name: 'Crème fraîche', amount: 5, unit: 'cl', category: 'Frais & Crèmerie' },
      { name: 'Fromage de chèvre frais', amount: 80, unit: 'g', category: 'Frais & Crèmerie' },
      { name: 'Noisettes', amount: 25, unit: 'g', category: 'Épicerie sucrée', optional: true },
    ],
  },
  {
    title: 'Salade César maison au poulet grillé',
    description: 'Croquante, fraîche et gourmande avec sa sauce yaourt-parmesan.',
    category: 'Salade & Bowl',
    emoji: '🥗',
    base_servings: 2,
    prep_minutes: 12,
    cook_minutes: 10,
    steps: [
      'Cuire les œufs 9 min (œufs durs) et faire dorer les filets de poulet à la poêle, puis les trancher.',
      'Préparer la sauce en mélangeant yaourt grec, jus de citron, moutarde, filet d’huile d’olive et parmesan.',
      'Laver et couper la laitue romaine, ajouter tomates cerises, croûtons, poulet et copeaux de parmesan.',
      'Napper de sauce au moment de servir.',
    ],
    ingredients: [
      { name: 'Laitue romaine', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Filets de poulet', amount: 250, unit: 'g', category: 'Viande & Poisson' },
      { name: 'Parmesan', amount: 50, unit: 'g', category: 'Frais & Crèmerie' },
      { name: 'Œufs', amount: 2, unit: '', category: 'Frais & Crèmerie' },
      { name: 'Tomates cerises', amount: 150, unit: 'g', category: 'Fruits & Légumes' },
      { name: 'Croûtons ou pain rassis', amount: 60, unit: 'g', category: 'Boulangerie' },
      { name: 'Yaourt grec', amount: 1, unit: '', category: 'Frais & Crèmerie' },
      { name: 'Citron', amount: 0.5, unit: '', category: 'Fruits & Légumes' },
    ],
  },
  {
    title: 'Bœuf sauté aux légumes croquants & riz',
    description: 'Un plat complet du soir plein de saveurs, prêt en 25 minutes.',
    category: 'Plat',
    emoji: '🥩',
    base_servings: 2,
    prep_minutes: 12,
    cook_minutes: 15,
    steps: [
      'Cuire le riz. Couper le bœuf en fines lamelles et émincer carotte, poivron et oignon.',
      'Faire sauter les légumes 5 min à feu vif dans une poêle huilée et réserver.',
      'Saisir les lamelles de bœuf 2–3 min à feu très vif avec l’ail.',
      'Remettre les légumes, déglacer à la sauce soja et servir aussitôt avec le riz.',
    ],
    ingredients: [
      { name: 'Bœuf à poêler (rumsteck ou bavette)', amount: 280, unit: 'g', category: 'Viande & Poisson' },
      { name: 'Poivron', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Carotte', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Oignon', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Ail', amount: 2, unit: 'gousse(s)', category: 'Fruits & Légumes' },
      { name: 'Riz basmati', amount: 160, unit: 'g', category: 'Épicerie salée' },
      { name: 'Sauce soja', amount: 3, unit: 'c. à s.', category: 'Épicerie salée' },
    ],
  },
  {
    title: 'Crêpes faciles du week-end',
    description: 'Pâte légère et inratable pour le goûter ou le brunch.',
    category: 'Dessert',
    emoji: '🥞',
    base_servings: 2,
    prep_minutes: 10,
    cook_minutes: 15,
    steps: [
      'Mélanger farine, sucre et sucre vanillé dans un saladier. Faire un puits et ajouter les œufs.',
      'Incorporer le lait progressivement en fouettant pour éviter les grumeaux, puis le beurre fondu.',
      'Laisser reposer 15–30 min si possible.',
      'Cuire les crêpes dans une poêle chaude légèrement beurrée 1 min de chaque côté.',
    ],
    ingredients: [
      { name: 'Farine de blé', amount: 150, unit: 'g', category: 'Épicerie salée' },
      { name: 'Œufs', amount: 2, unit: '', category: 'Frais & Crèmerie' },
      { name: 'Lait', amount: 30, unit: 'cl', category: 'Frais & Crèmerie' },
      { name: 'Beurre', amount: 25, unit: 'g', category: 'Frais & Crèmerie' },
      { name: 'Sucre en poudre', amount: 2, unit: 'c. à s.', category: 'Épicerie sucrée' },
      { name: 'Sucre vanillé', amount: 1, unit: 'sachet(s)', category: 'Épicerie sucrée', optional: true },
    ],
  },
];

export function seedRecipesIfEmpty(db: Database.Database): void {
  const count = (db.prepare('SELECT COUNT(*) as c FROM recipes').get() as { c: number }).c;
  if (count > 0) return;

  const nowIso = new Date().toISOString();
  const insertRecipe = db.prepare(`
    INSERT INTO recipes (
      title, description, category, emoji, base_servings,
      prep_minutes, cook_minutes, steps, is_favorite, in_menu, menu_servings,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)
  `);

  const insertIng = db.prepare(`
    INSERT INTO recipe_ingredients (
      recipe_id, name, amount, unit, category, optional, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const tx = db.transaction(() => {
    for (const r of SEED_RECIPES) {
      const info = insertRecipe.run(
        r.title,
        r.description,
        r.category,
        r.emoji,
        r.base_servings,
        r.prep_minutes,
        r.cook_minutes,
        r.steps.join('\n'),
        r.base_servings,
        nowIso,
        nowIso
      );
      const recipeId = Number(info.lastInsertRowid);
      r.ingredients.forEach((ing, idx) => {
        insertIng.run(
          recipeId,
          ing.name,
          ing.amount,
          ing.unit,
          ing.category,
          ing.optional ? 1 : 0,
          idx
        );
      });
    }
  });
  tx();
}

const THERMOMIX_STARTER_RECIPES: SeedRecipe[] = [
  {
    title: 'Velouté express de courgettes au fromage frais (Thermomix)',
    description: 'Ultra onctueux et prêt sans surveillance grâce au bol du Thermomix.',
    category: 'Soupe',
    emoji: '🥒',
    base_servings: 2,
    prep_minutes: 5,
    cook_minutes: 18,
    is_thermomix: true,
    utensils: 'Bol Thermomix, Gobelet doseur',
    steps: [
      'Mettre l’oignon coupé en deux et l’ail dans le bol, puis hacher 5 sec / Vit. 5. Racler les parois à la spatule.',
      'Ajouter l’huile d’olive et faire revenir 3 min / 120°C / Vit. 1 sans le gobelet doseur.',
      'Ajouter les courgettes coupées en gros morceaux, l’eau et le cube de bouillon, puis cuire 15 min / 100°C / Vit. 1.',
      'Ajouter le fromage frais, le sel et le poivre, puis mixer 1 min / Vit. 5 à 10 progressivement.',
    ],
    ingredients: [
      { name: 'Courgettes', amount: 500, unit: 'g', category: 'Fruits & Légumes' },
      { name: 'Oignon', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Ail', amount: 1, unit: 'gousse(s)', category: 'Fruits & Légumes' },
      { name: 'Fromage frais (type Kiri ou St Môret)', amount: 75, unit: 'g', category: 'Frais & Crèmerie' },
      { name: 'Bouillon de légumes (cube)', amount: 1, unit: '', category: 'Épicerie salée' },
      { name: 'Huile d’olive', amount: 1, unit: 'c. à s.', category: 'Épicerie salée' },
    ],
  },
  {
    title: 'Risotto crémeux aux champignons au Thermomix',
    description: 'Zéro besoin de remuer : le Sens inverse du Thermomix gère tout.',
    category: 'Pâtes & Riz',
    emoji: '🍄',
    base_servings: 2,
    prep_minutes: 8,
    cook_minutes: 20,
    is_thermomix: true,
    utensils: 'Bol Thermomix, Panier cuisson (sur le couvercle)',
    steps: [
      'Mettre l’échalote coupée en deux dans le bol et hacher 5 sec / Vit. 5. Racler les parois.',
      'Ajouter le beurre et les champignons émincés, puis faire revenir 4 min / 120°C / Sens inverse / Vit. mijotage.',
      'Ajouter le riz arborio et le vin blanc, puis cuire 2 min / 100°C / Sens inverse / Vit. 1 sans le gobelet doseur.',
      'Verser l’eau chaude et le bouillon de légumes, poser le panier cuisson sur le couvercle et cuire 14 min / 100°C / Sens inverse / Vit. 1.',
      'Laisser reposer 2 min dans le bol avec le parmesan râpé, mélanger délicatement à la spatule et servir.',
    ],
    ingredients: [
      { name: 'Riz arborio (risotto)', amount: 180, unit: 'g', category: 'Épicerie salée' },
      { name: 'Champignons de Paris', amount: 220, unit: 'g', category: 'Fruits & Légumes' },
      { name: 'Échalote', amount: 1, unit: '', category: 'Fruits & Légumes' },
      { name: 'Vin blanc sec', amount: 8, unit: 'cl', category: 'Boissons' },
      { name: 'Bouillon de légumes (cube)', amount: 1, unit: '', category: 'Épicerie salée' },
      { name: 'Parmesan râpé', amount: 50, unit: 'g', category: 'Frais & Crèmerie' },
      { name: 'Beurre', amount: 20, unit: 'g', category: 'Frais & Crèmerie' },
    ],
  },
  {
    title: 'Pâte à pizza express au Thermomix',
    description: 'Une pâte souple et aérée pétrie en 2 minutes top chrono.',
    category: 'Rapide',
    emoji: '🍕',
    base_servings: 2,
    prep_minutes: 5,
    cook_minutes: 15,
    is_thermomix: true,
    utensils: 'Bol Thermomix, Mode Pétrin',
    steps: [
      'Mettre l’eau tiède, la levure boulangère et une pincée de sucre dans le bol, puis chauffer 2 min / 37°C / Vit. 2.',
      'Ajouter la farine, l’huile d’olive et le sel, puis lancer 2 min / Mode Pétrin.',
      'Laisser pousser la pâte dans un saladier couvert 45 min à 1 h dans un endroit tiède avant d’étaler et garnir.',
    ],
    ingredients: [
      { name: 'Farine de blé (T55 ou T45)', amount: 250, unit: 'g', category: 'Épicerie salée' },
      { name: 'Levure boulangère sèche', amount: 1, unit: 'sachet(s)', category: 'Épicerie salée' },
      { name: 'Huile d’olive', amount: 2, unit: 'c. à s.', category: 'Épicerie salée' },
    ],
  },
];

export function seedThermomixRecipesIfEmpty(db: Database.Database): void {
  const count = (
    db.prepare('SELECT COUNT(*) as c FROM recipes WHERE is_thermomix = 1').get() as { c: number }
  ).c;
  if (count > 0) return;

  const nowIso = new Date().toISOString();
  const insertRecipe = db.prepare(`
    INSERT INTO recipes (
      title, description, category, emoji, base_servings,
      prep_minutes, cook_minutes, steps, is_favorite, in_menu, menu_servings,
      is_thermomix, source, utensils, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 1, 'manual', ?, ?, ?)
  `);
  const insertIng = db.prepare(`
    INSERT INTO recipe_ingredients (
      recipe_id, name, amount, unit, category, optional, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const tx = db.transaction(() => {
    for (const r of THERMOMIX_STARTER_RECIPES) {
      const info = insertRecipe.run(
        r.title,
        r.description,
        r.category,
        r.emoji,
        r.base_servings,
        r.prep_minutes,
        r.cook_minutes,
        r.steps.join('\n'),
        r.base_servings,
        r.utensils || '',
        nowIso,
        nowIso
      );
      const recipeId = Number(info.lastInsertRowid);
      r.ingredients.forEach((ing, idx) => {
        insertIng.run(
          recipeId,
          ing.name,
          ing.amount,
          ing.unit,
          ing.category,
          ing.optional ? 1 : 0,
          idx
        );
      });
    }
  });
  tx();
}
