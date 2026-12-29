import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  CheckCircle2,
  CornerDownRight,
  ExternalLink,
  Heart,
  LayoutGrid,
  Link2,
  Pencil,
  Plus,
  Ruler,
  Search,
  SlidersHorizontal,
  Sofa,
  Sparkles,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  FurnishingCategory,
  FurnishingConstraint,
  FurnishingItem,
  FurnishingStatus,
  Room,
} from '../types';
import {
  CORNER_SIDE_LABELS,
  FURNISHING_CATEGORY_META,
  FURNISHING_STATUS_META,
  FurnishingModal,
} from '../components/FurnishingModal';
import { useModalBehavior } from '../utils/ui';

interface FurnishingPageProps {
  rooms: Room[];
  refreshSignal: number;
  onToast: (msg: string) => void;
}

type SortKey = 'priority' | 'price_asc' | 'price_desc' | 'length_asc' | 'depth_asc' | 'recent';
type CornerFilter = 'all' | 'corner' | 'straight';

function formatPriceEur(price: number | null): string {
  if (price === null || !Number.isFinite(price)) return '—';
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: Number.isInteger(price) ? 0 : 2,
  }).format(price);
}

function formatCm(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  const rounded = Math.round(val * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : String(rounded).replace('.', ',')} cm`;
}

function evaluateConstraint(item: FurnishingItem, c?: FurnishingConstraint) {
  if (!c) {
    return {
      hasConstraint: false,
      overLength: false,
      overDepth: false,
      overHeight: false,
      overPrice: false,
      issues: [] as string[],
      fitsAll: false,
    };
  }
  const hasAny =
    c.max_length_cm != null ||
    c.max_depth_cm != null ||
    c.max_height_cm != null ||
    c.max_price != null;
  const overLength = Boolean(c.max_length_cm && item.length_cm && item.length_cm > c.max_length_cm);
  const overDepth = Boolean(c.max_depth_cm && item.depth_cm && item.depth_cm > c.max_depth_cm);
  const overHeight = Boolean(c.max_height_cm && item.height_cm && item.height_cm > c.max_height_cm);
  const overPrice = Boolean(c.max_price && item.price && item.price > c.max_price);

  const issues: string[] = [];
  if (overLength && c.max_length_cm && item.length_cm) {
    issues.push(`L +${Math.round(item.length_cm - c.max_length_cm)} cm`);
  }
  if (overDepth && c.max_depth_cm && item.depth_cm) {
    issues.push(`P +${Math.round(item.depth_cm - c.max_depth_cm)} cm`);
  }
  if (overHeight && c.max_height_cm && item.height_cm) {
    issues.push(`H +${Math.round(item.height_cm - c.max_height_cm)} cm`);
  }
  if (overPrice && c.max_price && item.price) {
    issues.push(`+${Math.round(item.price - c.max_price)} €`);
  }

  const hasCheckedDim =
    (c.max_length_cm != null && item.length_cm != null) ||
    (c.max_depth_cm != null && item.depth_cm != null) ||
    (c.max_height_cm != null && item.height_cm != null) ||
    (c.max_price != null && item.price != null);

  return {
    hasConstraint: hasAny,
    overLength,
    overDepth,
    overHeight,
    overPrice,
    issues,
    fitsAll: hasAny && hasCheckedDim && issues.length === 0,
  };
}

export function FurnishingPage({ rooms, refreshSignal, onToast }: FurnishingPageProps) {
  const [items, setItems] = useState<FurnishingItem[]>([]);
  const [constraints, setConstraints] = useState<Record<string, FurnishingConstraint>>({});
  const [loading, setLoading] = useState(true);

  // Filters & view state
  const [categoryFilter, setCategoryFilter] = useState<'all' | FurnishingCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'favorites' | FurnishingStatus>('all');
  const [cornerFilter, setCornerFilter] = useState<CornerFilter>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('priority');
  const [viewMode, setViewMode] = useState<'cards' | 'compare'>('cards');
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  // Quick URL paste bar
  const [quickUrl, setQuickUrl] = useState('');

  // Space constraints drawer
  const [showConstraints, setShowConstraints] = useState(false);
  const constraintCategory: FurnishingCategory =
    categoryFilter === 'all' ? 'canape' : categoryFilter;
  const [cMaxL, setCMaxL] = useState('');
  const [cMaxP, setCMaxP] = useState('');
  const [cMaxH, setCMaxH] = useState('');
  const [cMaxPrice, setCMaxPrice] = useState('');
  const [savingConstraints, setSavingConstraints] = useState(false);

  // Modal & lightbox state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<FurnishingItem | null>(null);
  const [modalInitialUrl, setModalInitialUrl] = useState('');
  const [zoomImage, setZoomImage] = useState<{ src: string; title: string } | null>(null);
  useModalBehavior(() => setZoomImage(null), zoomImage !== null);

  const loadData = useCallback(async () => {
    try {
      const res = await api.getFurnishing();
      setItems(res.items);
      setConstraints(res.constraints || {});
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur chargement aménagement');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshSignal]);

  // Sync constraint form inputs when category or loaded constraints change
  useEffect(() => {
    const c = constraints[constraintCategory];
    setCMaxL(c?.max_length_cm != null ? String(c.max_length_cm) : '');
    setCMaxP(c?.max_depth_cm != null ? String(c.max_depth_cm) : '');
    setCMaxH(c?.max_height_cm != null ? String(c.max_height_cm) : '');
    setCMaxPrice(c?.max_price != null ? String(c.max_price) : '');
  }, [constraints, constraintCategory]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<FurnishingCategory, number>();
    for (const it of items) {
      counts.set(it.category, (counts.get(it.category) || 0) + 1);
    }
    return counts;
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = items.filter((it) => {
      if (categoryFilter !== 'all' && it.category !== categoryFilter) return false;
      if (statusFilter === 'favorites' && !it.is_favorite) return false;
      if (
        statusFilter !== 'all' &&
        statusFilter !== 'favorites' &&
        it.status !== statusFilter
      ) {
        return false;
      }
      if (cornerFilter === 'corner' && !it.is_corner) return false;
      if (cornerFilter === 'straight' && it.is_corner) return false;
      if (q) {
        const hay =
          `${it.title} ${it.store} ${it.color_material} ${it.notes} ${it.room_name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const statusRank: Record<FurnishingStatus, number> = {
      chosen: 1,
      shortlist: 2,
      idea: 3,
      bought: 4,
      rejected: 5,
    };

    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') return (a.price ?? 999999) - (b.price ?? 999999);
      if (sortBy === 'price_desc') return (b.price ?? -1) - (a.price ?? -1);
      if (sortBy === 'length_asc') return (a.length_cm ?? 999999) - (b.length_cm ?? 999999);
      if (sortBy === 'depth_asc') return (a.depth_cm ?? 999999) - (b.depth_cm ?? 999999);
      if (sortBy === 'recent') return b.created_at.localeCompare(a.created_at);
      const sr = statusRank[a.status] - statusRank[b.status];
      if (sr !== 0) return sr;
      if (a.is_favorite !== b.is_favorite) return a.is_favorite ? -1 : 1;
      return b.updated_at.localeCompare(a.updated_at);
    });
  }, [items, categoryFilter, statusFilter, cornerFilter, search, sortBy]);

  // Summary metrics
  const stats = useMemo(() => {
    const active = filteredItems.filter((i) => i.status !== 'rejected');
    const prices = active.map((i) => i.price).filter((p): p is number => p != null && p > 0);
    const minPrice = prices.length > 0 ? Math.min(...prices) : null;
    const maxPrice = prices.length > 0 ? Math.max(...prices) : null;
    const shortlistCount = items.filter((i) => i.status === 'shortlist').length;
    const committedBudget = items
      .filter((i) => i.status === 'chosen' || i.status === 'bought')
      .reduce((acc, i) => acc + (i.price || 0), 0);
    return {
      total: items.length,
      shortlistCount,
      minPrice,
      maxPrice,
      committedBudget,
    };
  }, [filteredItems, items]);

  const activeCategoryConstraint = constraints[constraintCategory];
  const hasActiveConstraint = Boolean(
    activeCategoryConstraint &&
      (activeCategoryConstraint.max_length_cm ||
        activeCategoryConstraint.max_depth_cm ||
        activeCategoryConstraint.max_height_cm ||
        activeCategoryConstraint.max_price)
  );

  function openCreateModal(prefillUrl = '') {
    setEditingItem(null);
    setModalInitialUrl(prefillUrl);
    setModalOpen(true);
  }

  function openEditModal(it: FurnishingItem) {
    setEditingItem(it);
    setModalInitialUrl('');
    setModalOpen(true);
  }

  function handleQuickUrlSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = quickUrl.trim();
    if (!trimmed) {
      openCreateModal();
      return;
    }
    setQuickUrl('');
    openCreateModal(trimmed);
  }

  async function handleToggleFavorite(it: FurnishingItem) {
    const next = !it.is_favorite;
    setItems((cur) => cur.map((x) => (x.id === it.id ? { ...x, is_favorite: next } : x)));
    try {
      await api.updateFurnishingItem(it.id, { is_favorite: next });
    } catch {
      await loadData();
    }
  }

  async function handleQuickStatus(it: FurnishingItem, nextStatus: FurnishingStatus) {
    setItems((cur) => cur.map((x) => (x.id === it.id ? { ...x, status: nextStatus } : x)));
    try {
      await api.updateFurnishingItem(it.id, { status: nextStatus });
      onToast(
        `« ${it.title} » marqué : ${FURNISHING_STATUS_META[nextStatus].emoji} ${FURNISHING_STATUS_META[nextStatus].label}`
      );
    } catch {
      await loadData();
    }
  }

  async function handleDelete(id: number) {
    try {
      await api.deleteFurnishingItem(id);
      setItems((cur) => cur.filter((x) => x.id !== id));
      onToast('Repérage supprimé.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur suppression');
    }
  }

  async function handleSaveConstraints(e: FormEvent) {
    e.preventDefault();
    const parsePos = (s: string) => {
      const n = Number(s.trim().replace(',', '.'));
      return s.trim() && Number.isFinite(n) && n > 0 ? n : null;
    };
    setSavingConstraints(true);
    try {
      const res = await api.saveFurnishingConstraints({
        category: constraintCategory,
        max_length_cm: parsePos(cMaxL),
        max_depth_cm: parsePos(cMaxP),
        max_height_cm: parsePos(cMaxH),
        max_price: parsePos(cMaxPrice),
      });
      setConstraints(res.constraints);
      onToast(
        `Contraintes enregistrées pour ${FURNISHING_CATEGORY_META[constraintCategory].label} !`
      );
      setShowConstraints(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur sauvegarde contraintes');
    } finally {
      setSavingConstraints(false);
    }
  }

  const cheapestPriceInView = useMemo(() => {
    const prices = filteredItems
      .filter((i) => i.status !== 'rejected' && i.price != null && i.price > 0)
      .map((i) => i.price!);
    return prices.length > 1 ? Math.min(...prices) : null;
  }, [filteredItems]);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header — compact single row on mobile */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h1 className="hidden lg:block font-serif-display text-3xl font-bold text-[#1F2421]">
            Aménagement
          </h1>
          <p className="text-xs sm:text-sm text-[#5D6660] lg:mt-0.5 truncate">
            {items.length > 0
              ? `${items.length} repérage${items.length > 1 ? 's' : ''}${stats.shortlistCount > 0 ? ` · ⭐ ${stats.shortlistCount} shortlist` : ''}`
              : 'Tes liens canapé & mobilier'}
          </p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowConstraints((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border text-xs sm:text-sm font-semibold transition cursor-pointer ${
              hasActiveConstraint || showConstraints
                ? 'bg-[#EEF5F1] border-[#3D7A5E] text-[#24533E]'
                : 'bg-white border-[#EAE4DC] text-[#3F4842] hover:border-[#3D7A5E]'
            }`}
          >
            <Ruler className="w-4 h-4" />
            <span className="hidden sm:inline">
              Espace max{' '}
              {hasActiveConstraint && activeCategoryConstraint?.max_length_cm
                ? `(L≤${activeCategoryConstraint.max_length_cm} cm)`
                : ''}
            </span>
            <span className="sm:hidden">Max</span>
          </button>

          <button
            type="button"
            onClick={() => openCreateModal()}
            className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs sm:text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span className="sm:hidden">Ajouter</span>
            <span className="hidden sm:inline">Ajouter un meuble</span>
          </button>
        </div>
      </div>

      {/* Quick link paste bar */}
      <form
        onSubmit={handleQuickUrlSubmit}
        className="bg-white rounded-2xl border border-[#EAE4DC] p-3 sm:p-3.5 shadow-[0_1px_3px_rgba(31,36,33,0.04)] flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
      >
        <div className="relative flex-1 min-w-0">
          <Link2 className="w-4 h-4 text-[#3D7A5E] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            inputMode="url"
            value={quickUrl}
            onChange={(e) => setQuickUrl(e.target.value)}
            placeholder="Colle un lien de canapé / meuble (Maisons du Monde, IKEA, Bobochic, La Redoute…)"
            className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#DDD6CC] bg-[#FAF8F5]/60 focus:bg-white text-sm focus:outline-none focus:border-[#3D7A5E]"
          />
        </div>
        <button
          type="submit"
          className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1F2421] hover:bg-[#3D7A5E] text-white text-xs sm:text-sm font-semibold transition cursor-pointer"
        >
          <Sparkles className="w-4 h-4" />
          Analyser &amp; ajouter
        </button>
      </form>

      {/* Collapsible Space & Budget Constraints panel */}
      {showConstraints && (
        <form
          onSubmit={handleSaveConstraints}
          className="bg-[#EEF5F1] border border-[#C6DFD1] rounded-2xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#1F2421] flex items-center gap-1.5">
                <Ruler className="w-4 h-4 text-[#3D7A5E]" />
                Dimensions max &amp; budget —{' '}
                {FURNISHING_CATEGORY_META[constraintCategory].emoji}{' '}
                {FURNISHING_CATEGORY_META[constraintCategory].label}
              </h2>
              <p className="text-xs text-[#3C5B4B]">
                Les modèles qui rentrent afficheront un badge vert « Passe », et ceux qui dépassent
                seront signalés automatiquement.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowConstraints(false)}
              className="p-1.5 rounded-lg text-[#4C554F] hover:bg-white/70 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-[#2E5F48] mb-1">
                Longueur max (cm)
              </label>
              <input
                type="number"
                inputMode="decimal"
                value={cMaxL}
                onChange={(e) => setCMaxL(e.target.value)}
                placeholder="Ex. 250"
                className="w-full px-3 py-2 rounded-xl border border-[#C6DFD1] bg-white text-sm font-semibold focus:outline-none focus:border-[#3D7A5E]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#2E5F48] mb-1">
                Profondeur max (cm)
              </label>
              <input
                type="number"
                inputMode="decimal"
                value={cMaxP}
                onChange={(e) => setCMaxP(e.target.value)}
                placeholder="Ex. 105"
                className="w-full px-3 py-2 rounded-xl border border-[#C6DFD1] bg-white text-sm font-semibold focus:outline-none focus:border-[#3D7A5E]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#2E5F48] mb-1">
                Hauteur max (cm)
              </label>
              <input
                type="number"
                inputMode="decimal"
                value={cMaxH}
                onChange={(e) => setCMaxH(e.target.value)}
                placeholder="Ex. 90"
                className="w-full px-3 py-2 rounded-xl border border-[#C6DFD1] bg-white text-sm font-semibold focus:outline-none focus:border-[#3D7A5E]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#2E5F48] mb-1">
                Budget max (€)
              </label>
              <input
                type="number"
                inputMode="decimal"
                value={cMaxPrice}
                onChange={(e) => setCMaxPrice(e.target.value)}
                placeholder="Ex. 1500"
                className="w-full px-3 py-2 rounded-xl border border-[#C6DFD1] bg-white text-sm font-semibold focus:outline-none focus:border-[#3D7A5E]"
              />
            </div>
            <button
              type="submit"
              disabled={savingConstraints}
              className="col-span-2 sm:col-span-1 h-[38px] px-4 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
            >
              {savingConstraints ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </div>
        </form>
      )}

      {/* KPI Strip (desktop/tablet; mobile shows compact summary in header to keep cards above fold) */}
      {items.length > 0 && (
        <div className="hidden sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-[#EAE4DC] p-3.5">
            <div className="text-[11px] font-medium text-[#6B746E]">Repérages enregistrés</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-serif-display text-2xl font-bold text-[#1F2421]">
                {stats.total}
              </span>
              {stats.shortlistCount > 0 && (
                <span className="text-xs font-semibold text-[#9A6012] bg-[#FEF5E7] px-2 py-0.5 rounded-full">
                  ⭐ {stats.shortlistCount} shortlist
                </span>
              )}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#EAE4DC] p-3.5">
            <div className="text-[11px] font-medium text-[#6B746E]">Fourchette de prix</div>
            <div className="mt-1 font-serif-display text-lg sm:text-xl font-bold text-[#1F2421] truncate">
              {stats.minPrice != null
                ? stats.minPrice === stats.maxPrice
                  ? formatPriceEur(stats.minPrice)
                  : `${formatPriceEur(stats.minPrice)} – ${formatPriceEur(stats.maxPrice)}`
                : '—'}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#EAE4DC] p-3.5">
            <div className="text-[11px] font-medium text-[#6B746E]">Budget retenu / acheté</div>
            <div className="mt-1 font-serif-display text-2xl font-bold text-[#2E5F48]">
              {stats.committedBudget > 0 ? formatPriceEur(stats.committedBudget) : '0 €'}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowConstraints((v) => !v)}
            className="text-left bg-white rounded-2xl border border-[#EAE4DC] hover:border-[#3D7A5E] p-3.5 transition cursor-pointer"
          >
            <div className="text-[11px] font-medium text-[#6B746E] flex items-center justify-between">
              <span>Espace max ({FURNISHING_CATEGORY_META[constraintCategory].label})</span>
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#3D7A5E]" />
            </div>
            <div className="mt-1 text-xs font-bold text-[#1F2421] truncate">
              {hasActiveConstraint
                ? [
                    activeCategoryConstraint?.max_length_cm
                      ? `L≤${activeCategoryConstraint.max_length_cm}`
                      : null,
                    activeCategoryConstraint?.max_depth_cm
                      ? `P≤${activeCategoryConstraint.max_depth_cm}`
                      : null,
                    activeCategoryConstraint?.max_height_cm
                      ? `H≤${activeCategoryConstraint.max_height_cm}`
                      : null,
                    activeCategoryConstraint?.max_price
                      ? `≤${activeCategoryConstraint.max_price}€`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : 'Définir tes mesures →'}
            </div>
          </button>
        </div>
      )}

      {/* Category tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        <button
          type="button"
          onClick={() => setCategoryFilter('all')}
          className={`shrink-0 px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
            categoryFilter === 'all'
              ? 'bg-[#1F2421] text-white border-[#1F2421]'
              : 'bg-white text-[#4C554F] border-[#EAE4DC] hover:border-[#3D7A5E]'
          }`}
        >
          Tout ({items.length})
        </button>
        {(Object.keys(FURNISHING_CATEGORY_META) as FurnishingCategory[])
          .filter((cat) => cat === 'canape' || (categoryCounts.get(cat) || 0) > 0)
          .map((cat) => {
            const count = categoryCounts.get(cat) || 0;
            const meta = FURNISHING_CATEGORY_META[cat];
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                  active
                    ? 'bg-[#1F2421] text-white border-[#1F2421]'
                    : 'bg-white text-[#4C554F] border-[#EAE4DC] hover:border-[#3D7A5E]'
                }`}
              >
                <span>{meta.emoji}</span>
                <span>{meta.label}</span>
                {count > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                      active ? 'bg-white/20 text-white' : 'bg-[#F2EDE6] text-[#4C554F]'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
      </div>

      {/* Filters, search, sort & Cards/Comparator switcher */}
      {items.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            {/* View mode toggle always 1-tap visible */}
            <div className="inline-flex p-0.5 rounded-xl bg-white border border-[#EAE4DC]">
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  viewMode === 'cards'
                    ? 'bg-[#1F2421] text-white'
                    : 'text-[#5D6660] hover:text-[#1F2421]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                Cartes
              </button>
              <button
                type="button"
                onClick={() => setViewMode('compare')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  viewMode === 'compare'
                    ? 'bg-[#3D7A5E] text-white'
                    : 'text-[#5D6660] hover:text-[#1F2421]'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                Comparateur
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Mobile filters drawer toggle */}
              <button
                type="button"
                onClick={() => setShowMobileFilters((v) => !v)}
                className={`sm:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                  showMobileFilters || statusFilter !== 'all' || cornerFilter !== 'all' || search
                    ? 'bg-[#EEF5F1] border-[#3D7A5E] text-[#24533E]'
                    : 'bg-white border-[#EAE4DC] text-[#3F4842]'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Filtres
              </button>

              {/* Sort */}
              <div className="inline-flex items-center gap-1 bg-white border border-[#EAE4DC] rounded-xl px-2.5 py-1.5">
                <ArrowUpDown className="w-3.5 h-3.5 text-[#7A837D]" />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  className="select-compact text-xs font-semibold text-[#3F4842] bg-transparent focus:outline-none cursor-pointer"
                >
                  <option value="priority">Tri : Priorité</option>
                  <option value="price_asc">Prix ↑</option>
                  <option value="price_desc">Prix ↓</option>
                  <option value="length_asc">Longueur ↑</option>
                  <option value="depth_asc">Profondeur ↑</option>
                  <option value="recent">Récents</option>
                </select>
              </div>
            </div>
          </div>

          <div
            className={`${
              showMobileFilters ? 'flex' : 'hidden'
            } sm:flex flex-wrap items-center gap-2`}
          >
            <div className="relative flex-1 min-w-[180px] sm:max-w-xs">
              <Search className="w-3.5 h-3.5 text-[#8A938D] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrer (modèle, boutique, velours…)"
                className="w-full pl-8 pr-3 py-2 sm:py-1.5 rounded-xl bg-white border border-[#EAE4DC] text-xs focus:outline-none focus:border-[#3D7A5E]"
              />
            </div>

            {/* Status filter */}
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'favorites' | FurnishingStatus)
              }
              className="select-compact px-2.5 py-2 sm:py-1.5 rounded-xl bg-white border border-[#EAE4DC] text-xs font-semibold text-[#3F4842] focus:outline-none focus:border-[#3D7A5E]"
            >
              <option value="all">Tous statuts</option>
              <option value="favorites">♥ Coups de cœur</option>
              <option value="shortlist">⭐ Shortlist</option>
              <option value="chosen">✅ Retenu</option>
              <option value="idea">💡 Repéré</option>
              <option value="bought">📦 Acheté</option>
              <option value="rejected">✕ Écarté</option>
            </select>

            {/* Angle filter */}
            <div className="inline-flex p-0.5 rounded-xl bg-white border border-[#EAE4DC]">
              {(
                [
                  { id: 'all', label: 'Tous' },
                  { id: 'corner', label: 'D’angle' },
                  { id: 'straight', label: 'Droit' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCornerFilter(opt.id)}
                  className={`px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                    cornerFilter === opt.id
                      ? 'bg-[#EEF5F1] text-[#24533E]'
                      : 'text-[#6B746E] hover:text-[#1F2421]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Content */}
      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center text-[#6B746E] gap-2">
          <div className="w-7 h-7 rounded-lg border-2 border-[#3D7A5E] border-t-transparent animate-spin" />
          <span className="text-xs">Chargement de l’aménagement…</span>
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#EAE4DC] py-14 px-6 text-center max-w-xl mx-auto">
          <div className="w-14 h-14 rounded-2xl bg-[#EEF5F1] text-[#3D7A5E] flex items-center justify-center mx-auto mb-3">
            <Sofa className="w-7 h-7" />
          </div>
          <h2 className="font-serif-display text-lg font-bold text-[#1F2421]">
            Commence ta sélection aménagement !
          </h2>
          <p className="text-xs sm:text-sm text-[#5D6660] mt-1.5 leading-relaxed">
            Colle le lien d’un canapé ci-dessus pour récupérer automatiquement la photo, le prix et
            les dimensions (longueur, profondeur, hauteur, angle ou non), puis compare facilement
            tes modèles préférés.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-sm font-semibold shadow-sm transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Ajouter mon premier canapé
            </button>
            <button
              type="button"
              onClick={() => setShowConstraints(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FAF8F5] border border-[#DDD6CC] hover:border-[#3D7A5E] text-[#1F2421] text-sm font-semibold transition cursor-pointer"
            >
              <Ruler className="w-4 h-4 text-[#3D7A5E]" />
              Renseigner la place dispo
            </button>
          </div>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#EAE4DC] py-12 text-center">
          <Sofa className="w-9 h-9 text-[#9DA6A0] mx-auto mb-2" />
          <p className="font-semibold text-[#1F2421]">Aucun modèle avec ces filtres</p>
          <button
            type="button"
            onClick={() => {
              setCategoryFilter('all');
              setStatusFilter('all');
              setCornerFilter('all');
              setSearch('');
            }}
            className="mt-2 text-xs font-semibold text-[#3D7A5E] hover:underline cursor-pointer"
          >
            Réinitialiser les filtres
          </button>
        </div>
      ) : viewMode === 'compare' ? (
        /* Side-by-side Comparator Table */
        <div className="bg-white rounded-2xl border border-[#EAE4DC] overflow-hidden shadow-[0_1px_3px_rgba(31,36,33,0.04)]">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr className="bg-[#FAF8F5] border-b border-[#EAE4DC] text-[11px] font-bold uppercase tracking-wider text-[#6B746E]">
                  <th className="py-3 px-4 sticky left-0 bg-[#FAF8F5] z-10 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">
                    Modèle
                  </th>
                  <th className="py-3 px-3 text-right">Prix</th>
                  <th className="py-3 px-3 text-center">Longueur</th>
                  <th className="py-3 px-3 text-center">Profondeur</th>
                  <th className="py-3 px-3 text-center">Hauteur</th>
                  <th className="py-3 px-3 text-center">Angle</th>
                  <th className="py-3 px-3">Matière / Couleur</th>
                  <th className="py-3 px-3">Statut</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4F0EA] text-xs">
                {filteredItems.map((it) => {
                  const fit = evaluateConstraint(it, constraints[it.category]);
                  const stMeta = FURNISHING_STATUS_META[it.status];
                  const isCheapest = cheapestPriceInView !== null && it.price === cheapestPriceInView;
                  return (
                    <tr
                      key={it.id}
                      className={`hover:bg-[#FCFAF7] transition ${
                        it.status === 'rejected' ? 'opacity-55' : ''
                      }`}
                    >
                      <td className="py-3 px-4 sticky left-0 bg-white z-10 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">
                        <div className="flex items-center gap-3">
                          {it.image_url ? (
                            <button
                              type="button"
                              onClick={() => setZoomImage({ src: it.image_url, title: it.title })}
                              className="w-14 h-11 rounded-lg overflow-hidden border border-[#EAE4DC] shrink-0 cursor-zoom-in"
                            >
                              <img
                                src={it.image_url}
                                alt={it.title}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          ) : (
                            <div className="w-14 h-11 rounded-lg bg-[#FAF8F5] border border-[#EAE4DC] flex items-center justify-center text-lg shrink-0">
                              {FURNISHING_CATEGORY_META[it.category]?.emoji || '🛋️'}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-[#1F2421] flex items-center gap-1.5">
                              {it.is_favorite && <span className="text-[#C84B4B]">♥</span>}
                              <span className="truncate max-w-[200px]">{it.title}</span>
                            </div>
                            <div className="text-[11px] text-[#6B746E] flex items-center gap-1.5 mt-0.5">
                              {it.store && <span className="font-medium">{it.store}</span>}
                              {fit.fitsAll && (
                                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-[#EEF5F1] text-[#24533E]">
                                  ✓ Passe
                                </span>
                              )}
                              {fit.issues.length > 0 && (
                                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-[#FDECEC] text-[#B93838]">
                                  ⚠️ {fit.issues.join(', ')}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <span
                          className={`font-bold text-sm ${
                            fit.overPrice
                              ? 'text-[#B93838]'
                              : isCheapest
                                ? 'text-[#2E5F48]'
                                : 'text-[#1F2421]'
                          }`}
                        >
                          {formatPriceEur(it.price)}
                        </span>
                      </td>

                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            fit.overLength ? 'text-[#B93838] bg-[#FDECEC] px-1.5 py-0.5 rounded' : 'text-[#1F2421]'
                          }`}
                        >
                          {formatCm(it.length_cm)}
                        </span>
                      </td>

                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            fit.overDepth ? 'text-[#B93838] bg-[#FDECEC] px-1.5 py-0.5 rounded' : 'text-[#1F2421]'
                          }`}
                        >
                          {formatCm(it.depth_cm)}
                        </span>
                      </td>

                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            fit.overHeight ? 'text-[#B93838] bg-[#FDECEC] px-1.5 py-0.5 rounded' : 'text-[#1F2421]'
                          }`}
                        >
                          {formatCm(it.height_cm)}
                        </span>
                      </td>

                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        {it.is_corner ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EEF5F1] text-[#24533E] font-semibold">
                            <CornerDownRight className="w-3 h-3" />
                            {it.corner_side ? CORNER_SIDE_LABELS[it.corner_side] : 'D’angle'}
                          </span>
                        ) : (
                          <span className="text-[#6B746E]">Droit</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-[#4C554F] max-w-[150px] truncate">
                        {it.color_material || '—'}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <select
                          value={it.status}
                          onChange={(e) =>
                            void handleQuickStatus(it, e.target.value as FurnishingStatus)
                          }
                          className={`select-compact px-2 py-1 rounded-full text-[11px] font-semibold border cursor-pointer focus:outline-none ${stMeta.pillClass}`}
                        >
                          {(Object.keys(FURNISHING_STATUS_META) as FurnishingStatus[]).map((st) => (
                            <option key={st} value={st}>
                              {FURNISHING_STATUS_META[st].emoji} {FURNISHING_STATUS_META[st].label}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {it.url && (
                            <a
                              href={it.url}
                              target="_blank"
                              rel="noreferrer"
                              title="Ouvrir la fiche produit"
                              className="p-1.5 rounded-lg text-[#3D7A5E] hover:bg-[#EEF5F1] transition"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(it)}
                            title="Modifier"
                            className="p-1.5 rounded-lg text-[#6B746E] hover:bg-[#F5F2EC] transition cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`Supprimer « ${it.title} » ?`)) {
                                void handleDelete(it.id);
                              }
                            }}
                            title="Supprimer"
                            className="p-1.5 rounded-lg text-[#8A938D] hover:text-[#B93838] hover:bg-[#FDECEC] transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Visual Cards Grid */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredItems.map((it) => {
            const fit = evaluateConstraint(it, constraints[it.category]);
            const catMeta = FURNISHING_CATEGORY_META[it.category];
            const stMeta = FURNISHING_STATUS_META[it.status];
            return (
              <div
                key={it.id}
                className={`bg-white rounded-2xl border overflow-hidden flex flex-col justify-between transition shadow-[0_1px_2px_rgba(31,36,33,0.03)] ${
                  it.status === 'chosen'
                    ? 'border-[#3D7A5E] ring-1 ring-[#3D7A5E]/25'
                    : it.status === 'shortlist'
                      ? 'border-[#E8C580]'
                      : it.status === 'rejected'
                        ? 'border-[#EAE4DC] opacity-65'
                        : 'border-[#EAE4DC] hover:border-[#CFC7BB]'
                }`}
              >
                <div>
                  {/* Photo banner */}
                  <div className="relative h-44 bg-[#FAF8F5] border-b border-[#F1ECE5] overflow-hidden group">
                    {it.image_url ? (
                      <button
                        type="button"
                        onClick={() => setZoomImage({ src: it.image_url, title: it.title })}
                        className="w-full h-full block cursor-zoom-in"
                      >
                        <img
                          src={it.image_url}
                          alt={it.title}
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition duration-300"
                        />
                      </button>
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-[#9DA6A0] gap-1">
                        <span className="text-4xl">{catMeta?.emoji || '🛋️'}</span>
                        <span className="text-[11px]">Aucune photo (Modifier pour coller)</span>
                      </div>
                    )}

                    {/* Top-left Status selector */}
                    <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                      <select
                        value={it.status}
                        onChange={(e) =>
                          void handleQuickStatus(it, e.target.value as FurnishingStatus)
                        }
                        aria-label={`Statut de ${it.title}`}
                        className={`select-compact px-2.5 py-1 rounded-full text-[11px] font-bold border shadow-xs backdrop-blur-xs cursor-pointer focus:outline-none ${stMeta.pillClass}`}
                      >
                        {(Object.keys(FURNISHING_STATUS_META) as FurnishingStatus[]).map((st) => (
                          <option key={st} value={st}>
                            {FURNISHING_STATUS_META[st].emoji} {FURNISHING_STATUS_META[st].label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Top-right Favorite toggle */}
                    <button
                      type="button"
                      onClick={() => void handleToggleFavorite(it)}
                      aria-label="Coup de cœur"
                      className={`absolute top-2.5 right-2.5 p-2 rounded-full shadow-xs backdrop-blur-xs transition cursor-pointer ${
                        it.is_favorite
                          ? 'bg-[#FDECEC] text-[#C84B4B]'
                          : 'bg-white/90 text-[#7A837D] hover:text-[#C84B4B]'
                      }`}
                    >
                      <Heart className="w-4 h-4" fill={it.is_favorite ? 'currentColor' : 'none'} />
                    </button>

                    {/* Bottom-left Price badge */}
                    {it.price != null && (
                      <div
                        className={`absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-xl text-sm font-bold shadow-sm ${
                          fit.overPrice
                            ? 'bg-[#B93838] text-white'
                            : 'bg-[#1F2421]/90 text-white backdrop-blur-xs'
                        }`}
                      >
                        {formatPriceEur(it.price)}
                      </div>
                    )}

                    {/* Bottom-right Space fit indicator */}
                    {fit.fitsAll && (
                      <div className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#3D7A5E] text-white text-[11px] font-bold shadow-xs">
                        <Check className="w-3 h-3 stroke-[3]" />
                        Passe
                      </div>
                    )}
                    {fit.issues.length > 0 && (
                      <div className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FDECEC] border border-[#F5C2C2] text-[#B93838] text-[10px] font-bold shadow-xs">
                        <AlertTriangle className="w-3 h-3" />
                        {fit.issues[0]}
                      </div>
                    )}
                  </div>

                  {/* Card details */}
                  <div className="p-4 space-y-3">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-semibold text-[15px] text-[#1F2421] leading-snug">
                          {it.title}
                        </h3>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] text-[#6B746E]">
                        {it.store && (
                          <span className="px-2 py-0.5 rounded-md bg-[#F6F3EE] font-semibold text-[#3F4842]">
                            {it.store}
                          </span>
                        )}
                        {it.room_name && (
                          <span className="px-2 py-0.5 rounded-md bg-[#FAF8F5] border border-[#EFEAE2]">
                            {it.room_name}
                          </span>
                        )}
                        {it.color_material && (
                          <span className="truncate max-w-[180px]">{it.color_material}</span>
                        )}
                      </div>
                    </div>

                    {/* 4-tile Dimensions & Angle block */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      <div
                        className={`px-2 py-1.5 rounded-xl border text-center ${
                          fit.overLength
                            ? 'bg-[#FDECEC] border-[#F5C2C2]'
                            : 'bg-[#FAF8F5] border-[#EFEAE2]'
                        }`}
                      >
                        <div className="text-[10px] text-[#7A837D] font-medium">Longueur</div>
                        <div
                          className={`text-xs font-bold mt-0.5 ${
                            fit.overLength ? 'text-[#B93838]' : 'text-[#1F2421]'
                          }`}
                        >
                          {formatCm(it.length_cm)}
                        </div>
                      </div>

                      <div
                        className={`px-2 py-1.5 rounded-xl border text-center ${
                          fit.overDepth
                            ? 'bg-[#FDECEC] border-[#F5C2C2]'
                            : 'bg-[#FAF8F5] border-[#EFEAE2]'
                        }`}
                      >
                        <div className="text-[10px] text-[#7A837D] font-medium">Profond.</div>
                        <div
                          className={`text-xs font-bold mt-0.5 ${
                            fit.overDepth ? 'text-[#B93838]' : 'text-[#1F2421]'
                          }`}
                        >
                          {formatCm(it.depth_cm)}
                        </div>
                      </div>

                      <div
                        className={`px-2 py-1.5 rounded-xl border text-center ${
                          fit.overHeight
                            ? 'bg-[#FDECEC] border-[#F5C2C2]'
                            : 'bg-[#FAF8F5] border-[#EFEAE2]'
                        }`}
                      >
                        <div className="text-[10px] text-[#7A837D] font-medium">Hauteur</div>
                        <div
                          className={`text-xs font-bold mt-0.5 ${
                            fit.overHeight ? 'text-[#B93838]' : 'text-[#1F2421]'
                          }`}
                        >
                          {formatCm(it.height_cm)}
                        </div>
                      </div>

                      <div
                        className={`px-2 py-1.5 rounded-xl border text-center ${
                          it.is_corner
                            ? 'bg-[#EEF5F1] border-[#CFE4D8]'
                            : 'bg-[#FAF8F5] border-[#EFEAE2]'
                        }`}
                      >
                        <div className="text-[10px] text-[#7A837D] font-medium">Angle</div>
                        <div
                          className={`text-xs font-bold mt-0.5 truncate ${
                            it.is_corner ? 'text-[#24533E]' : 'text-[#4C554F]'
                          }`}
                          title={
                            it.is_corner
                              ? it.corner_side
                                ? CORNER_SIDE_LABELS[it.corner_side]
                                : 'Oui (d’angle)'
                              : 'Non (droit)'
                          }
                        >
                          {it.is_corner
                            ? it.corner_side === 'gauche'
                              ? 'Oui (G)'
                              : it.corner_side === 'droite'
                                ? 'Oui (D)'
                                : it.corner_side === 'reversible'
                                  ? 'Révers.'
                                  : it.corner_side === 'panoramique'
                                    ? 'Pano. U'
                                    : 'Oui'
                            : 'Non'}
                        </div>
                      </div>
                    </div>

                    {it.notes && (
                      <p className="text-xs text-[#5D6660] leading-relaxed line-clamp-2">
                        {it.notes}
                      </p>
                    )}
                  </div>
                </div>

                {/* Card actions */}
                <div className="px-4 py-2.5 bg-[#FAF8F5]/80 border-t border-[#F1ECE5] flex items-center justify-between gap-2">
                  {it.url ? (
                    <a
                      href={it.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#DDD6CC] hover:border-[#3D7A5E] text-xs font-semibold text-[#1F2421] hover:text-[#2E5F48] transition"
                    >
                      Voir le site
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  ) : (
                    <span className="text-[11px] text-[#959E98]">Sans lien web</span>
                  )}

                  <div className="flex items-center gap-1">
                    {it.status !== 'shortlist' && it.status !== 'chosen' && it.status !== 'bought' && (
                      <button
                        type="button"
                        onClick={() => void handleQuickStatus(it, 'shortlist')}
                        title="Mettre en shortlist"
                        className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-[#FEF5E7] text-[#9A6012] hover:bg-[#FCE8C5] transition cursor-pointer"
                      >
                        ⭐ Shortlist
                      </button>
                    )}
                    {it.status === 'shortlist' && (
                      <button
                        type="button"
                        onClick={() => void handleQuickStatus(it, 'chosen')}
                        title="Retenir ce modèle"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-[#EEF5F1] text-[#24533E] hover:bg-[#3D7A5E] hover:text-white transition cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Retenir
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(it)}
                      title="Modifier"
                      className="p-1.5 rounded-xl text-[#6B746E] hover:text-[#1F2421] hover:bg-[#EAE4DC]/70 transition cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(`Supprimer « ${it.title} » ?`)) {
                          void handleDelete(it.id);
                        }
                      }}
                      title="Supprimer"
                      className="p-1.5 rounded-xl text-[#9DA6A0] hover:text-[#B93838] hover:bg-[#FDECEC] transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Modal */}
      {modalOpen && (
        <FurnishingModal
          item={editingItem}
          defaultCategory={categoryFilter === 'all' ? 'canape' : categoryFilter}
          initialUrl={modalInitialUrl}
          rooms={rooms}
          constraints={constraints}
          onClose={() => setModalOpen(false)}
          onSaved={async (msg) => {
            await loadData();
            onToast(msg);
          }}
          onDeleted={handleDelete}
        />
      )}

      {/* Photo Lightbox */}
      {zoomImage && (
        <div
          onClick={() => setZoomImage(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setZoomImage(null)}
            aria-label="Fermer la photo"
            className="absolute top-[max(1rem,env(safe-area-inset-top))] right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-4xl max-h-[88dvh] flex flex-col items-center gap-2"
          >
            <img
              src={zoomImage.src}
              alt={zoomImage.title}
              className="max-w-full max-h-[80dvh] rounded-2xl shadow-2xl object-contain bg-white"
            />
            <span className="text-white/90 text-xs font-medium text-center">{zoomImage.title}</span>
          </div>
        </div>
      )}
    </div>
  );
}
