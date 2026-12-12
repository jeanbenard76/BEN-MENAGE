import { useMemo, useState, type FormEvent } from 'react';
import { Check, Package, Plus, Search, ShoppingCart, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { Room, StockItem, ToastAction } from '../types';
import { CATEGORY_EMOJI, SHOPPING_CATEGORIES } from '../utils/categories';

interface StocksPageProps {
  items: StockItem[];
  rooms: Room[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string, action?: ToastAction) => void;
}

export function StocksPage({ items, rooms, onRefresh, onToast }: StocksPageProps) {
  const [filter, setFilter] = useState<'all' | 'alert' | 'ok'>('all');
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);

  // Add form state
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>('Entretien & Ménage');
  const [roomId, setRoomId] = useState<string>('cuisine');
  const [defaultQty, setDefaultQty] = useState('1');
  const [notes, setNotes] = useState('');

  const alertCount = useMemo(() => items.filter((i) => i.status !== 'ok').length, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => {
      if (filter === 'alert' && i.status === 'ok') return false;
      if (filter === 'ok' && i.status !== 'ok') return false;
      if (q) {
        const hay = `${i.name} ${i.category} ${i.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, filter, search]);

  async function handleStatusChange(item: StockItem, status: 'ok' | 'low' | 'out') {
    try {
      await api.updateStock(item.id, { status });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleSendToShopping(item: StockItem) {
    try {
      const res = await api.addStockToShopping(item.id);
      if (res.alreadyInList) {
        onToast(`« ${item.name} » est déjà dans ta liste de courses.`);
      } else {
        onToast(`« ${item.name} » ajouté à la liste de courses !`);
      }
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await api.createStock({
        name: name.trim(),
        category,
        room_id: roomId || null,
        default_quantity: defaultQty.trim() || '1',
        notes: notes.trim(),
        status: 'ok',
      });
      setName('');
      setDefaultQty('1');
      setNotes('');
      setShowAdd(false);
      await onRefresh();
      onToast('Produit ajouté aux essentiels');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleDelete(item: StockItem) {
    if (!window.confirm(`Retirer « ${item.name} » de la liste des essentiels ?`)) return;
    try {
      await api.deleteStock(item.id);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-[#1F2421]">
            Stocks &amp; Essentiels
          </h1>
          <p className="text-sm text-[#5D6660] mt-0.5">
            Produits d’entretien et basiques à toujours avoir à la maison. Envoie-les aux courses en
            1 clic !
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-sm font-semibold shadow-sm transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Nouvel essentiel
        </button>
      </div>

      {/* Add form */}
      {showAdd && (
        <form
          onSubmit={handleCreate}
          className="bg-white rounded-2xl border border-[#3D7A5E]/40 p-4 sm:p-5 space-y-3 shadow-sm"
        >
          <div className="text-sm font-semibold text-[#1F2421]">Ajouter un produit essentiel</div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nom (ex. Lessive laine)"
              className="sm:col-span-2 px-3.5 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              required
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
            >
              {SHOPPING_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_EMOJI[c]} {c}
                </option>
              ))}
            </select>
            <select
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={defaultQty}
              onChange={(e) => setDefaultQty(e.target.value)}
              placeholder="Quantité habituelle (ex. 1 flacon)"
              className="px-3.5 py-2 rounded-xl border border-[#DDD6CC] text-sm"
            />
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Note / marque préférée (optionnel)"
              className="sm:col-span-2 px-3.5 py-2 rounded-xl border border-[#DDD6CC] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-3.5 py-2 rounded-xl text-xs font-medium text-[#6B746E] hover:bg-[#F5F2EC] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#3D7A5E] text-white hover:bg-[#2E5F48] cursor-pointer"
            >
              Enregistrer
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter pills */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[#8C968F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un produit essentiel…"
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-[#EAE4DC] text-xs sm:text-sm focus:outline-none focus:border-[#3D7A5E]"
          />
        </div>
        {[
          { id: 'all' as const, label: `Tous (${items.length})` },
          { id: 'alert' as const, label: `À racheter (${alertCount})` },
          { id: 'ok' as const, label: `En stock (${items.length - alertCount})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setFilter(t.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
              filter === t.id
                ? 'bg-[#1F2421] text-white border-[#1F2421]'
                : 'bg-white text-[#4C554F] border-[#EAE4DC] hover:border-[#3D7A5E]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Items grid */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#EAE4DC] py-12 text-center">
          <Package className="w-10 h-10 text-[#3D7A5E] mx-auto mb-2 opacity-75" />
          <p className="font-semibold text-[#1F2421]">Aucun produit dans ce filtre</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map((item) => (
            <div
              key={item.id}
              className={`bg-white rounded-2xl border p-4 transition ${
                item.status === 'out'
                  ? 'border-[#F2CECE]'
                  : item.status === 'low'
                    ? 'border-[#F3DFBC]'
                    : 'border-[#EAE4DC]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm">{CATEGORY_EMOJI[item.category] || '📦'}</span>
                    <h3 className="font-semibold text-sm text-[#1F2421]">{item.name}</h3>
                    {item.room_name && (
                      <span className="text-[11px] px-2 py-0.5 rounded-md bg-[#F6F3EE] text-[#5D6660]">
                        {item.room_name}
                      </span>
                    )}
                  </div>
                  {(item.notes || item.default_quantity) && (
                    <p className="text-xs text-[#7A837D] mt-1">
                      Qté habituelle : {item.default_quantity}
                      {item.notes ? ` · ${item.notes}` : ''}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleDelete(item)}
                  className="p-1.5 rounded-lg text-[#9DA6A0] hover:text-[#B93838] hover:bg-[#FDECEC] cursor-pointer"
                  title="Supprimer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="mt-3.5 pt-3 border-t border-[#F4F0EA] flex flex-wrap items-center justify-between gap-2">
                {/* 3-state status selector */}
                <div className="inline-flex rounded-xl bg-[#F5F2EC] p-0.5">
                  {(
                    [
                      { id: 'ok', label: 'En stock', activeClass: 'bg-[#3D7A5E] text-white' },
                      { id: 'low', label: 'Bientôt vide', activeClass: 'bg-[#D4942A] text-white' },
                      { id: 'out', label: 'Épuisé', activeClass: 'bg-[#C84B4B] text-white' },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => handleStatusChange(item, st.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                        item.status === st.id
                          ? st.activeClass
                          : 'text-[#5D6660] hover:text-[#1F2421]'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>

                {/* Add to shopping list button */}
                {item.in_shopping_list ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#EEF5F1] text-[#2E5F48]">
                    <Check className="w-3.5 h-3.5" />
                    Dans les courses
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSendToShopping(item)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      item.status !== 'ok'
                        ? 'bg-[#1F2421] text-white hover:bg-[#3D7A5E]'
                        : 'bg-[#F6F3EE] text-[#4C554F] hover:bg-[#EAE4DC]'
                    }`}
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    Aux courses
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
