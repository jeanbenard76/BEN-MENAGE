import { useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  ChefHat,
  Copy,
  LayoutGrid,
  Link2,
  Pencil,
  Plus,
  ShoppingBag,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type { ShoppingItem, ShoppingList, ToastAction } from '../types';
import {
  CATEGORY_EMOJI,
  guessShoppingCategory,
  SHOPPING_CATEGORIES,
} from '../utils/categories';
import { parseShoppingRecipeTags, type ParsedRecipeTag } from '../utils/recipes';
import { copyTextSafe, useWakeLock } from '../utils/ui';

interface ShoppingPageProps {
  lists: ShoppingList[];
  items: ShoppingItem[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string, action?: ToastAction) => void;
}

export function ShoppingPage({ lists, items, onRefresh, onToast }: ShoppingPageProps) {
  const [activeListId, setActiveListId] = useState<number>(lists[0]?.id || 0);
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [category, setCategory] = useState<string>('Épicerie salée');
  const [manualCategory, setManualCategory] = useState(false);
  const [adding, setAdding] = useState(false);

  const [showNewList, setShowNewList] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [showMobileOptions, setShowMobileOptions] = useState(false);
  const [groupMode, setGroupMode] = useState<'aisle' | 'recipe'>('aisle');

  // Optimistic check overrides for instant supermarket responsiveness
  const [optimisticChecked, setOptimisticChecked] = useState<Record<number, boolean>>({});
  // Inline item editor
  const [editingItemId, setEditingItemId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editQty, setEditQty] = useState('');
  const [editCat, setEditCat] = useState('');
  const [editNote, setEditNote] = useState('');

  const wakeLock = useWakeLock();

  const effectiveListId = lists.some((l) => l.id === activeListId)
    ? activeListId
    : lists[0]?.id || 0;
  const activeList = lists.find((l) => l.id === effectiveListId);

  const listItems = useMemo(
    () =>
      items
        .filter((i) => i.list_id === effectiveListId)
        .map((i) =>
          optimisticChecked[i.id] !== undefined ? { ...i, checked: optimisticChecked[i.id] } : i
        ),
    [items, effectiveListId, optimisticChecked]
  );

  const uncheckedItems = useMemo(() => listItems.filter((i) => !i.checked), [listItems]);
  const checkedItems = useMemo(() => listItems.filter((i) => i.checked), [listItems]);

  // Parse recipe tags for all items in the active list
  const parsedNotesByItemId = useMemo(() => {
    const map = new Map<number, ReturnType<typeof parseShoppingRecipeTags>>();
    for (const item of listItems) {
      map.set(item.id, parseShoppingRecipeTags(item.note));
    }
    return map;
  }, [listItems]);

  // Group unchecked items by supermarket aisle
  const groupedUnchecked = useMemo(() => {
    const map = new Map<string, ShoppingItem[]>();
    for (const item of uncheckedItems) {
      const cat = item.category || 'Maison & Divers';
      const arr = map.get(cat) || [];
      arr.push(item);
      map.set(cat, arr);
    }
    // Sort categories following natural supermarket order
    return Array.from(map.entries()).sort(([a], [b]) => {
      const ia = SHOPPING_CATEGORIES.indexOf(a as (typeof SHOPPING_CATEGORIES)[number]);
      const ib = SHOPPING_CATEGORIES.indexOf(b as (typeof SHOPPING_CATEGORIES)[number]);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, [uncheckedItems]);

  // Group unchecked items by recipe (an item used by 2 recipes appears in each recipe's card with its sub-quantity)
  const groupedByRecipe = useMemo(() => {
    type RecipeRow = {
      item: ShoppingItem;
      matchingTags: ParsedRecipeTag[];
      plainNotes: string[];
      otherRecipesCount: number;
    };
    const groups = new Map<string, RecipeRow[]>();
    const otherRows: RecipeRow[] = [];

    for (const item of uncheckedItems) {
      const parsed = parsedNotesByItemId.get(item.id) || { recipeTags: [], plainNotes: [] };
      if (parsed.recipeTags.length === 0) {
        otherRows.push({
          item,
          matchingTags: [],
          plainNotes: parsed.plainNotes,
          otherRecipesCount: 0,
        });
        continue;
      }

      // Group tags on this item by recipeName (e.g. same recipe planned for 2p and 4p)
      const byRecipe = new Map<string, ParsedRecipeTag[]>();
      for (const tag of parsed.recipeTags) {
        const key = tag.recipeName || 'Recette';
        const arr = byRecipe.get(key) || [];
        arr.push(tag);
        byRecipe.set(key, arr);
      }

      const distinctCount = byRecipe.size;
      for (const [recipeName, tags] of byRecipe.entries()) {
        const arr = groups.get(recipeName) || [];
        arr.push({
          item,
          matchingTags: tags,
          plainNotes: parsed.plainNotes,
          otherRecipesCount: Math.max(0, distinctCount - 1),
        });
        groups.set(recipeName, arr);
      }
    }

    const sorted: Array<{ key: string; title: string; isOther: boolean; rows: RecipeRow[] }> =
      Array.from(groups.entries())
        .sort(([a], [b]) => a.localeCompare(b, 'fr'))
        .map(([title, rows]) => ({ key: `recipe:${title}`, title, isOther: false, rows }));

    if (otherRows.length > 0) {
      sorted.push({
        key: '__other__',
        title: 'Autres articles',
        isOther: true,
        rows: otherRows,
      });
    }
    return sorted;
  }, [uncheckedItems, parsedNotesByItemId]);

  const recipeGroupCount = useMemo(
    () => groupedByRecipe.filter((g) => !g.isOther).length,
    [groupedByRecipe]
  );

  function handleNameChange(val: string) {
    setName(val);
    if (!manualCategory && val.trim().length >= 2) {
      setCategory(guessShoppingCategory(val));
    }
  }

  async function handleAddItem(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !effectiveListId) return;
    setAdding(true);
    try {
      await api.createShoppingItem({
        list_id: effectiveListId,
        name: name.trim(),
        quantity: quantity.trim(),
        category,
      });
      setName('');
      setQuantity('');
      setManualCategory(false);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur d’ajout');
    } finally {
      setAdding(false);
    }
  }

  async function handleToggle(item: ShoppingItem) {
    const nextChecked = !item.checked;
    setOptimisticChecked((prev) => ({ ...prev, [item.id]: nextChecked }));
    try {
      await api.updateShoppingItem(item.id, { checked: nextChecked });
      if (nextChecked && item.stock_item_id) {
        onToast(`${item.name} remis en stock automatiquement !`);
      }
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setOptimisticChecked((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  }

  function startEditItem(item: ShoppingItem) {
    setEditingItemId(item.id);
    setEditName(item.name);
    setEditQty(item.quantity || '');
    setEditCat(item.category || 'Épicerie salée');
    setEditNote(item.note || '');
  }

  async function saveEditItem(e: FormEvent, itemId: number) {
    e.preventDefault();
    if (!editName.trim()) return;
    try {
      await api.updateShoppingItem(itemId, {
        name: editName.trim(),
        quantity: editQty.trim(),
        category: editCat,
        note: editNote.trim(),
      });
      setEditingItemId(null);
      await onRefresh();
      onToast('Article modifié.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur de modification');
    }
  }

  async function handleDeleteItem(item: ShoppingItem) {
    try {
      await api.deleteShoppingItem(item.id);
      await onRefresh();
      onToast(`« ${item.name} » retiré.`, {
        label: 'Annuler',
        onClick: async () => {
          try {
            await api.createShoppingItem({
              list_id: item.list_id,
              name: item.name,
              quantity: item.quantity,
              category: item.category,
              note: item.note,
              stock_item_id: item.stock_item_id,
            });
            await onRefresh();
          } catch {
            onToast('Impossible de restaurer.');
          }
        },
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleClearChecked() {
    if (!effectiveListId || checkedItems.length === 0) return;
    try {
      const res = await api.clearCheckedShopping(effectiveListId);
      onToast(`${res.deleted} article${res.deleted > 1 ? 's' : ''} retiré${res.deleted > 1 ? 's' : ''}.`);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleCreateList(e: FormEvent) {
    e.preventDefault();
    if (!newListName.trim()) return;
    try {
      const res = await api.createShoppingList(newListName.trim());
      setNewListName('');
      setShowNewList(false);
      await onRefresh();
      setActiveListId(res.list.id);
      onToast(`Liste « ${res.list.name} » créée`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleDeleteList(list: ShoppingList) {
    if (lists.length <= 1) return;
    if (!window.confirm(`Supprimer la liste « ${list.name} » et ses articles ?`)) return;
    try {
      await api.deleteShoppingList(list.id);
      await onRefresh();
      onToast(`Liste « ${list.name} » supprimée`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleCopyText() {
    if (uncheckedItems.length === 0) {
      onToast('Aucun article à copier.');
      return;
    }
    const lines: string[] = [`Courses — ${activeList?.name || 'Liste'}`];
    if (groupMode === 'recipe' && recipeGroupCount > 0) {
      for (const group of groupedByRecipe) {
        lines.push(`\n${group.isOther ? '🛒' : '🍽️'} ${group.title}`);
        for (const row of group.rows) {
          const sub = row.matchingTags
            .map((t) => t.detail)
            .filter(Boolean)
            .join(' + ');
          const qtyTxt = sub || row.item.quantity;
          lines.push(`- ${row.item.name}${qtyTxt ? ` (${qtyTxt})` : ''}`);
        }
      }
    } else {
      for (const [cat, catItems] of groupedUnchecked) {
        lines.push(`\n${CATEGORY_EMOJI[cat] || '•'} ${cat}`);
        for (const it of catItems) {
          const parsed = parsedNotesByItemId.get(it.id);
          const recipeSuffix =
            parsed && parsed.recipeTags.length > 0
              ? ` — ${parsed.recipeTags.map((t) => t.raw).join(' · ')}`
              : '';
          lines.push(`- ${it.name}${it.quantity ? ` (${it.quantity})` : ''}${recipeSuffix}`);
        }
      }
    }
    const ok = await copyTextSafe(lines.join('\n'));
    onToast(ok ? 'Liste copiée dans le presse-papiers !' : 'Impossible de copier automatiquement.');
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-[#1F2421]">
            Listes de courses
          </h1>
          <p className="text-sm text-[#5D6660] mt-0.5">
            Triées automatiquement par rayon — synchronisées en temps réel entre vos téléphones.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {wakeLock.supported && (
            <button
              type="button"
              onClick={() => void wakeLock.toggle()}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                wakeLock.active
                  ? 'bg-[#FFF5E2] border-[#D4942A] text-[#8E5B0E]'
                  : 'bg-white border-[#EAE4DC] hover:border-[#3D7A5E] text-[#3F4842]'
              }`}
              title="Empêche l’écran du téléphone de se verrouiller pendant les courses"
            >
              <Sun className="w-3.5 h-3.5" />
              {wakeLock.active ? 'Écran maintenu allumé' : 'Garder l’écran allumé'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopyText()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#EAE4DC] hover:border-[#3D7A5E] text-xs font-semibold text-[#3F4842] transition cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            Copier en texte
          </button>
        </div>
      </div>

      {/* Lists tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {lists.map((list) => {
          const active = list.id === effectiveListId;
          return (
            <div key={list.id} className="inline-flex items-center shrink-0">
              <button
                type="button"
                onClick={() => setActiveListId(list.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                  active
                    ? 'bg-[#1F2421] text-white border-[#1F2421]'
                    : 'bg-white text-[#4C554F] border-[#EAE4DC] hover:border-[#3D7A5E]'
                }`}
              >
                <span>{list.name}</span>
                {list.unchecked_count > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      active ? 'bg-white/20 text-white' : 'bg-[#EEF5F1] text-[#2E5F48]'
                    }`}
                  >
                    {list.unchecked_count}
                  </span>
                )}
              </button>
              {active && lists.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleDeleteList(list)}
                  title="Supprimer cette liste"
                  className="ml-1 p-1.5 rounded-lg text-[#8A938D] hover:text-[#B93838] hover:bg-[#FDECEC] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}

        {showNewList ? (
          <form onSubmit={handleCreateList} className="inline-flex items-center gap-1.5 shrink-0">
            <input
              type="text"
              autoFocus
              value={newListName}
              onChange={(e) => setNewListName(e.target.value)}
              placeholder="Nom de la liste..."
              className="px-3 py-1.5 rounded-xl border border-[#3D7A5E] text-xs bg-white w-36 focus:outline-none"
            />
            <button
              type="submit"
              className="px-2.5 py-1.5 rounded-xl bg-[#3D7A5E] text-white text-xs font-semibold cursor-pointer"
            >
              OK
            </button>
            <button
              type="button"
              onClick={() => setShowNewList(false)}
              className="p-1.5 rounded-lg text-[#6B746E] hover:bg-[#F1ECE5] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setShowNewList(true)}
            className="shrink-0 inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold text-[#3D7A5E] bg-[#EEF5F1] hover:bg-[#DCECE3] transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Nouvelle liste
          </button>
        )}
      </div>

      {/* Quick-add bar */}
      <form
        onSubmit={handleAddItem}
        className="bg-white rounded-2xl border border-[#EAE4DC] p-3.5 sm:p-4 shadow-[0_1px_3px_rgba(31,36,33,0.04)]"
      >
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-5 flex items-center gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Ajouter un article (ex. Tomates, Lait…)"
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E] focus:ring-2 focus:ring-[#3D7A5E]/15"
              required
            />
            <button
              type="button"
              onClick={() => setShowMobileOptions((v) => !v)}
              className={`sm:hidden shrink-0 px-2.5 h-[42px] rounded-xl border text-sm transition ${
                showMobileOptions || quantity || manualCategory
                  ? 'bg-[#EEF5F1] border-[#3D7A5E]'
                  : 'bg-[#FAF8F5] border-[#DDD6CC]'
              }`}
              title="Quantité et rayon"
            >
              {CATEGORY_EMOJI[category] || '📦'}
            </button>
            <button
              type="submit"
              disabled={adding}
              aria-label="Ajouter l’article"
              className="sm:hidden shrink-0 w-[42px] h-[42px] rounded-xl bg-[#3D7A5E] active:scale-95 text-white flex items-center justify-center shadow-xs disabled:opacity-50"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>
          <div className={`${showMobileOptions ? 'block' : 'hidden'} sm:block sm:col-span-2`}>
            <input
              type="text"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder="Qté (ex. 2, 1kg)"
              className="w-full px-3 py-2.5 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E]"
            />
          </div>
          <div className={`${showMobileOptions ? 'block' : 'hidden'} sm:block sm:col-span-3`}>
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setManualCategory(true);
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-[#DDD6CC] text-sm bg-white focus:outline-none focus:border-[#3D7A5E]"
            >
              {SHOPPING_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_EMOJI[c]} {c}
                </option>
              ))}
            </select>
          </div>
          <div className="hidden sm:block sm:col-span-2">
            <button
              type="submit"
              disabled={adding}
              className="w-full h-full min-h-[42px] px-4 py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-sm font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              Ajouter
            </button>
          </div>
        </div>
        {name.trim().length >= 2 && !manualCategory && (
          <p className="mt-2 text-[11px] text-[#6B746E] inline-flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-[#3D7A5E]" />
            Rayon détecté automatiquement : <strong>{category}</strong>
          </p>
        )}
      </form>

      {/* Supermarket progress bar */}
      {listItems.length > 0 && checkedItems.length > 0 && (
        <div className="bg-white rounded-xl border border-[#EAE4DC] px-3.5 py-2.5 flex items-center gap-3">
          <div className="flex-1 h-2 rounded-full bg-[#EFEAE2] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#3D7A5E] transition-all duration-300"
              style={{
                width: `${Math.round((checkedItems.length / listItems.length) * 100)}%`,
              }}
            />
          </div>
          <span className="text-xs font-semibold text-[#2E5F48] shrink-0">
            {checkedItems.length}/{listItems.length} dans le panier
          </span>
        </div>
      )}

      {/* View switcher: Par rayon vs Par recette */}
      {uncheckedItems.length > 0 && recipeGroupCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center p-1 rounded-xl bg-white border border-[#EAE4DC] shadow-[0_1px_2px_rgba(31,36,33,0.03)]">
            <button
              type="button"
              onClick={() => setGroupMode('aisle')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                groupMode === 'aisle'
                  ? 'bg-[#1F2421] text-white'
                  : 'text-[#5D6660] hover:text-[#1F2421]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Par rayon
            </button>
            <button
              type="button"
              onClick={() => setGroupMode('recipe')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                groupMode === 'recipe'
                  ? 'bg-[#3D7A5E] text-white'
                  : 'text-[#5D6660] hover:text-[#1F2421]'
              }`}
            >
              <ChefHat className="w-3.5 h-3.5" />
              Par recette ({recipeGroupCount})
            </button>
          </div>
          <span className="text-[11px] text-[#6B746E]">
            {groupMode === 'recipe'
              ? 'Chaque plat affiche ses propres ingrédients et quantités'
              : 'Les badges verts indiquent pour quelle(s) recette(s) sert chaque aliment'}
          </span>
        </div>
      )}

      {/* Unchecked items grouped by aisle or by recipe */}
      {uncheckedItems.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#EAE4DC] py-12 px-6 text-center">
          <ShoppingBag className="w-10 h-10 text-[#3D7A5E] mx-auto mb-2 opacity-75" />
          <p className="font-semibold text-[#1F2421]">
            Liste « {activeList?.name} » vide !
          </p>
          <p className="text-xs text-[#6B746E] mt-1">
            Ajoute un article ci-dessus ou envoie un produit depuis l’onglet Stocks &amp; Essentiels.
          </p>
        </div>
      ) : groupMode === 'recipe' && recipeGroupCount > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {groupedByRecipe.map((group) => (
            <div
              key={group.key}
              className={`bg-white rounded-2xl border overflow-hidden shadow-[0_1px_2px_rgba(31,36,33,0.03)] ${
                group.isOther ? 'border-[#EAE4DC]' : 'border-[#CFE4D8]'
              }`}
            >
              <div
                className={`px-4 py-2.5 border-b flex items-center justify-between ${
                  group.isOther
                    ? 'bg-[#FAF8F5] border-[#F1ECE5]'
                    : 'bg-[#EEF5F1] border-[#DCECE3]'
                }`}
              >
                <span className="text-xs font-bold text-[#1F2421] flex items-center gap-1.5 min-w-0">
                  <span>{group.isOther ? '🛒' : '🍽️'}</span>
                  <span className="truncate">{group.title}</span>
                </span>
                <span className="text-[11px] font-semibold text-[#2E5F48] shrink-0 ml-2">
                  {group.rows.length} ingr.
                </span>
              </div>

              <div className="divide-y divide-[#F4F0EA]">
                {group.rows.map(({ item, matchingTags, plainNotes, otherRecipesCount }) =>
                  editingItemId === item.id ? (
                    <form
                      key={`${group.key}-${item.id}`}
                      onSubmit={(e) => void saveEditItem(e, item.id)}
                      className="px-4 py-3 bg-[#FAF8F5] space-y-2"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          placeholder="Article"
                          className="px-3 py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-sm"
                          required
                        />
                        <input
                          type="text"
                          value={editQty}
                          onChange={(e) => setEditQty(e.target.value)}
                          placeholder="Quantité (ex. 2 packs)"
                          className="px-3 py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-sm"
                        />
                        <select
                          value={editCat}
                          onChange={(e) => setEditCat(e.target.value)}
                          className="px-3 py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-sm"
                        >
                          {SHOPPING_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editNote}
                          onChange={(e) => setEditNote(e.target.value)}
                          placeholder="Note (marque, bio…)"
                          className="flex-1 px-3 py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-xs"
                        />
                        <button
                          type="submit"
                          className="px-3 py-1.5 rounded-lg bg-[#3D7A5E] text-white text-xs font-semibold cursor-pointer"
                        >
                          Enregistrer
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingItemId(null)}
                          className="px-2.5 py-1.5 rounded-lg bg-white border border-[#DDD6CC] text-xs text-[#5D6660] cursor-pointer"
                        >
                          Annuler
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div
                      key={`${group.key}-${item.id}`}
                      className="px-4 py-3 flex items-center justify-between gap-2 hover:bg-[#FCFAF7] transition"
                    >
                      <button
                        type="button"
                        onClick={() => void handleToggle(item)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <span className="w-6 h-6 rounded-lg border-2 border-[#C8C0B4] hover:border-[#3D7A5E] flex items-center justify-center shrink-0 transition" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-medium text-[#1F2421]">{item.name}</span>
                            {item.quantity && (
                              <span className="px-2 py-0.5 rounded-md bg-[#F2EDE6] text-[#4C554F] text-xs font-semibold">
                                {otherRecipesCount > 0 ? `Total : ${item.quantity}` : item.quantity}
                              </span>
                            )}
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#FAF8F5] border border-[#EFEAE2] text-[#6B746E]">
                              {CATEGORY_EMOJI[item.category] || '📦'} {item.category}
                            </span>
                          </div>
                          {matchingTags.some((t) => t.detail) && (
                            <div className="flex flex-wrap items-center gap-1 mt-1">
                              {matchingTags.map((t, idx) =>
                                t.detail ? (
                                  <span
                                    key={idx}
                                    className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#EEF5F1] border border-[#CFE4D8] text-[#24533E] text-[11px] font-semibold"
                                  >
                                    {t.detail}
                                  </span>
                                ) : null
                              )}
                              {otherRecipesCount > 0 && (
                                <span className="text-[10px] text-[#7A837D]">
                                  + {otherRecipesCount} autre{otherRecipesCount > 1 ? 's' : ''} plat
                                  {otherRecipesCount > 1 ? 's' : ''}
                                </span>
                              )}
                            </div>
                          )}
                          {plainNotes.length > 0 && (
                            <p className="text-[11px] text-[#7A837D] mt-0.5">
                              {plainNotes.join(' · ')}
                            </p>
                          )}
                        </div>
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditItem(item)}
                          aria-label={`Modifier ${item.name}`}
                          className="p-1.5 rounded-lg text-[#9DA6A0] hover:text-[#3D7A5E] hover:bg-[#EEF5F1] transition cursor-pointer"
                          title="Modifier"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteItem(item)}
                          aria-label={`Supprimer ${item.name}`}
                          className="p-1.5 rounded-lg text-[#9DA6A0] hover:text-[#B93838] hover:bg-[#FDECEC] transition cursor-pointer"
                          title="Supprimer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {groupedUnchecked.map(([cat, catItems]) => (
            <div
              key={cat}
              className="bg-white rounded-2xl border border-[#EAE4DC] overflow-hidden shadow-[0_1px_2px_rgba(31,36,33,0.03)]"
            >
              <div className="px-4 py-2.5 bg-[#FAF8F5] border-b border-[#F1ECE5] flex items-center justify-between">
                <span className="text-xs font-bold text-[#2E3530] flex items-center gap-1.5">
                  <span>{CATEGORY_EMOJI[cat] || '📦'}</span>
                  {cat}
                </span>
                <span className="text-[11px] font-semibold text-[#7A837D]">
                  {catItems.length}
                </span>
              </div>

              <div className="divide-y divide-[#F4F0EA]">
                {catItems.map((item) => {
                  const parsedNote = parsedNotesByItemId.get(item.id) || {
                    recipeTags: [],
                    plainNotes: [],
                  };
                  return editingItemId === item.id ? (
                    <form
                      key={item.id}
                      onSubmit={(e) => void saveEditItem(e, item.id)}
                      className="px-4 py-3 bg-[#FAF8F5] space-y-2"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          placeholder="Article"
                          className="px-3 py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-sm"
                          required
                        />
                        <input
                          type="text"
                          value={editQty}
                          onChange={(e) => setEditQty(e.target.value)}
                          placeholder="Quantité (ex. 2 packs)"
                          className="px-3 py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-sm"
                        />
                        <select
                          value={editCat}
                          onChange={(e) => setEditCat(e.target.value)}
                          className="px-3 py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-sm"
                        >
                          {SHOPPING_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editNote}
                          onChange={(e) => setEditNote(e.target.value)}
                          placeholder="Note (marque, bio…)"
                          className="flex-1 px-3 py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-xs"
                        />
                        <button
                          type="submit"
                          className="px-3 py-1.5 rounded-lg bg-[#3D7A5E] text-white text-xs font-semibold cursor-pointer"
                        >
                          Enregistrer
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingItemId(null)}
                          className="px-2.5 py-1.5 rounded-lg bg-white border border-[#DDD6CC] text-xs text-[#5D6660] cursor-pointer"
                        >
                          Annuler
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div
                      key={item.id}
                      className="px-4 py-3 flex items-center justify-between gap-2 hover:bg-[#FCFAF7] transition"
                    >
                      <button
                        type="button"
                        onClick={() => void handleToggle(item)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <span className="w-6 h-6 rounded-lg border-2 border-[#C8C0B4] hover:border-[#3D7A5E] flex items-center justify-center shrink-0 transition" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-medium text-[#1F2421]">{item.name}</span>
                            {item.quantity && (
                              <span className="px-2 py-0.5 rounded-md bg-[#F2EDE6] text-[#4C554F] text-xs font-semibold">
                                {item.quantity}
                              </span>
                            )}
                            {item.stock_item_id && (
                              <span
                                title="Lié aux stocks : sera marqué En stock une fois coché"
                                className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#3D7A5E] bg-[#EEF5F1] px-1.5 py-0.5 rounded"
                              >
                                <Link2 className="w-2.5 h-2.5" />
                                Stock
                              </span>
                            )}
                          </div>
                          {parsedNote.recipeTags.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1 mt-1">
                              {parsedNote.recipeTags.map((tag, idx) => (
                                <span
                                  key={idx}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EEF5F1] border border-[#CFE4D8] text-[#24533E] text-[11px] font-medium"
                                >
                                  <span>🍽️</span>
                                  <span className="font-semibold">{tag.recipeName}</span>
                                  {tag.detail && (
                                    <span className="text-[#4B7561]">({tag.detail})</span>
                                  )}
                                </span>
                              ))}
                            </div>
                          )}
                          {parsedNote.plainNotes.length > 0 && (
                            <p className="text-[11px] text-[#7A837D] mt-0.5">
                              {parsedNote.plainNotes.join(' · ')}
                            </p>
                          )}
                        </div>
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditItem(item)}
                          aria-label={`Modifier ${item.name}`}
                          className="p-1.5 rounded-lg text-[#9DA6A0] hover:text-[#3D7A5E] hover:bg-[#EEF5F1] transition cursor-pointer"
                          title="Modifier"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteItem(item)}
                          aria-label={`Supprimer ${item.name}`}
                          className="p-1.5 rounded-lg text-[#9DA6A0] hover:text-[#B93838] hover:bg-[#FDECEC] transition cursor-pointer"
                          title="Supprimer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Checked items section */}
      {checkedItems.length > 0 && (
        <div className="bg-white/75 rounded-2xl border border-[#EAE4DC] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#F1ECE5] flex items-center justify-between">
            <span className="text-xs font-semibold text-[#6B746E]">
              Dans le panier ({checkedItems.length})
            </span>
            <button
              type="button"
              onClick={handleClearChecked}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#B93838] hover:bg-[#FDECEC] transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Vider les articles cochés
            </button>
          </div>

          <div className="divide-y divide-[#F4F0EA]">
            {checkedItems.map((item) => (
              <div
                key={item.id}
                className="px-4 py-2.5 flex items-center justify-between gap-3 opacity-70"
              >
                <button
                  type="button"
                  onClick={() => handleToggle(item)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <span className="w-6 h-6 rounded-lg bg-[#3D7A5E] text-white flex items-center justify-center shrink-0">
                    <Check className="w-4 h-4 stroke-[2.5]" />
                  </span>
                  <span className="text-sm line-through text-[#6B746E] truncate">
                    {item.name}
                    {item.quantity ? ` (${item.quantity})` : ''}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteItem(item)}
                  aria-label={`Supprimer ${item.name}`}
                  className="p-1 rounded-lg text-[#9DA6A0] hover:text-[#B93838] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
