import { useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  Minus,
  Package,
  Pencil,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
import type { Room, StockItem, ToastAction } from '../types';
import { CATEGORY_EMOJI, SHOPPING_CATEGORIES } from '../utils/categories';

interface StocksPageProps {
  items: StockItem[];
  rooms: Room[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string, action?: ToastAction) => void;
}

function formatQtyNum(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(1))).replace('.', ',');
}

function deriveStatus(qty: number, minQty: number): 'ok' | 'low' | 'out' {
  if (qty <= 0) return 'out';
  if (qty <= minQty) return 'low';
  return 'ok';
}

export function StocksPage({ items, rooms, onRefresh, onToast }: StocksPageProps) {
  const [filter, setFilter] = useState<'all' | 'alert' | 'ok'>('all');
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);

  // Optimistic quantity/status map for snappy 1-tap +/- stepping
  const [optimistic, setOptimistic] = useState<
    Record<number, { current_quantity: number; status: 'ok' | 'low' | 'out' }>
  >({});

  // Quick inline numeric input when user taps directly on the quantity badge
  const [quickQtyId, setQuickQtyId] = useState<number | null>(null);
  const quickQtySubmittedRef = useRef(false);
  const [quickQtyVal, setQuickQtyVal] = useState('');

  // Full inline card editor
  const [editingId, setEditingId] = useState<number | null>(null);
  const [eName, setEName] = useState('');
  const [eCategory, setECategory] = useState('Entretien & Ménage');
  const [eRoomId, setERoomId] = useState('');
  const [eCurrentQty, setECurrentQty] = useState('2');
  const [eMinQty, setEMinQty] = useState('1');
  const [eUnit, setEUnit] = useState('');
  const [eDefaultQty, setEDefaultQty] = useState('1');
  const [eNotes, setENotes] = useState('');

  // Add form state
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>('Entretien & Ménage');
  const [roomId, setRoomId] = useState<string>('cuisine');
  const [currentQty, setCurrentQty] = useState('2');
  const [minQty, setMinQty] = useState('1');
  const [unit, setUnit] = useState('');
  const [defaultQty, setDefaultQty] = useState('1');
  const [notes, setNotes] = useState('');

  const displayItems = useMemo(
    () =>
      items.map((i) => {
        const opt = optimistic[i.id];
        return opt
          ? { ...i, current_quantity: opt.current_quantity, status: opt.status }
          : i;
      }),
    [items, optimistic]
  );

  const alertCount = useMemo(
    () => displayItems.filter((i) => i.status !== 'ok').length,
    [displayItems]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return displayItems.filter((i) => {
      if (filter === 'alert' && i.status === 'ok') return false;
      if (filter === 'ok' && i.status !== 'ok') return false;
      if (q) {
        const hay = `${i.name} ${i.category} ${i.room_name || ''} ${i.unit || ''} ${i.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [displayItems, filter, search]);

  async function applyQuantity(item: StockItem, nextQtyRaw: number) {
    const nextQty = Math.max(0, Math.round(nextQtyRaw * 10) / 10);
    const min = item.min_quantity ?? 1;
    const nextStatus = deriveStatus(nextQty, min);
    setOptimistic((prev) => ({
      ...prev,
      [item.id]: { current_quantity: nextQty, status: nextStatus },
    }));
    try {
      await api.updateStock(item.id, { current_quantity: nextQty });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur mise à jour quantité');
    } finally {
      setOptimistic((prev) => {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      });
    }
  }

  async function handleStatusChange(item: StockItem, status: 'ok' | 'low' | 'out') {
    const min = item.min_quantity ?? 1;
    const nextQty =
      status === 'out'
        ? 0
        : status === 'low'
          ? Math.max(0.5, min)
          : Math.max(item.current_quantity ?? 0, min + 1);
    setOptimistic((prev) => ({
      ...prev,
      [item.id]: { current_quantity: nextQty, status },
    }));
    try {
      await api.updateStock(item.id, { status });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setOptimistic((prev) => {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      });
    }
  }

  function startEdit(item: StockItem) {
    setEditingId(item.id);
    setQuickQtyId(null);
    setEName(item.name);
    setECategory(item.category || 'Entretien & Ménage');
    setERoomId(item.room_id || '');
    setECurrentQty(String(item.current_quantity ?? 1));
    setEMinQty(String(item.min_quantity ?? 1));
    setEUnit(item.unit || '');
    setEDefaultQty(item.default_quantity || '1');
    setENotes(item.notes || '');
  }

  async function handleSaveEdit(e: FormEvent, itemId: number) {
    e.preventDefault();
    if (!eName.trim()) return;
    const cq = Math.max(0, Number(eCurrentQty.replace(',', '.')) || 0);
    const mq = Math.max(0, Number(eMinQty.replace(',', '.')) || 0);
    try {
      await api.updateStock(itemId, {
        name: eName.trim(),
        category: eCategory,
        room_id: eRoomId || null,
        current_quantity: cq,
        min_quantity: mq,
        unit: eUnit.trim(),
        default_quantity: eDefaultQty.trim() || (eUnit.trim() ? `1 ${eUnit.trim()}` : '1'),
        notes: eNotes.trim(),
      });
      setEditingId(null);
      await onRefresh();
      onToast('Produit mis à jour !');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur de modification');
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
    const cq = Math.max(0, Number(currentQty.replace(',', '.')) || 0);
    const mq = Math.max(0, Number(minQty.replace(',', '.')) || 0);
    const cleanUnit = unit.trim();
    const cleanDefault = defaultQty.trim() || (cleanUnit ? `1 ${cleanUnit}` : '1');
    try {
      await api.createStock({
        name: name.trim(),
        category,
        room_id: roomId || null,
        current_quantity: cq,
        min_quantity: mq,
        unit: cleanUnit,
        default_quantity: cleanDefault,
        notes: notes.trim(),
      });
      setName('');
      setCurrentQty('2');
      setMinQty('1');
      setUnit('');
      setDefaultQty('1');
      setNotes('');
      setShowAdd(false);
      await onRefresh();
      onToast('Produit ajouté aux stocks !');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleDelete(item: StockItem) {
    try {
      await api.deleteStock(item.id);
      await onRefresh();
      onToast(`« ${item.name} » retiré des stocks.`, {
        label: 'Annuler',
        onClick: async () => {
          try {
            await api.createStock({
              name: item.name,
              category: item.category,
              room_id: item.room_id,
              current_quantity: item.current_quantity,
              min_quantity: item.min_quantity,
              unit: item.unit,
              default_quantity: item.default_quantity,
              notes: item.notes,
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

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-[#1F2421]">
            Stocks &amp; Essentiels
          </h1>
          <p className="text-sm text-[#5D6660] mt-0.5">
            Indique exactement ce que tu as en stock avec <strong>− / +</strong> : le statut et les
            courses se synchronisent automatiquement !
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] active:scale-[0.98] text-white text-sm font-semibold shadow-sm transition cursor-pointer"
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
          <div className="text-sm font-semibold text-[#1F2421]">Ajouter un produit en stock</div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nom (ex. Papier toilette, Lessive, Pâtes…)"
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
              <option value="">Aucune pièce</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#6B746E] mb-1">
                Stock actuel
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={currentQty}
                onChange={(e) => setCurrentQty(e.target.value)}
                placeholder="ex. 4"
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#6B746E] mb-1">
                Unité (optionnel)
              </label>
              <input
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="rouleaux, bidon, boîte…"
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#6B746E] mb-1">
                Alerte « Bientôt vide » ≤
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={minQty}
                onChange={(e) => setMinQty(e.target.value)}
                placeholder="ex. 1"
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#6B746E] mb-1">
                Qté à racheter
              </label>
              <input
                type="text"
                value={defaultQty}
                onChange={(e) => setDefaultQty(e.target.value)}
                placeholder="ex. 1 pack"
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              />
            </div>
          </div>

          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Note / marque préférée (optionnel)"
            className="w-full px-3.5 py-2 rounded-xl border border-[#DDD6CC] text-sm"
          />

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
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[#8C968F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un produit en stock…"
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-[#EAE4DC] text-xs sm:text-sm focus:outline-none focus:border-[#3D7A5E]"
          />
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {[
            { id: 'all' as const, label: `Tous (${items.length})` },
            { id: 'alert' as const, label: `À racheter (${alertCount})` },
            { id: 'ok' as const, label: `En stock (${items.length - alertCount})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                filter === t.id
                  ? 'bg-[#1F2421] text-white border-[#1F2421]'
                  : 'bg-white text-[#4C554F] border-[#EAE4DC] hover:border-[#3D7A5E]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Items grid */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#EAE4DC] py-12 text-center">
          <Package className="w-10 h-10 text-[#3D7A5E] mx-auto mb-2 opacity-75" />
          <p className="font-semibold text-[#1F2421]">Aucun produit dans ce filtre</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map((item) => {
            const qty = item.current_quantity ?? 0;
            const min = item.min_quantity ?? 1;
            const isEditing = editingId === item.id;

            return (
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
                {isEditing ? (
                  <form onSubmit={(e) => void handleSaveEdit(e, item.id)} className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={eName}
                        onChange={(e) => setEName(e.target.value)}
                        placeholder="Nom"
                        className="px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm font-semibold"
                        required
                      />
                      <select
                        value={eRoomId}
                        onChange={(e) => setERoomId(e.target.value)}
                        className="px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
                      >
                        <option value="">Aucune pièce</option>
                        {rooms.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] text-[#6B746E] mb-0.5">En stock</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={eCurrentQty}
                          onChange={(e) => setECurrentQty(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD6CC] text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-[#6B746E] mb-0.5">Unité</label>
                        <input
                          type="text"
                          value={eUnit}
                          onChange={(e) => setEUnit(e.target.value)}
                          placeholder="pack, boîte…"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD6CC] text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-[#6B746E] mb-0.5">Alerte ≤</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={eMinQty}
                          onChange={(e) => setEMinQty(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[#DDD6CC] text-sm"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={eCategory}
                        onChange={(e) => setECategory(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-[#DDD6CC] text-xs bg-white"
                      >
                        {SHOPPING_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {CATEGORY_EMOJI[c]} {c}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={eDefaultQty}
                        onChange={(e) => setEDefaultQty(e.target.value)}
                        placeholder="Qté d’achat (ex. 1 pack)"
                        className="px-2.5 py-1.5 rounded-lg border border-[#DDD6CC] text-xs"
                      />
                    </div>
                    <input
                      type="text"
                      value={eNotes}
                      onChange={(e) => setENotes(e.target.value)}
                      placeholder="Notes (marque, emplacement…)"
                      className="w-full px-3 py-1.5 rounded-lg border border-[#DDD6CC] text-xs"
                    />
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1.5 rounded-lg text-xs text-[#6B746E] cursor-pointer"
                      >
                        Annuler
                      </button>
                      <button
                        type="submit"
                        className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#3D7A5E] text-white cursor-pointer"
                      >
                        Enregistrer
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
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
                            Rachat : {item.default_quantity}
                            {item.notes ? ` · ${item.notes}` : ''}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEdit(item)}
                          aria-label={`Modifier ${item.name}`}
                          className="w-9 h-9 rounded-xl flex items-center justify-center text-[#9DA6A0] hover:text-[#3D7A5E] hover:bg-[#EEF5F1] cursor-pointer"
                          title="Modifier"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(item)}
                          aria-label={`Supprimer ${item.name}`}
                          className="w-9 h-9 rounded-xl flex items-center justify-center text-[#9DA6A0] hover:text-[#B93838] hover:bg-[#FDECEC] cursor-pointer"
                          title="Supprimer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Tactile Stock Quantity Counter (-  [ qty unit ]  +) */}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#EFEAE2]">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void applyQuantity(item, qty - 1)}
                          disabled={qty <= 0}
                          aria-label="Retirer 1 du stock"
                          className="w-9 h-9 rounded-xl bg-white border border-[#DDD6CC] hover:border-[#3D7A5E] active:scale-90 flex items-center justify-center text-[#1F2421] cursor-pointer disabled:opacity-35"
                        >
                          <Minus className="w-4 h-4" />
                        </button>

                        {quickQtyId === item.id ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              quickQtySubmittedRef.current = true;
                              const n = Number(quickQtyVal.replace(',', '.'));
                              setQuickQtyId(null);
                              if (Number.isFinite(n) && n >= 0) void applyQuantity(item, n);
                            }}
                            className="inline-flex items-center gap-1"
                          >
                            <input
                              type="text"
                              inputMode="decimal"
                              autoFocus
                              value={quickQtyVal}
                              onChange={(e) => setQuickQtyVal(e.target.value)}
                              onBlur={() => {
                                if (quickQtySubmittedRef.current) {
                                  quickQtySubmittedRef.current = false;
                                  return;
                                }
                                const n = Number(quickQtyVal.replace(',', '.'));
                                setQuickQtyId(null);
                                if (Number.isFinite(n) && n >= 0) void applyQuantity(item, n);
                              }}
                              className="w-16 px-2 py-1 text-center rounded-lg border border-[#3D7A5E] bg-white text-sm font-bold"
                            />
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              quickQtySubmittedRef.current = false;
                              setQuickQtyId(item.id);
                              setQuickQtyVal(String(qty));
                            }}
                            title="Clique pour saisir la quantité exacte"
                            className="min-w-[74px] px-2.5 py-1.5 rounded-lg hover:bg-white text-center cursor-pointer transition"
                          >
                            <span
                              className={`text-sm font-bold ${
                                item.status === 'out'
                                  ? 'text-[#B93838]'
                                  : item.status === 'low'
                                    ? 'text-[#A66A15]'
                                    : 'text-[#1F2421]'
                              }`}
                            >
                              {formatQtyNum(qty)}
                            </span>
                            {item.unit && (
                              <span className="text-xs text-[#5D6660] ml-1">{item.unit}</span>
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => void applyQuantity(item, qty + 1)}
                          aria-label="Ajouter 1 au stock"
                          className="w-9 h-9 rounded-xl bg-white border border-[#DDD6CC] hover:border-[#3D7A5E] active:scale-90 flex items-center justify-center text-[#1F2421] cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>

                      <span className="text-[11px] text-[#7A837D]">
                        Alerte ≤ <strong className="text-[#4C554F]">{formatQtyNum(min)}</strong>
                      </span>
                    </div>

                    <div className="mt-3 pt-3 border-t border-[#F4F0EA] flex items-center justify-between gap-2">
                      {/* 3-state status selector (short labels on <sm so footer stays 1 crisp row) */}
                      <div className="inline-flex rounded-xl bg-[#F5F2EC] p-0.5 shrink-0">
                        {(
                          [
                            {
                              id: 'ok',
                              label: 'En stock',
                              shortLabel: 'OK',
                              activeClass: 'bg-[#3D7A5E] text-white',
                            },
                            {
                              id: 'low',
                              label: 'Bientôt vide',
                              shortLabel: 'Bas',
                              activeClass: 'bg-[#D4942A] text-white',
                            },
                            {
                              id: 'out',
                              label: 'Épuisé',
                              shortLabel: 'Vide',
                              activeClass: 'bg-[#C84B4B] text-white',
                            },
                          ] as const
                        ).map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => void handleStatusChange(item, st.id)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                              item.status === st.id
                                ? st.activeClass
                                : 'text-[#5D6660] hover:text-[#1F2421]'
                            }`}
                          >
                            <span className="sm:hidden">{st.shortLabel}</span>
                            <span className="hidden sm:inline">{st.label}</span>
                          </button>
                        ))}
                      </div>

                      {/* Add to shopping list button */}
                      {item.in_shopping_list ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#EEF5F1] text-[#2E5F48] shrink-0">
                          <Check className="w-3.5 h-3.5" />
                          <span>En courses</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleSendToShopping(item)}
                          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition active:scale-95 cursor-pointer shrink-0 ${
                            item.status !== 'ok'
                              ? 'bg-[#1F2421] text-white hover:bg-[#3D7A5E]'
                              : 'bg-[#F6F3EE] text-[#4C554F] hover:bg-[#EAE4DC]'
                          }`}
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          <span>Courses</span>
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
