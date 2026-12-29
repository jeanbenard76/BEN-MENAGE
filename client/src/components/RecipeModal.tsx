import { useState, type FormEvent } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { Recipe, RecipeIngredient } from '../types';
import { CATEGORY_EMOJI, guessShoppingCategory, SHOPPING_CATEGORIES } from '../utils/categories';
import { COMMON_UNITS, RECIPE_CATEGORIES, RECIPE_EMOJIS } from '../utils/recipes';
import { useModalBehavior } from '../utils/ui';

interface RecipeModalProps {
  recipe: Recipe | null; // null = create mode
  defaultServings: number;
  onClose: () => void;
  onSave: (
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
  ) => Promise<void>;
  onDelete?: (id: number) => Promise<void>;
}

interface DraftIngredient {
  name: string;
  amount: string;
  unit: string;
  category: string;
  optional: boolean;
  manualCat: boolean;
}

function emptyIngredient(): DraftIngredient {
  return {
    name: '',
    amount: '',
    unit: 'g',
    category: 'Épicerie salée',
    optional: false,
    manualCat: false,
  };
}

export function RecipeModal({
  recipe,
  defaultServings,
  onClose,
  onSave,
  onDelete,
}: RecipeModalProps) {
  const [title, setTitle] = useState(recipe?.title || '');
  const [description, setDescription] = useState(recipe?.description || '');
  const [category, setCategory] = useState(recipe?.category || 'Plat');
  const [emoji, setEmoji] = useState(recipe?.emoji || '🍽️');
  const [baseServings, setBaseServings] = useState<number>(
    recipe?.base_servings || defaultServings || 2
  );
  const [prepMinutes, setPrepMinutes] = useState<number>(recipe?.prep_minutes ?? 15);
  const [cookMinutes, setCookMinutes] = useState<number>(recipe?.cook_minutes ?? 20);
  const [steps, setSteps] = useState(recipe?.steps || '');
  const [isThermomix, setIsThermomix] = useState<boolean>(Boolean(recipe?.is_thermomix));
  const [utensils, setUtensils] = useState<string>(recipe?.utensils || '');
  const [sourceUrl, setSourceUrl] = useState<string>(recipe?.source_url || '');
  const [ingredients, setIngredients] = useState<DraftIngredient[]>(
    recipe && recipe.ingredients.length > 0
      ? recipe.ingredients.map((i) => ({
          name: i.name,
          amount: i.amount !== null ? String(i.amount) : '',
          unit: i.unit || '',
          category: i.category || 'Épicerie salée',
          optional: Boolean(i.optional),
          manualCat: true,
        }))
      : [emptyIngredient(), emptyIngredient(), emptyIngredient()]
  );

  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  useModalBehavior(onClose);

  function updateIngredient(index: number, patch: Partial<DraftIngredient>) {
    setIngredients((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        const next = { ...item, ...patch };
        if (patch.name !== undefined && !next.manualCat && patch.name.trim().length >= 2) {
          next.category = guessShoppingCategory(patch.name);
        }
        return next;
      })
    );
  }

  function removeIngredient(index: number) {
    setIngredients((prev) => (prev.length <= 1 ? [emptyIngredient()] : prev.filter((_, i) => i !== index)));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('Indique le nom de la recette.');
      return;
    }

    const cleanedIngredients = ingredients
      .filter((i) => i.name.trim().length > 0)
      .map((i) => {
        const num = i.amount.trim() === '' ? null : parseFloat(i.amount.replace(',', '.'));
        return {
          name: i.name.trim(),
          amount: num !== null && Number.isFinite(num) && num > 0 ? num : null,
          unit: i.unit.trim(),
          category: i.category || 'Épicerie salée',
          optional: i.optional,
        };
      });

    if (cleanedIngredients.length === 0) {
      setError('Ajoute au moins un ingrédient.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await onSave(
        {
          title: title.trim(),
          description: description.trim(),
          category,
          emoji: emoji || '🍽️',
          base_servings: Math.max(1, Number(baseServings) || 2),
          prep_minutes: Math.max(0, Number(prepMinutes) || 0),
          cook_minutes: Math.max(0, Number(cookMinutes) || 0),
          steps: steps.trim(),
          is_thermomix: isThermomix,
          utensils: utensils.trim(),
          source_url: sourceUrl.trim(),
          ingredients: cleanedIngredients,
        },
        recipe?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!recipe || !onDelete) return;
    setSaving(true);
    try {
      await onDelete(recipe.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer');
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-t-3xl sm:rounded-2xl border border-[#EAE4DC] shadow-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
      >
        <div className="px-5 py-4 border-b border-[#F1ECE5] flex items-center justify-between shrink-0">
          <h3 className="font-serif-display text-lg font-bold text-[#1F2421]">
            {recipe ? 'Modifier la recette' : 'Nouvelle recette'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-2 -mr-1 rounded-xl text-[#6B746E] hover:bg-[#F5F2EC] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form id="recipe-modal-form" onSubmit={handleSubmit} className="p-5 space-y-5 overflow-y-auto flex-1">
          {error && (
            <div className="p-3 rounded-xl bg-[#FDECEC] text-[#B93838] text-xs font-medium">
              {error}
            </div>
          )}

          {/* Emoji selector + Title */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1.5">Icône</label>
              <div className="flex flex-wrap gap-1.5">
                {RECIPE_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setEmoji(em)}
                    className={`w-9 h-9 rounded-xl text-lg flex items-center justify-center border transition cursor-pointer ${
                      emoji === em
                        ? 'bg-[#EEF5F1] border-[#3D7A5E] scale-105'
                        : 'bg-[#FAF8F5] border-[#EAE4DC] hover:border-[#C8C0B4]'
                    }`}
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                  Nom de la recette *
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex. Lasagnes maison bolognaise"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E]"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#4C554F] mb-1">Catégorie</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#DDD6CC] text-sm bg-white"
                >
                  {RECIPE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Courte description
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex. Super rapide en semaine, avec des légumes de saison"
                className="w-full px-3.5 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                  Recette pour (pers.)
                </label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={baseServings}
                  onChange={(e) => setBaseServings(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                  Préparation (min)
                </label>
                <input
                  type="number"
                  min={0}
                  max={600}
                  value={prepMinutes}
                  onChange={(e) => setPrepMinutes(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                  Cuisson (min)
                </label>
                <input
                  type="number"
                  min={0}
                  max={600}
                  value={cookMinutes}
                  onChange={(e) => setCookMinutes(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                />
              </div>
            </div>

            {/* Thermomix mode + optional utensils/source */}
            <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC] space-y-2.5">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isThermomix}
                  onChange={(e) => setIsThermomix(e.target.checked)}
                  className="w-4 h-4 accent-[#3D7A5E]"
                />
                <span className="text-xs font-semibold text-[#1F2421]">
                  🍲 Recette Thermomix (mise en valeur auto des réglages Temps / Température / Vitesse)
                </span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={utensils}
                  onChange={(e) => setUtensils(e.target.value)}
                  placeholder="Accessoires (ex. Varoma, Panier cuisson, Fouet)"
                  className="px-3 py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-xs"
                />
                <input
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="Lien source (Cookidoo, Cookomix... optionnel)"
                  className="px-3 py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-xs"
                />
              </div>
            </div>
          </div>

          {/* Structured Ingredients list */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[#1F2421]">
                Ingrédients (pour {baseServings} pers. — adaptés automatiquement selon le nb de convives)
              </label>
              <button
                type="button"
                onClick={() => setIngredients((prev) => [...prev, emptyIngredient()])}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EEF5F1] text-[#2E5F48] hover:bg-[#3D7A5E] hover:text-white text-xs font-semibold transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Ingrédient
              </button>
            </div>

            <div className="space-y-2">
              {ingredients.map((ing, idx) => (
                <div
                  key={idx}
                  className="bg-[#FAF8F5] p-2.5 rounded-xl border border-[#EAE4DC] space-y-2 sm:space-y-0 sm:grid sm:grid-cols-12 sm:gap-2 sm:items-center"
                >
                  <div className="flex items-center gap-2 sm:contents">
                    <input
                      type="text"
                      value={ing.name}
                      onChange={(e) => updateIngredient(idx, { name: e.target.value })}
                      placeholder="Ingrédient (ex. Poulet)"
                      className="flex-1 min-w-0 sm:col-span-4 px-2.5 py-2 sm:py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-sm sm:text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => removeIngredient(idx)}
                      aria-label="Retirer l’ingrédient"
                      className="sm:hidden shrink-0 w-9 h-9 rounded-lg text-[#9DA6A0] hover:text-[#B93838] hover:bg-[#FDECEC] flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:contents">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={ing.amount}
                      onChange={(e) => updateIngredient(idx, { amount: e.target.value })}
                      placeholder="Qté"
                      className="sm:col-span-2 px-2.5 py-2 sm:py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-sm sm:text-xs"
                    />
                    <select
                      value={ing.unit}
                      onChange={(e) => updateIngredient(idx, { unit: e.target.value })}
                      className="sm:col-span-2 px-2 py-2 sm:py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-sm sm:text-xs"
                    >
                      {COMMON_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u || '(pièce)'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <select
                    value={ing.category}
                    onChange={(e) =>
                      updateIngredient(idx, { category: e.target.value, manualCat: true })
                    }
                    className="w-full sm:col-span-3 px-2 py-2 sm:py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-sm sm:text-xs"
                  >
                    {SHOPPING_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {CATEGORY_EMOJI[c]} {c}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => removeIngredient(idx)}
                    className="hidden sm:flex sm:col-span-1 p-1.5 rounded-lg text-[#9DA6A0] hover:text-[#B93838] hover:bg-[#FDECEC] items-center justify-center cursor-pointer"
                    title="Retirer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Steps */}
          <div>
            <label className="block text-xs font-semibold text-[#4C554F] mb-1">
              Étapes de préparation (une étape par ligne)
            </label>
            <textarea
              rows={5}
              value={steps}
              onChange={(e) => setSteps(e.target.value)}
              placeholder={"Préchauffer le four à 190°C.\nCouper les légumes en dés.\n..."}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E]"
            />
          </div>
        </form>

        {/* Sticky footer actions */}
        <div className="px-5 py-3.5 border-t border-[#F1ECE5] bg-[#FAF8F5]/80 shrink-0">
          {confirmDelete ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#B93838]">Supprimer cette recette ?</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-3 py-2 rounded-xl text-xs font-medium text-[#5D6660] bg-white border border-[#DDD6CC] cursor-pointer"
                >
                  Non
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDelete}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#C84B4B] text-white cursor-pointer"
                >
                  Oui, supprimer
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              {recipe && onDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#B93838] hover:bg-[#FDECEC] cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  Supprimer
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-sm font-medium text-[#5D6660] hover:bg-[#EAE4DC] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  form="recipe-modal-form"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl text-sm font-semibold bg-[#3D7A5E] hover:bg-[#2E5F48] text-white transition cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Enregistrement…' : recipe ? 'Enregistrer' : 'Ajouter'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
