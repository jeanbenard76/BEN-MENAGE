import { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ChefHat,
  Clock,
  Copy,
  ExternalLink,
  Heart,
  Link2,
  Minus,
  Pencil,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type { MenuEntry, Recipe, RecipeIngredient, ShoppingList, StockItem } from '../types';
import { CATEGORY_EMOJI } from '../utils/categories';
import {
  formatScaledQuantity,
  RECIPE_CATEGORIES,
  scaleAmount,
} from '../utils/recipes';
import { RecipeModal } from '../components/RecipeModal';
import { RecipeShoppingModal, type ShoppingRecipeEntry } from '../components/RecipeShoppingModal';
import { ThermomixStepText } from '../components/ThermomixStepText';
import { copyTextSafe, getLocalTodayDateStr, useModalBehavior, useWakeLock } from '../utils/ui';
import { ThermomixHubModal } from '../components/ThermomixHubModal';

const MENU_DAY_OPTIONS = ['', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'] as const;

interface RecipesPageProps {
  recipes: Recipe[];
  menuEntries: MenuEntry[];
  defaultServings: number;
  shoppingLists: ShoppingList[];
  stocks: StockItem[];
  onRefresh: () => Promise<void>;
  onDefaultServingsChange: (servings: number) => Promise<void>;
  onGoToShopping: () => void;
  onGoToSettings: () => void;
  onToast: (msg: string) => void;
}

export function RecipesPage({
  recipes,
  menuEntries,
  defaultServings,
  shoppingLists,
  stocks,
  onRefresh,
  onDefaultServingsChange,
  onGoToShopping,
  onGoToSettings,
  onToast,
}: RecipesPageProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Detail viewer modal state (derived by ID so menu/share updates reflect live)
  const [viewingRecipeId, setViewingRecipeId] = useState<number | null>(null);
  const viewingRecipe = useMemo(
    () => (viewingRecipeId !== null ? recipes.find((r) => r.id === viewingRecipeId) ?? null : null),
    [recipes, viewingRecipeId]
  );
  const [viewServings, setViewServings] = useState<number>(defaultServings);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [planDay, setPlanDay] = useState<string>(getLocalTodayDateStr());
  const [planningCookidoo, setPlanningCookidoo] = useState(false);

  // Cooking Mode state (ingredient & step check-off + screen wake lock)
  const [checkedIngs, setCheckedIngs] = useState<Record<number, boolean>>({});
  const [checkedSteps, setCheckedSteps] = useState<Record<number, boolean>>({});
  const wakeLock = useWakeLock();
  useModalBehavior(() => {
    setViewingRecipeId(null);
    void wakeLock.release();
  }, viewingRecipe !== null);

  // Create / Edit modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null>(null);

  // Thermomix / Cookidoo Hub modal
  const [thermomixHubOpen, setThermomixHubOpen] = useState(false);

  // Shopping generator modal state
  const [shoppingEntries, setShoppingEntries] = useState<ShoppingRecipeEntry[] | null>(null);
  const [shoppingFromMenu, setShoppingFromMenu] = useState(false);

  const recipeById = useMemo(() => {
    const map = new Map<number, Recipe>();
    for (const r of recipes) map.set(r.id, r);
    return map;
  }, [recipes]);

  const resolvedMenuEntries = useMemo(() => {
    const out: Array<{ entry: MenuEntry; recipe: Recipe }> = [];
    for (const entry of menuEntries) {
      const recipe = recipeById.get(entry.recipe_id);
      if (recipe) out.push({ entry, recipe });
    }
    return out;
  }, [menuEntries, recipeById]);

  const menuByRecipeId = useMemo(() => {
    const map = new Map<number, MenuEntry[]>();
    for (const entry of menuEntries) {
      const list = map.get(entry.recipe_id) || [];
      list.push(entry);
      map.set(entry.recipe_id, list);
    }
    return map;
  }, [menuEntries]);

  const filteredRecipes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recipes.filter((r) => {
      if (categoryFilter === 'favorites' && !r.is_favorite) return false;
      if (categoryFilter === 'thermomix' && !r.is_thermomix) return false;
      if (
        categoryFilter !== 'all' &&
        categoryFilter !== 'favorites' &&
        categoryFilter !== 'thermomix' &&
        r.category !== categoryFilter
      )
        return false;
      if (q) {
        const ingText = r.ingredients.map((i) => i.name).join(' ');
        const hay = `${r.title} ${r.description} ${r.category} ${r.utensils} ${ingText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [recipes, search, categoryFilter]);

  function openDetail(recipe: Recipe, initialServings?: number) {
    setViewingRecipeId(recipe.id);
    const firstMenu = menuByRecipeId.get(recipe.id)?.[0];
    setViewServings(initialServings ?? firstMenu?.servings ?? defaultServings);
    setShareUrl(
      recipe.share_token ? `${window.location.origin}/r/${recipe.share_token}` : null
    );
    setCheckedIngs({});
    setCheckedSteps({});
  }

  async function handleGenerateShareLink(recipe: Recipe) {
    setSharingBusy(true);
    try {
      const res = await api.shareRecipe(recipe.id);
      setShareUrl(res.share_url);
      await copyTextSafe(res.share_url);
      onToast('Lien JSON-LD Cookidoo copié ! Colle-le dans Cookidoo > Mes créations > Importer.');
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur génération lien');
    } finally {
      setSharingBusy(false);
    }
  }

  async function handleRevokeShareLink(recipe: Recipe) {
    setSharingBusy(true);
    try {
      await api.unshareRecipe(recipe.id);
      setShareUrl(null);
      onToast('Lien de partage désactivé.');
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setSharingBusy(false);
    }
  }

  async function handlePlanOnCookidoo(recipe: Recipe) {
    if (!recipe.external_id) return;
    setPlanningCookidoo(true);
    try {
      await api.planCookidooRecipe(recipe.external_id, planDay);
      onToast(`« ${recipe.title} » ajoutée à « Ma semaine » Cookidoo (${planDay}) !`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Impossible de planifier dans Cookidoo');
    } finally {
      setPlanningCookidoo(false);
    }
  }

  async function handleToggleFavorite(recipe: Recipe) {
    try {
      await api.updateRecipe(recipe.id, { is_favorite: !recipe.is_favorite });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleAddToMenu(recipe: Recipe, servings = defaultServings, dayLabel = '') {
    try {
      await api.addMenuEntry({ recipe_id: recipe.id, servings, day_label: dayLabel });
      await onRefresh();
      onToast(`« ${recipe.title} » ajoutée au menu (${servings} pers.)`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleUpdateMenuEntry(
    entry: MenuEntry,
    patch: { servings?: number; day_label?: string }
  ) {
    try {
      await api.updateMenuEntry(entry.id, patch);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleRemoveMenuEntry(entryId: number, recipeTitle?: string) {
    try {
      await api.deleteMenuEntry(entryId);
      await onRefresh();
      if (recipeTitle) {
        onToast(`Une occurrence de « ${recipeTitle} » retirée du menu.`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleClearMenu() {
    try {
      await api.clearRecipeMenu();
      await onRefresh();
      onToast('Sélection de menu vidée.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleSaveRecipe(
    payload: {
      title: string;
      description: string;
      category: string;
      emoji: string;
      base_servings: number;
      prep_minutes: number;
      cook_minutes: number;
      steps: string;
      is_thermomix: boolean;
      utensils: string;
      source_url: string;
      ingredients: Array<Omit<RecipeIngredient, 'id' | 'recipe_id' | 'sort_order'>>;
    },
    existingId?: number
  ) {
    if (existingId) {
      await api.updateRecipe(existingId, payload);
      onToast('Recette mise à jour !');
    } else {
      await api.createRecipe(payload);
      onToast('Nouvelle recette ajoutée !');
    }
    await onRefresh();
  }

  async function handleDeleteRecipe(id: number) {
    await api.deleteRecipe(id);
    if (viewingRecipe?.id === id) setViewingRecipeId(null);
    onToast('Recette supprimée.');
    await onRefresh();
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header + Global person count selector — compact on mobile */}
      <div className="space-y-2.5 sm:space-y-0 sm:flex sm:flex-wrap sm:items-end sm:justify-between sm:gap-4">
        <div className="flex items-center justify-between gap-2 sm:block">
          <div>
            <h1 className="hidden lg:block font-serif-display text-3xl font-bold text-[#1F2421]">
              Recettes &amp; Menus
            </h1>
            <p className="text-xs sm:text-sm text-[#5D6660] lg:mt-0.5">
              <strong>{recipes.length}</strong> recettes · ajuste les convives &amp; génère tes courses
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingRecipe(null);
              setEditorOpen(true);
            }}
            className="sm:hidden shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#3D7A5E] text-white text-xs font-semibold shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Recette
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Global default servings stepper */}
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-[#EAE4DC] shadow-[0_1px_2px_rgba(31,36,33,0.03)]">
            <Users className="w-4 h-4 text-[#3D7A5E]" />
            <span className="text-xs font-medium text-[#5D6660]">Pour</span>
            <div className="inline-flex items-center gap-1 bg-[#FAF8F5] border border-[#E5DFD6] rounded-lg px-1 py-0.5">
              <button
                type="button"
                onClick={() => onDefaultServingsChange(Math.max(1, defaultServings - 1))}
                className="w-7 h-7 flex items-center justify-center text-[#4C554F] hover:text-[#1F2421] cursor-pointer"
                title="Moins de personnes"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="text-sm font-bold text-[#1F2421] min-w-[22px] text-center">
                {defaultServings}
              </span>
              <button
                type="button"
                onClick={() => onDefaultServingsChange(Math.min(20, defaultServings + 1))}
                className="w-7 h-7 flex items-center justify-center text-[#4C554F] hover:text-[#1F2421] cursor-pointer"
                title="Plus de personnes"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            <span className="text-xs text-[#6B746E]">pers.</span>
          </div>

          <button
            type="button"
            onClick={() => setThermomixHubOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl bg-[#E6F4EC] hover:bg-[#D4ECDF] text-[#1E593D] border border-[#BFE0CD] text-xs sm:text-sm font-semibold transition cursor-pointer"
          >
            <span>🍲</span>
            <span>Importer / TM</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingRecipe(null);
              setEditorOpen(true);
            }}
            className="hidden sm:inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Ajouter une recette
          </button>
        </div>
      </div>

      {/* Active Weekly Menu selection banner */}
      {resolvedMenuEntries.length > 0 && (
        <div className="bg-[#EEF5F1] border border-[#C6DFD1] rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#3D7A5E] text-white flex items-center justify-center">
                <ChefHat className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-serif-display text-base font-bold text-[#1F2421]">
                  Mon menu sélectionné ({resolvedMenuEntries.length} repas)
                </h2>
                <p className="text-xs text-[#3C5B4B]">
                  Tu peux planifier la même recette plusieurs fois (ex. 2 p. puis 4 p.) · les
                  quantités seront additionnées et détaillées par plat
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClearMenu}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold text-[#4C554F] hover:bg-white/70 transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Vider
              </button>
              <button
                type="button"
                onClick={() => {
                  setShoppingFromMenu(true);
                  setShoppingEntries(
                    resolvedMenuEntries.map(({ entry, recipe }) => ({
                      entryKey: entry.id,
                      recipe,
                      servings: entry.servings,
                      dayLabel: entry.day_label || undefined,
                    }))
                  );
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1F2421] hover:bg-[#3D7A5E] text-white text-xs sm:text-sm font-semibold shadow-sm transition cursor-pointer"
              >
                <ShoppingCart className="w-4 h-4" />
                Générer la liste de courses
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
            {resolvedMenuEntries.map(({ entry, recipe }) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 bg-white border border-[#D4E6DC] rounded-xl px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <select
                    value={entry.day_label}
                    onChange={(e) =>
                      void handleUpdateMenuEntry(entry, { day_label: e.target.value })
                    }
                    aria-label={`Jour pour ${recipe.title}`}
                    title="Jour (optionnel)"
                    className="select-compact text-[11px] font-semibold text-[#2E5F48] bg-[#EEF5F1] border border-[#CFE4D8] rounded-lg px-2 py-1 cursor-pointer focus:outline-none"
                  >
                    {MENU_DAY_OPTIONS.map((d) => (
                      <option key={d || 'none'} value={d}>
                        {d || 'Jour'}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => openDetail(recipe, entry.servings)}
                    className="font-semibold text-[#1F2421] hover:text-[#3D7A5E] cursor-pointer truncate max-w-[190px] sm:max-w-none"
                  >
                    {recipe.emoji} {recipe.title}
                  </button>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                  <span className="inline-flex items-center gap-0.5 bg-[#FAF8F5] border border-[#EAE4DC] rounded-lg p-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        void handleUpdateMenuEntry(entry, {
                          servings: Math.max(1, entry.servings - 1),
                        })
                      }
                      className="w-7 h-7 flex items-center justify-center rounded-md text-[#5D6660] hover:bg-white hover:text-[#1F2421] cursor-pointer"
                      title="Moins de personnes"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-bold text-[#1F2421] min-w-[36px] text-center">
                      {entry.servings} p.
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleUpdateMenuEntry(entry, {
                          servings: Math.min(24, entry.servings + 1),
                        })
                      }
                      className="w-7 h-7 flex items-center justify-center rounded-md text-[#5D6660] hover:bg-white hover:text-[#1F2421] cursor-pointer"
                      title="Plus de personnes"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleAddToMenu(recipe, defaultServings)}
                    className="h-8 px-2 rounded-lg bg-[#FAF8F5] border border-[#E5DFD6] text-[11px] font-bold text-[#2E5F48] hover:bg-[#EEF5F1] hover:border-[#3D7A5E] transition cursor-pointer"
                    title="Planifier cette même recette une autre fois (ex. pour un autre nombre de personnes)"
                  >
                    +1×
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRemoveMenuEntry(entry.id, recipe.title)}
                    className="w-8 h-8 flex items-center justify-center rounded-lg text-[#8A938D] hover:text-[#B93838] hover:bg-[#FDECEC] cursor-pointer"
                    title="Retirer cette occurrence du menu"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search + Category filter pills */}
      <div className="space-y-3">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-[#8A938D] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par plat ou ingrédient (ex. saumon, avocat, pâtes)..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-[#EAE4DC] text-sm focus:outline-none focus:border-[#3D7A5E]"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {[
            { id: 'all', label: `Toutes (${recipes.length})` },
            {
              id: 'thermomix',
              label: `🍲 Thermomix (${recipes.filter((r) => r.is_thermomix).length})`,
            },
            {
              id: 'favorites',
              label: `♥ Favoris (${recipes.filter((r) => r.is_favorite).length})`,
            },
            ...RECIPE_CATEGORIES.map((c) => ({ id: c, label: c })),
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`shrink-0 px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                categoryFilter === tab.id
                  ? 'bg-[#1F2421] text-white border-[#1F2421]'
                  : 'bg-white text-[#4C554F] border-[#EAE4DC] hover:border-[#3D7A5E]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Recipes Grid */}
      {filteredRecipes.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#EAE4DC] py-14 text-center">
          <ChefHat className="w-10 h-10 text-[#9DA6A0] mx-auto mb-2" />
          <p className="font-semibold text-[#1F2421]">Aucune recette trouvée</p>
          <p className="text-xs text-[#6B746E] mt-1">
            Essaie un autre mot-clé ou ajoute ta propre recette !
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredRecipes.map((recipe) => {
            const totalMin = recipe.prep_minutes + recipe.cook_minutes;
            const entriesForRecipe = menuByRecipeId.get(recipe.id) || [];
            const inMenu = entriesForRecipe.length > 0;
            const displayServings = entriesForRecipe[0]?.servings ?? defaultServings;
            const menuSummaryLabel =
              entriesForRecipe.length === 1
                ? `${entriesForRecipe[0].servings} p.`
                : `${entriesForRecipe.length}× : ${entriesForRecipe.map((e) => `${e.servings}p`).join(' + ')}`;
            return (
              <div
                key={recipe.id}
                className={`bg-white rounded-2xl border transition flex flex-col justify-between overflow-hidden ${
                  inMenu
                    ? 'border-[#3D7A5E] ring-1 ring-[#3D7A5E]/20 shadow-sm'
                    : 'border-[#EAE4DC] hover:border-[#CFC7BB]'
                }`}
              >
                <div className="p-4 sm:p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openDetail(recipe)}
                      className="flex items-start gap-3 text-left min-w-0 flex-1 cursor-pointer group"
                    >
                      {recipe.image_url ? (
                        <img
                          src={recipe.image_url}
                          alt={recipe.title}
                          className="w-12 h-12 rounded-xl object-cover shrink-0 border border-[#EAE4DC]"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC] flex items-center justify-center text-2xl shrink-0">
                          {recipe.emoji}
                        </div>
                      )}
                      <div className="min-w-0">
                        <h3 className="font-semibold text-[15px] text-[#1F2421] group-hover:text-[#3D7A5E] transition leading-snug">
                          {recipe.title}
                        </h3>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] text-[#6B746E]">
                          {recipe.is_thermomix && (
                            <span className="px-2 py-0.5 rounded-md bg-[#E6F4EC] text-[#1E593D] font-bold">
                              Thermomix
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-md bg-[#F6F3EE] font-medium text-[#4C554F]">
                            {recipe.category}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {totalMin} min
                          </span>
                          <span>· {recipe.ingredients.length} ingr.</span>
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleFavorite(recipe)}
                      title={recipe.is_favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                      className={`p-1.5 rounded-lg transition cursor-pointer ${
                        recipe.is_favorite
                          ? 'text-[#C84B4B] bg-[#FDECEC]'
                          : 'text-[#A8B0AA] hover:text-[#C84B4B] hover:bg-[#FAF8F5]'
                      }`}
                    >
                      <Heart
                        className="w-4 h-4"
                        fill={recipe.is_favorite ? 'currentColor' : 'none'}
                      />
                    </button>
                  </div>

                  {recipe.description && (
                    <p className="text-xs text-[#646D67] leading-relaxed line-clamp-2">
                      {recipe.description}
                    </p>
                  )}

                  {/* Quick preview of first 4 scaled ingredients */}
                  <div className="flex flex-wrap gap-1.5">
                    {recipe.ingredients.slice(0, 4).map((ing, idx) => {
                      const scaled = scaleAmount(
                        ing.amount,
                        recipe.base_servings,
                        displayServings,
                        ing.unit
                      );
                      const qty = formatScaledQuantity(scaled, ing.unit);
                      return (
                        <span
                          key={idx}
                          className="text-[11px] px-2 py-0.5 rounded-lg bg-[#FAF8F5] border border-[#EFEAE2] text-[#4C554F]"
                        >
                          {ing.name}
                          {qty ? ` (${qty})` : ''}
                        </span>
                      );
                    })}
                    {recipe.ingredients.length > 4 && (
                      <span className="text-[11px] px-2 py-0.5 text-[#7A837D]">
                        +{recipe.ingredients.length - 4} autres
                      </span>
                    )}
                  </div>
                </div>

                {/* Card actions */}
                <div className="px-4 py-3 bg-[#FAF8F5]/80 border-t border-[#F1ECE5] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 min-w-0">
                    {inMenu ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void handleRemoveMenuEntry(
                              entriesForRecipe[entriesForRecipe.length - 1].id,
                              recipe.title
                            )
                          }
                          title="Retirer la dernière occurrence du menu"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-[#3D7A5E] hover:bg-[#2E5F48] text-white transition cursor-pointer truncate"
                        >
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">Au menu ({menuSummaryLabel})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleAddToMenu(recipe, defaultServings)}
                          title="Ajouter une nouvelle fois au menu (pour un autre nombre de personnes)"
                          className="shrink-0 inline-flex items-center px-2 py-1.5 rounded-xl text-xs font-bold bg-white border border-[#3D7A5E]/50 text-[#2E5F48] hover:bg-[#EEF5F1] transition cursor-pointer"
                        >
                          +1×
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleAddToMenu(recipe, defaultServings)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-[#DDD6CC] text-[#1F2421] hover:border-[#3D7A5E] transition cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Au menu
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setShoppingFromMenu(false);
                        setShoppingEntries([{ recipe, servings: displayServings }]);
                      }}
                      title="Ajouter les ingrédients aux courses"
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold bg-[#EEF5F1] text-[#2E5F48] hover:bg-[#3D7A5E] hover:text-white transition cursor-pointer"
                    >
                      <ShoppingCart className="w-3.5 h-3.5" />
                      Courses
                    </button>
                    <button
                      type="button"
                      onClick={() => openDetail(recipe)}
                      className="hidden sm:inline-flex px-2.5 py-2 rounded-xl text-xs font-medium text-[#5D6660] hover:text-[#1F2421] hover:bg-[#EAE4DC]/60 transition cursor-pointer"
                    >
                      Voir
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Recipe Detail Modal */}
      {viewingRecipe && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => {
            setViewingRecipeId(null);
            void wakeLock.release();
          }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-2xl border border-[#EAE4DC] shadow-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-[#F1ECE5] flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-[#FAF8F5] border border-[#EAE4DC] flex items-center justify-center text-2xl shrink-0">
                  {viewingRecipe.emoji}
                </div>
                <div className="min-w-0">
                  <h2 className="font-serif-display text-xl font-bold text-[#1F2421] leading-snug">
                    {viewingRecipe.title}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B746E] mt-0.5">
                    <span>{viewingRecipe.category}</span>
                    <span>•</span>
                    <span>Prépa {viewingRecipe.prep_minutes} min</span>
                    <span>•</span>
                    <span>Cuisson {viewingRecipe.cook_minutes} min</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {wakeLock.supported && (
                  <button
                    type="button"
                    onClick={() => void wakeLock.toggle()}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition cursor-pointer ${
                      wakeLock.active
                        ? 'bg-[#FFF5E2] border-[#D4942A] text-[#8E5B0E]'
                        : 'bg-[#FAF8F5] border-[#EAE4DC] text-[#5D6660] hover:border-[#3D7A5E]'
                    }`}
                    title="Mode cuisine : empêche l’écran de s’éteindre"
                  >
                    {wakeLock.active ? '☀️ Écran actif' : '☀️ Cuisine'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const target = viewingRecipe;
                    void wakeLock.release();
                    setViewingRecipeId(null);
                    setEditingRecipe(target);
                    setEditorOpen(true);
                  }}
                  aria-label="Modifier la recette"
                  className="p-2 rounded-xl text-[#5D6660] hover:bg-[#F5F2EC] cursor-pointer"
                  title="Modifier la recette"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewingRecipeId(null);
                    void wakeLock.release();
                  }}
                  aria-label="Fermer"
                  className="p-2 rounded-xl text-[#5D6660] hover:bg-[#F5F2EC] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              {(viewingRecipe.is_thermomix || viewingRecipe.utensils || viewingRecipe.source_url) && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {viewingRecipe.is_thermomix && (
                    <span className="px-2.5 py-1 rounded-full bg-[#E6F4EC] border border-[#BFE0CD] text-[#1E593D] font-bold">
                      🍲 Compatible Thermomix
                    </span>
                  )}
                  {viewingRecipe.utensils && (
                    <span className="px-2.5 py-1 rounded-full bg-[#FAF8F5] border border-[#EAE4DC] text-[#4C554F]">
                      Accessoires : {viewingRecipe.utensils}
                    </span>
                  )}
                  {viewingRecipe.source_url && (
                    <a
                      href={viewingRecipe.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FAF8F5] border border-[#EAE4DC] text-[#3D7A5E] font-semibold hover:border-[#3D7A5E]"
                    >
                      Source originale
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}

              {viewingRecipe.description && (
                <p className="text-sm text-[#4C554F] leading-relaxed">
                  {viewingRecipe.description}
                </p>
              )}

              {/* Live servings stepper */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#FAF8F5] border border-[#EAE4DC]">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#1F2421]">
                  <Users className="w-4 h-4 text-[#3D7A5E]" />
                  Adapter les quantités pour :
                </div>
                <div className="inline-flex items-center gap-2 bg-white border border-[#DDD6CC] rounded-xl px-2 py-1">
                  <button
                    type="button"
                    onClick={() => setViewServings((s) => Math.max(1, s - 1))}
                    className="p-1 rounded-lg hover:bg-[#F5F2EC] text-[#1F2421] cursor-pointer"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="text-sm font-bold text-[#1F2421] min-w-[72px] text-center">
                    {viewServings} pers.
                  </span>
                  <button
                    type="button"
                    onClick={() => setViewServings((s) => Math.min(20, s + 1))}
                    className="p-1 rounded-lg hover:bg-[#F5F2EC] text-[#1F2421] cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Ingredients scaled */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#3D7A5E] mb-2.5">
                  Ingrédients ({viewServings} pers.)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {viewingRecipe.ingredients.map((ing, idx) => {
                    const scaled = scaleAmount(
                      ing.amount,
                      viewingRecipe.base_servings,
                      viewServings,
                      ing.unit
                    );
                    const qty = formatScaledQuantity(scaled, ing.unit);
                    const done = Boolean(checkedIngs[idx]);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          setCheckedIngs((prev) => ({ ...prev, [idx]: !prev[idx] }))
                        }
                        className={`w-full text-left flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-sm transition cursor-pointer ${
                          done
                            ? 'bg-[#EEF5F1] border-[#BFE0CD] opacity-65 line-through'
                            : 'bg-[#FAF8F5] border-[#EFEAE2] hover:border-[#3D7A5E]/50'
                        }`}
                      >
                        <span className="text-[#1F2421] font-medium truncate">
                          <span className="mr-1.5 text-xs">
                            {done ? '✓' : CATEGORY_EMOJI[ing.category] || '•'}
                          </span>
                          {ing.name}
                          {ing.optional && (
                            <span className="ml-1 text-[11px] text-[#7A837D]">(opt.)</span>
                          )}
                        </span>
                        {qty && (
                          <span className="shrink-0 font-bold text-xs px-2 py-0.5 rounded-md bg-white border border-[#E5DFD6] text-[#2E5F48]">
                            {qty}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Preparation steps */}
              {viewingRecipe.steps && (
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#3D7A5E] mb-2.5">
                    Préparation <span className="normal-case font-normal text-[#7A837D]">(clique une étape pour la cocher)</span>
                  </h3>
                  <ol className="space-y-2.5">
                    {viewingRecipe.steps
                      .split('\n')
                      .filter((s) => s.trim())
                      .map((step, idx) => {
                        const stepDone = Boolean(checkedSteps[idx]);
                        return (
                          <li key={idx}>
                            <button
                              type="button"
                              onClick={() =>
                                setCheckedSteps((prev) => ({ ...prev, [idx]: !prev[idx] }))
                              }
                              className={`w-full text-left flex items-start gap-3 text-sm cursor-pointer rounded-xl p-2 -mx-2 transition ${
                                stepDone
                                  ? 'bg-[#EEF5F1]/60 text-[#7A837D] line-through'
                                  : 'text-[#2E3530] hover:bg-[#FAF8F5]'
                              }`}
                            >
                              <span
                                className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                                  stepDone
                                    ? 'bg-[#3D7A5E] text-white'
                                    : 'bg-[#EEF5F1] text-[#2E5F48]'
                                }`}
                              >
                                {stepDone ? '✓' : idx + 1}
                              </span>
                              <span className="leading-relaxed">
                                <ThermomixStepText
                                  text={step}
                                  highlight={viewingRecipe.is_thermomix}
                                />
                              </span>
                            </button>
                          </li>
                        );
                      })}
                  </ol>
                </div>
              )}

              {/* Thermomix / Cookidoo Bridge Box */}
              <div className="p-4 rounded-2xl bg-[#FAF8F5] border border-[#EAE4DC] space-y-3">
                <div className="text-xs font-bold text-[#1F2421] flex items-center gap-1.5">
                  <span>🍲</span>
                  Envoyer vers mon Thermomix / Cookidoo
                </div>

                {/* Direct Cookidoo calendar planning if recipe came from Cookidoo */}
                {viewingRecipe.external_id && (
                  <div className="flex flex-wrap items-center gap-2 pb-2.5 border-b border-[#EAE4DC]">
                    <input
                      type="date"
                      value={planDay}
                      onChange={(e) => setPlanDay(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-xs"
                    />
                    <button
                      type="button"
                      disabled={planningCookidoo}
                      onClick={() => handlePlanOnCookidoo(viewingRecipe)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      {planningCookidoo
                        ? 'Envoi...'
                        : 'Planifier dans Cookidoo (Ma semaine)'}
                    </button>
                  </div>
                )}

                {/* Official Schema.org JSON-LD export link for Cookidoo "Mes créations" */}
                <div className="space-y-2">
                  <p className="text-[11px] text-[#5D6660] leading-relaxed">
                    Génère un lien compatible <strong>Schema.org / JSON-LD</strong> à coller dans{' '}
                    <strong>Cookidoo &rarr; Mes créations &rarr; Importer une recette</strong> pour
                    l’afficher sur l’écran de ton Thermomix.
                  </p>
                  {shareUrl ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={shareUrl}
                        className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-xs text-[#3F4842]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyTextSafe(shareUrl);
                          onToast(ok ? 'Lien copié !' : 'Impossible de copier automatiquement.');
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1F2421] text-white text-xs font-semibold cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copier
                      </button>
                      <button
                        type="button"
                        disabled={sharingBusy}
                        onClick={() => handleRevokeShareLink(viewingRecipe)}
                        className="px-2.5 py-1.5 rounded-lg text-xs text-[#B93838] hover:bg-[#FDECEC] cursor-pointer"
                      >
                        Désactiver
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={sharingBusy}
                      onClick={() => handleGenerateShareLink(viewingRecipe)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#DDD6CC] hover:border-[#3D7A5E] text-xs font-semibold text-[#1F2421] cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5 text-[#3D7A5E]" />
                      {sharingBusy
                        ? 'Génération...'
                        : 'Générer le lien d’export Cookidoo « Mes créations »'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 py-4 border-t border-[#F1ECE5] bg-[#FAF8F5]/70 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleAddToMenu(viewingRecipe, viewServings)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border border-[#DDD6CC] bg-white text-[#1F2421] hover:border-[#3D7A5E] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#3D7A5E]" />
                  Ajouter au menu ({viewServings} pers.)
                </button>
                {(menuByRecipeId.get(viewingRecipe.id)?.length || 0) > 0 && (
                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#EEF5F1] text-[#2E5F48]">
                    Déjà au menu :{' '}
                    {(menuByRecipeId.get(viewingRecipe.id) || [])
                      .map((e) => (e.day_label ? `${e.day_label} ${e.servings}p` : `${e.servings}p`))
                      .join(', ')}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  const target = viewingRecipe;
                  const srv = viewServings;
                  void wakeLock.release();
                  setViewingRecipeId(null);
                  setShoppingFromMenu(false);
                  setShoppingEntries([{ recipe: target, servings: srv }]);
                }}
                className="inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs sm:text-sm font-semibold transition cursor-pointer"
              >
                <ShoppingCart className="w-4 h-4" />
                Courses ({viewServings} p.)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Recipe Modal */}
      {editorOpen && (
        <RecipeModal
          recipe={editingRecipe}
          defaultServings={defaultServings}
          onClose={() => setEditorOpen(false)}
          onSave={handleSaveRecipe}
          onDelete={handleDeleteRecipe}
        />
      )}

      {/* Thermomix & Cookidoo Hub Modal */}
      {thermomixHubOpen && (
        <ThermomixHubModal
          onClose={() => setThermomixHubOpen(false)}
          onRecipesChanged={onRefresh}
          onOpenSettings={onGoToSettings}
          onGoToShopping={onGoToShopping}
          onToast={onToast}
        />
      )}

      {/* Shopping Generation Preview Modal */}
      {shoppingEntries && (
        <RecipeShoppingModal
          entries={shoppingEntries}
          shoppingLists={shoppingLists}
          stocks={stocks}
          fromMenu={shoppingFromMenu}
          onClose={() => setShoppingEntries(null)}
          onAdded={async (msg) => {
            await onRefresh();
            onToast(msg);
            onGoToShopping();
          }}
        />
      )}
    </div>
  );
}
