import { useEffect, useMemo, useState } from 'react';
import { Check, Minus, PackageCheck, Plus, ShoppingCart, X } from 'lucide-react';
import { api } from '../api/client';
import type { Recipe, ShoppingList, StockItem } from '../types';
import { CATEGORY_EMOJI } from '../utils/categories';
import { aggregateRecipesForShopping, formatRecipeShoppingNote } from '../utils/recipes';
import { useModalBehavior } from '../utils/ui';

export interface ShoppingRecipeEntry {
  entryKey?: string | number;
  recipe: Recipe;
  servings: number;
  dayLabel?: string;
}

interface RecipeShoppingModalProps {
  entries: ShoppingRecipeEntry[];
  shoppingLists: ShoppingList[];
  stocks: StockItem[];
  fromMenu?: boolean;
  onClose: () => void;
  onAdded: (message: string) => Promise<void>;
}

export function RecipeShoppingModal({
  entries: initialEntries,
  shoppingLists,
  stocks,
  fromMenu = false,
  onClose,
  onAdded,
}: RecipeShoppingModalProps) {
  const [entries, setEntries] = useState(initialEntries);
  const [targetListId, setTargetListId] = useState<number>(shoppingLists[0]?.id || 0);
  const [clearMenuAfter, setClearMenuAfter] = useState(fromMenu);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  useModalBehavior(onClose);

  useEffect(() => {
    if (shoppingLists.length > 0 && !shoppingLists.some((l) => l.id === targetListId)) {
      setTargetListId(shoppingLists[0].id);
    }
  }, [shoppingLists, targetListId]);

  const aggregated = useMemo(
    () => aggregateRecipesForShopping(entries, stocks),
    [entries, stocks]
  );

  // Track manually toggled keys (default: selected unless optional or already ok in home stocks)
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});

  function isSelected(key: string, optional: boolean, inStockHome: boolean): boolean {
    if (overrides[key] !== undefined) return overrides[key];
    return !optional && !inStockHome;
  }

  function toggleKey(key: string, currentVal: boolean) {
    setOverrides((prev) => ({ ...prev, [key]: !currentVal }));
  }

  function adjustServings(index: number, delta: number) {
    setEntries((prev) =>
      prev.map((e, i) =>
        i === index
          ? { ...e, servings: Math.min(24, Math.max(1, e.servings + delta)) }
          : e
      )
    );
  }

  const selectedItems = aggregated.filter((it) =>
    isSelected(it.key, it.optional, it.inStockHome)
  );

  async function handleConfirm() {
    if (selectedItems.length === 0) {
      setError('Coche au moins un ingrédient à ajouter aux courses.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const res = await api.addRecipeItemsToShopping({
        list_id: targetListId,
        clearMenu: fromMenu && clearMenuAfter,
        items: selectedItems.map((it) => ({
          name: it.name,
          quantity: it.quantityDisplay,
          category: it.category,
          note: formatRecipeShoppingNote(it),
        })),
      });
      const parts: string[] = [];
      if (res.addedCount > 0) parts.push(`${res.addedCount} ajouté${res.addedCount > 1 ? 's' : ''}`);
      if (res.mergedCount > 0)
        parts.push(`${res.mergedCount} fusionné${res.mergedCount > 1 ? 's' : ''}`);
      await onAdded(`Courses (${res.listName}) : ${parts.join(', ')} !`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’ajout');
    } finally {
      setSubmitting(false);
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
        className="bg-white rounded-t-3xl sm:rounded-2xl border border-[#EAE4DC] shadow-2xl w-full max-w-xl max-h-[92dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#F1ECE5] flex items-center justify-between">
          <div>
            <h3 className="font-serif-display text-lg font-bold text-[#1F2421]">
              Générer la liste de courses
            </h3>
            <p className="text-xs text-[#6B746E]">
              Décoche ce que tu as déjà dans le frigo ou les placards
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#6B746E] hover:bg-[#F5F2EC] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {error && (
            <div className="p-3 rounded-xl bg-[#FDECEC] text-[#B93838] text-xs font-medium">
              {error}
            </div>
          )}

          {/* Selected recipes + live person count adjuster */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#4C554F]">
              Recette{entries.length > 1 ? 's' : ''} &amp; nombre de personnes
            </div>
            <div className="space-y-1.5">
              {entries.map((entry, idx) => (
                <div
                  key={entry.entryKey ?? `${entry.recipe.id}-${idx}`}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC]"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {entry.dayLabel && (
                      <span className="shrink-0 px-1.5 py-0.5 rounded-md bg-[#EEF5F1] text-[#2E5F48] text-[10px] font-bold">
                        {entry.dayLabel}
                      </span>
                    )}
                    <span className="text-xs font-semibold text-[#1F2421] truncate">
                      {entry.recipe.emoji} {entry.recipe.title}
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-1.5 shrink-0 bg-white border border-[#DDD6CC] rounded-lg px-1.5 py-0.5">
                    <button
                      type="button"
                      onClick={() => adjustServings(idx, -1)}
                      className="p-0.5 text-[#5D6660] hover:text-[#1F2421] cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs font-bold text-[#1F2421] min-w-[44px] text-center">
                      {entry.servings} pers.
                    </span>
                    <button
                      type="button"
                      onClick={() => adjustServings(idx, 1)}
                      className="p-0.5 text-[#5D6660] hover:text-[#1F2421] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Target list */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-semibold text-[#4C554F]">Ajouter dans la liste :</label>
            <select
              value={targetListId}
              onChange={(e) => setTargetListId(Number(e.target.value))}
              className="px-3 py-1.5 rounded-xl border border-[#DDD6CC] text-xs font-semibold bg-white"
            >
              {shoppingLists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>

          {/* Ingredients checklist */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[#4C554F]">
                Ingrédients ({selectedItems.length}/{aggregated.length} sélectionnés)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next: Record<string, boolean> = {};
                    aggregated.forEach((a) => (next[a.key] = true));
                    setOverrides(next);
                  }}
                  className="text-[11px] font-semibold text-[#3D7A5E] hover:underline cursor-pointer"
                >
                  Tout cocher
                </button>
                <span className="text-[#D4CCC1]">·</span>
                <button
                  type="button"
                  onClick={() => {
                    const next: Record<string, boolean> = {};
                    aggregated.forEach((a) => (next[a.key] = false));
                    setOverrides(next);
                  }}
                  className="text-[11px] font-medium text-[#6B746E] hover:underline cursor-pointer"
                >
                  Tout décocher
                </button>
              </div>
            </div>

            <div className="divide-y divide-[#F4F0EA] border border-[#EAE4DC] rounded-xl overflow-hidden">
              {aggregated.map((item) => {
                const checked = isSelected(item.key, item.optional, item.inStockHome);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => toggleKey(item.key, checked)}
                    className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition cursor-pointer ${
                      checked ? 'bg-white hover:bg-[#FAF8F5]' : 'bg-[#FAF8F5]/70 opacity-65'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border transition ${
                          checked
                            ? 'bg-[#3D7A5E] border-[#3D7A5E] text-white'
                            : 'border-[#C8C0B4] bg-white'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-medium text-[#1F2421]">{item.name}</span>
                          {item.quantityDisplay && (
                            <span className="px-2 py-0.5 rounded-md bg-[#F2EDE6] text-[#3F4842] text-xs font-bold">
                              {item.quantityDisplay}
                            </span>
                          )}
                          {item.optional && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#F5F2EC] text-[#7A837D]">
                              Optionnel
                            </span>
                          )}
                          {item.inStockHome && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#EEF5F1] text-[#2E5F48]">
                              <PackageCheck className="w-3 h-3" />
                              Déjà en stock
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#7A837D] flex flex-wrap items-center gap-1 mt-0.5">
                          <span>
                            {CATEGORY_EMOJI[item.category] || '📦'} {item.category}
                          </span>
                          {item.contributions.map((c, cIdx) => {
                            const meta = [c.dayLabel, `${c.servings}p`].filter(Boolean).join(', ');
                            const showSub = item.contributions.length > 1 && c.quantityDisplay;
                            return (
                              <span
                                key={cIdx}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-[#F3EFE8] text-[#3F4842] text-[10px] font-medium"
                              >
                                {c.title} ({showSub ? `${meta}: ${c.quantityDisplay}` : meta})
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {fromMenu && (
            <label className="flex items-center gap-2 text-xs text-[#4C554F] cursor-pointer">
              <input
                type="checkbox"
                checked={clearMenuAfter}
                onChange={(e) => setClearMenuAfter(e.target.checked)}
                className="w-4 h-4 accent-[#3D7A5E]"
              />
              Vider la sélection du menu après l’envoi vers les courses
            </label>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-[#F1ECE5] bg-[#FAF8F5]/70 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm font-medium text-[#5D6660] hover:bg-[#EAE4DC] cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={submitting || selectedItems.length === 0}
            onClick={handleConfirm}
            className="inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-[#3D7A5E] hover:bg-[#2E5F48] text-white transition cursor-pointer disabled:opacity-50"
          >
            <ShoppingCart className="w-4 h-4 shrink-0" />
            {submitting
              ? 'Ajout…'
              : `Ajouter (${selectedItems.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}
