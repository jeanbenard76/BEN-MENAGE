import { useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Link2,
  Plus,
  ShoppingBag,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type { ShoppingItem, ShoppingList } from '../types';
import {
  CATEGORY_EMOJI,
  guessShoppingCategory,
  SHOPPING_CATEGORIES,
} from '../utils/categories';

interface ShoppingPageProps {
  lists: ShoppingList[];
  items: ShoppingItem[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

export function ShoppingPage({ lists, items, onRefresh, onToast }: ShoppingPageProps) {
  const [activeListId, setActiveListId] = useState<number>(lists[0]?.id || 1);
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [category, setCategory] = useState<string>('Épicerie salée');
  const [manualCategory, setManualCategory] = useState(false);
  const [adding, setAdding] = useState(false);

  const [showNewList, setShowNewList] = useState(false);
  const [newListName, setNewListName] = useState('');

  const effectiveListId = lists.some((l) => l.id === activeListId)
    ? activeListId
    : lists[0]?.id || 1;
  const activeList = lists.find((l) => l.id === effectiveListId);

  const listItems = useMemo(
    () => items.filter((i) => i.list_id === effectiveListId),
    [items, effectiveListId]
  );

  const uncheckedItems = useMemo(() => listItems.filter((i) => !i.checked), [listItems]);
  const checkedItems = useMemo(() => listItems.filter((i) => i.checked), [listItems]);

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
    try {
      await api.updateShoppingItem(item.id, { checked: !item.checked });
      if (!item.checked && item.stock_item_id) {
        onToast(`${item.name} remis en stock automatiquement !`);
      }
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleDeleteItem(id: number) {
    try {
      await api.deleteShoppingItem(id);
      await onRefresh();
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

  function handleCopyText() {
    if (uncheckedItems.length === 0) {
      onToast('Aucun article à copier.');
      return;
    }
    const lines: string[] = [`Courses — ${activeList?.name || 'Liste'}`];
    for (const [cat, catItems] of groupedUnchecked) {
      lines.push(`\n${CATEGORY_EMOJI[cat] || '•'} ${cat}`);
      for (const it of catItems) {
        lines.push(`- ${it.name}${it.quantity ? ` (${it.quantity})` : ''}`);
      }
    }
    navigator.clipboard?.writeText(lines.join('\n'));
    onToast('Liste copiée dans le presse-papiers !');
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
            Triées automatiquement par rayon — partagées en temps réel entre vos téléphones.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyText}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#EAE4DC] hover:border-[#3D7A5E] text-xs font-semibold text-[#3F4842] transition cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            Copier en texte
          </button>
        </div>
      </div>

      {/* Lists tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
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
          <div className="sm:col-span-5">
            <input
              type="text"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Ajouter un article (ex. Tomates, Lessive, Lait...)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E] focus:ring-2 focus:ring-[#3D7A5E]/15"
              required
            />
          </div>
          <div className="sm:col-span-2">
            <input
              type="text"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder="Qté (ex. 2, 1kg)"
              className="w-full px-3 py-2.5 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E]"
            />
          </div>
          <div className="sm:col-span-3">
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
          <div className="sm:col-span-2">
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

      {/* Unchecked items grouped by aisle */}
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
                {catItems.map((item) => (
                  <div
                    key={item.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#FCFAF7] transition"
                  >
                    <button
                      type="button"
                      onClick={() => handleToggle(item)}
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
                        {item.note && (
                          <p className="text-[11px] text-[#7A837D] mt-0.5">{item.note}</p>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteItem(item.id)}
                      className="p-1.5 rounded-lg text-[#9DA6A0] hover:text-[#B93838] hover:bg-[#FDECEC] transition cursor-pointer"
                      title="Supprimer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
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
                  onClick={() => handleDeleteItem(item.id)}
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
