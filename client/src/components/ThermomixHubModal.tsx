import { useEffect, useState, type FormEvent } from 'react';
import {
  BookOpen,
  Calendar,
  Check,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShoppingCart,
  Sparkles,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  CookidooCalendarDay,
  CookidooCollectionsResponse,
  CookidooSearchHit,
  CookidooStatus,
  ImportedRecipePreview,
} from '../types';
import { useModalBehavior } from '../utils/ui';

function NotConfiguredBanner({ onConfigure }: { onConfigure: () => void }) {
  return (
    <div className="p-5 rounded-2xl bg-[#FAF8F5] border border-[#EAE4DC] text-center space-y-3">
      <div className="w-11 h-11 rounded-2xl bg-[#EEF5F1] text-[#3D7A5E] flex items-center justify-center mx-auto text-xl">
        🍲
      </div>
      <div>
        <h4 className="font-semibold text-sm text-[#1F2421]">
          Connecte ton compte Cookidoo pour activer cette vue
        </h4>
        <p className="text-xs text-[#6B746E] mt-1 max-w-md mx-auto">
          Une fois ton Thermomix et ton compte <strong>cookidoo.fr</strong> configurés dans les
          Réglages, tu pourras chercher dans le catalogue Cookidoo, importer « Ma semaine », tes
          collections et synchroniser la liste de courses directement ici.
        </p>
      </div>
      <button
        type="button"
        onClick={onConfigure}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs font-semibold transition cursor-pointer"
      >
        <Settings className="w-3.5 h-3.5" />
        Configurer Cookidoo dans Réglages
      </button>
    </div>
  );
}

interface ThermomixHubModalProps {
  onClose: () => void;
  onRecipesChanged: () => Promise<void>;
  onOpenSettings: () => void;
  onGoToShopping: () => void;
  onToast: (msg: string) => void;
}

type HubTab = 'url' | 'text' | 'search' | 'account';

export function ThermomixHubModal({
  onClose,
  onRecipesChanged,
  onOpenSettings,
  onGoToShopping,
  onToast,
}: ThermomixHubModalProps) {
  useModalBehavior(onClose);
  const [tab, setTab] = useState<HubTab>('url');
  const [status, setStatus] = useState<CookidooStatus | null>(null);

  // URL import state
  const [urlInput, setUrlInput] = useState('');
  const [urlLoading, setUrlLoading] = useState(false);
  const [urlError, setUrlError] = useState('');
  const [preview, setPreview] = useState<ImportedRecipePreview | null>(null);
  const [savingPreview, setSavingPreview] = useState(false);

  // Paste text import state
  const [pasteText, setPasteText] = useState('');
  const [pasteLoading, setPasteLoading] = useState(false);
  const [pasteError, setPasteError] = useState('');

  // Cookidoo catalog search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchHits, setSearchHits] = useState<CookidooSearchHit[]>([]);
  const [searchTotal, setSearchTotal] = useState<number | null>(null);
  const [importingId, setImportingId] = useState<string | null>(null);

  // Cookidoo calendar & collections state
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarDays, setCalendarDays] = useState<CookidooCalendarDay[]>([]);
  const [collections, setCollections] = useState<CookidooCollectionsResponse | null>(null);
  const [accountError, setAccountError] = useState('');
  const [syncingAction, setSyncingAction] = useState<string | null>(null);

  useEffect(() => {
    api
      .getCookidooStatus()
      .then((s) => setStatus(s))
      .catch(() => setStatus(null));
  }, []);

  async function handleAnalyzeUrl(e: FormEvent) {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setUrlLoading(true);
    setUrlError('');
    setPreview(null);
    try {
      const res = await api.importRecipeUrl(urlInput.trim());
      setPreview(res.preview);
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : 'Erreur lors de l’analyse');
    } finally {
      setUrlLoading(false);
    }
  }

  async function handleAnalyzeText(e: FormEvent) {
    e.preventDefault();
    if (!pasteText.trim()) return;
    setPasteLoading(true);
    setPasteError('');
    setPreview(null);
    try {
      const res = await api.parseRecipeText({ text: pasteText });
      setPreview(res.preview);
    } catch (err) {
      setPasteError(err instanceof Error ? err.message : 'Erreur d’analyse du texte');
    } finally {
      setPasteLoading(false);
    }
  }

  async function handleSavePreview() {
    if (!preview) return;
    setSavingPreview(true);
    try {
      await api.createRecipe({
        ...preview,
        is_thermomix: preview.is_thermomix,
      });
      await onRecipesChanged();
      onToast(`Recette « ${preview.title} » importée !`);
      setPreview(null);
      setUrlInput('');
      setPasteText('');
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur d’import';
      if (tab === 'text') setPasteError(msg);
      else setUrlError(msg);
    } finally {
      setSavingPreview(false);
    }
  }

  async function handleCookidooSearch(e: FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearchLoading(true);
    setSearchError('');
    try {
      const res = await api.searchCookidoo(searchQuery.trim());
      setSearchHits(res.recipes);
      setSearchTotal(res.total);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Recherche impossible');
    } finally {
      setSearchLoading(false);
    }
  }

  async function handleImportCookidoo(recipeId: string, addToMenu = false) {
    setImportingId(recipeId);
    try {
      const res = await api.importCookidooRecipe(recipeId, { addToMenu });
      await onRecipesChanged();
      setSearchHits((prev) =>
        prev.map((h) => (h.id === recipeId ? { ...h, alreadyImported: true } : h))
      );
      setCalendarDays((prev) =>
        prev.map((d) => ({
          ...d,
          recipes: d.recipes.map((r) => (r.id === recipeId ? { ...r, alreadyImported: true } : r)),
        }))
      );
      onToast(
        addToMenu
          ? `« ${res.recipe.title} » importée et ajoutée au menu !`
          : `« ${res.recipe.title} » importée depuis Cookidoo !`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Échec import Cookidoo');
    } finally {
      setImportingId(null);
    }
  }

  async function loadCookidooAccountData() {
    setCalendarLoading(true);
    setAccountError('');
    try {
      const [cal, cols] = await Promise.all([
        api.getCookidooCalendar(),
        api.getCookidooCollections(),
      ]);
      setCalendarDays(cal.days);
      setCollections(cols);
    } catch (err) {
      setAccountError(err instanceof Error ? err.message : 'Impossible de charger Cookidoo');
    } finally {
      setCalendarLoading(false);
    }
  }

  useEffect(() => {
    if (tab === 'account' && status?.configured && calendarDays.length === 0 && !collections) {
      loadCookidooAccountData();
    }
  }, [tab, status?.configured]);

  async function handleImportWeek() {
    setSyncingAction('week');
    try {
      const res = await api.importCookidooWeek();
      await onRecipesChanged();
      onToast(res.message);
      await loadCookidooAccountData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur import semaine');
    } finally {
      setSyncingAction(null);
    }
  }

  async function handleSyncShopping() {
    setSyncingAction('shopping');
    try {
      const res = await api.syncCookidooShopping();
      await onRecipesChanged();
      onToast(res.message);
      if (res.addedCount > 0 || res.mergedCount > 0) {
        onClose();
        onGoToShopping();
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur synchro courses');
    } finally {
      setSyncingAction(null);
    }
  }

  async function handleImportCustom(customId: string) {
    setImportingId(`custom:${customId}`);
    try {
      const res = await api.importCookidooCustomRecipe(customId);
      await onRecipesChanged();
      onToast(`Création « ${res.recipe.title} » importée !`);
      await loadCookidooAccountData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur import création');
    } finally {
      setImportingId(null);
    }
  }

  const openCookidooSettings = () => {
    onClose();
    onOpenSettings();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-t-3xl sm:rounded-2xl border border-[#EAE4DC] shadow-2xl w-full max-w-3xl max-h-[92dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#F1ECE5] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#E6F4EC] border border-[#BFE0CD] text-[#1E593D] flex items-center justify-center text-xl shrink-0">
              🍲
            </div>
            <div className="min-w-0">
              <h3 className="font-serif-display text-lg font-bold text-[#1F2421]">
                Thermomix &amp; Cookidoo
              </h3>
              <p className="text-xs text-[#6B746E] truncate">
                {status?.connected && status.profile ? (
                  <span className="text-[#2E5F48] font-medium">
                    Connecté à Cookidoo ({status.profile.username}
                    {status.profile.devices.length > 0
                      ? ` · ${status.profile.devices.join(', ')}`
                      : ''}
                    )
                  </span>
                ) : (
                  'Import par URL universel & connexion directe Cookidoo'
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-2 -mr-1 rounded-xl text-[#6B746E] hover:bg-[#F5F2EC] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-4 sm:px-5 pt-3 pb-2 border-b border-[#F1ECE5] bg-[#FAF8F5]/70 flex items-center gap-2 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'url', label: 'Importer par URL', icon: Globe },
              { id: 'text', label: 'Coller du texte', icon: FileText },
              { id: 'search', label: 'Catalogue Cookidoo', icon: Search },
              { id: 'account', label: 'Ma semaine & Collections', icon: Calendar },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setPreview(null);
                }}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-[#1F2421] text-white'
                    : 'bg-white border border-[#EAE4DC] text-[#4C554F] hover:border-[#3D7A5E]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {/* TAB 1: Universal URL Importer */}
          {tab === 'url' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[#EEF5F1]/70 border border-[#D4E6DC] text-xs text-[#2E5F48]">
                <strong>Fonctionne sans compte Cookidoo :</strong> colle le lien d’une recette{' '}
                <strong>Cookidoo</strong>, <strong>Cookomix</strong>,{' '}
                <strong>Espace Recettes Vorwerk</strong>, <strong>Yummix</strong>,{' '}
                <strong>Marmiton</strong> ou <strong>750g</strong>. Les ingrédients, quantités,
                rayons et étapes Thermomix sont extraits automatiquement.
              </div>

              <form onSubmit={handleAnalyzeUrl} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://cookidoo.fr/recipes/recipe/fr-FR/r... ou https://www.cookomix.com/..."
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E]"
                  required
                />
                <button
                  type="submit"
                  disabled={urlLoading}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-sm font-semibold transition cursor-pointer disabled:opacity-50"
                >
                  {urlLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  {urlLoading ? 'Analyse...' : 'Analyser'}
                </button>
              </form>

              {urlError && (
                <div className="p-3.5 rounded-xl bg-[#FDECEC] text-[#B93838] text-xs font-medium">
                  {urlError}
                </div>
              )}

              {preview && (
                <div className="rounded-2xl border border-[#C6DFD1] bg-[#FAF8F5] p-4 space-y-4">
                  {preview.warning && (
                    <div className="p-3 rounded-xl bg-[#FEF5E7] border border-[#F6DFB7] text-[#8E5B13] text-xs">
                      {preview.warning}
                    </div>
                  )}
                  <div className="flex items-start gap-3.5">
                    {preview.image_url ? (
                      <img
                        src={preview.image_url}
                        alt={preview.title}
                        className="w-20 h-20 rounded-xl object-cover shrink-0 border border-[#EAE4DC]"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-xl bg-white border border-[#EAE4DC] flex items-center justify-center text-3xl shrink-0">
                        {preview.emoji}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        {preview.is_thermomix && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E6F4EC] text-[#1E593D] border border-[#BFE0CD]">
                            Thermomix détecté
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white border border-[#EAE4DC] text-[#4C554F]">
                          {preview.category}
                        </span>
                      </div>
                      <h4 className="font-serif-display font-bold text-base text-[#1F2421]">
                        {preview.title}
                      </h4>
                      <p className="text-xs text-[#6B746E] mt-0.5">
                        {preview.base_servings} pers. · Prépa {preview.prep_minutes} min · Cuisson{' '}
                        {preview.cook_minutes} min · {preview.ingredients.length} ingrédients
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {preview.ingredients.slice(0, 10).map((ing, i) => (
                      <span
                        key={i}
                        className="px-2 py-0.5 rounded-lg bg-white border border-[#EAE4DC] text-xs text-[#3F4842]"
                      >
                        {ing.amount !== null ? `${ing.amount} ${ing.unit} ` : ''}
                        {ing.name}
                      </span>
                    ))}
                    {preview.ingredients.length > 10 && (
                      <span className="text-xs text-[#7A837D] px-1">
                        +{preview.ingredients.length - 10} autres
                      </span>
                    )}
                  </div>

                  {/* Preview & editable preparation steps before importing */}
                  <div className="space-y-1.5">
                    <label className="flex items-center justify-between text-xs font-semibold text-[#3F4842]">
                      <span>Étapes de préparation</span>
                      <span className="font-normal text-[#6B746E]">
                        {preview.steps.trim()
                          ? `${preview.steps.split('\n').filter((s) => s.trim()).length} étape(s) extraite(s)`
                          : 'Aucune étape extraite (tu peux les coller ici)'}
                      </span>
                    </label>
                    <textarea
                      rows={4}
                      value={preview.steps}
                      onChange={(e) =>
                        setPreview((prev) => (prev ? { ...prev, steps: e.target.value } : prev))
                      }
                      placeholder="1 étape par ligne (ex. Mettre les oignons dans le bol et hacher 5 sec / Vit. 5…)"
                      className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-xs text-[#1F2421] focus:outline-none focus:border-[#3D7A5E]"
                    />
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t border-[#EAE4DC]">
                    <button
                      type="button"
                      onClick={() => setPreview(null)}
                      className="px-3.5 py-2 rounded-xl text-xs font-medium text-[#6B746E] hover:bg-white cursor-pointer"
                    >
                      Annuler
                    </button>
                    <button
                      type="button"
                      disabled={savingPreview}
                      onClick={handleSavePreview}
                      className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {savingPreview ? 'Import...' : 'Importer cette recette'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Smart Copy-Paste Text Importer (works 100% offline / behind corporate proxy) */}
          {tab === 'text' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[#EEF5F1]/70 border border-[#D4E6DC] text-xs text-[#2E5F48]">
                <strong>Import instantané hors-ligne :</strong> copie-colle directement le texte
                d’une recette (depuis Cookidoo, un blog, un PDF ou WhatsApp). Les quantités, unités,
                rayons et étapes Thermomix sont reconnus automatiquement.
              </div>

              <form onSubmit={handleAnalyzeText} className="space-y-3">
                <textarea
                  rows={8}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={`Blanquette de veau au Thermomix\nPour 4 personnes\n\nIngrédients\n600 g de veau\n2 carottes\n200 g de champignons de Paris\n20 cl de crème fraîche\n\nPréparation\n1. Mettre l'oignon dans le bol et hacher 5 sec / Vit. 5.\n2. Ajouter le veau et cuire 35 min / 100°C / Sens inverse / Vit. mijotage.`}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDD6CC] text-xs sm:text-sm focus:outline-none focus:border-[#3D7A5E]"
                  required
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={pasteLoading}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-sm font-semibold transition cursor-pointer disabled:opacity-50"
                  >
                    {pasteLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    Analyser le texte
                  </button>
                </div>
              </form>

              {pasteError && (
                <div className="p-3 rounded-xl bg-[#FDECEC] text-[#B93838] text-xs font-medium">
                  {pasteError}
                </div>
              )}

              {preview && (
                <div className="rounded-2xl border border-[#C6DFD1] bg-[#FAF8F5] p-4 space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="w-14 h-14 rounded-xl bg-white border border-[#EAE4DC] flex items-center justify-center text-2xl shrink-0">
                      {preview.emoji}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        {preview.is_thermomix && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E6F4EC] text-[#1E593D] border border-[#BFE0CD]">
                            Thermomix détecté
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white border border-[#EAE4DC] text-[#4C554F]">
                          {preview.category}
                        </span>
                      </div>
                      <h4 className="font-serif-display font-bold text-base text-[#1F2421]">
                        {preview.title}
                      </h4>
                      <p className="text-xs text-[#6B746E] mt-0.5">
                        {preview.base_servings} pers. · {preview.ingredients.length} ingrédients ·{' '}
                        {preview.steps ? preview.steps.split('\n').length : 0} étapes
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {preview.ingredients.map((ing, i) => (
                      <span
                        key={i}
                        className="px-2 py-0.5 rounded-lg bg-white border border-[#EAE4DC] text-xs text-[#3F4842]"
                      >
                        {ing.amount !== null ? `${ing.amount} ${ing.unit} ` : ''}
                        {ing.name}
                      </span>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    <label className="flex items-center justify-between text-xs font-semibold text-[#3F4842]">
                      <span>Étapes de préparation</span>
                      <span className="font-normal text-[#6B746E]">
                        {preview.steps.trim()
                          ? `${preview.steps.split('\n').filter((s) => s.trim()).length} étape(s) extraite(s)`
                          : 'Aucune étape détectée (tu peux les coller ici)'}
                      </span>
                    </label>
                    <textarea
                      rows={4}
                      value={preview.steps}
                      onChange={(e) =>
                        setPreview((prev) => (prev ? { ...prev, steps: e.target.value } : prev))
                      }
                      placeholder="1 étape par ligne…"
                      className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-xs text-[#1F2421] focus:outline-none focus:border-[#3D7A5E]"
                    />
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t border-[#EAE4DC]">
                    <button
                      type="button"
                      onClick={() => setPreview(null)}
                      className="px-3.5 py-2 rounded-xl text-xs font-medium text-[#6B746E] hover:bg-white cursor-pointer"
                    >
                      Annuler
                    </button>
                    <button
                      type="button"
                      disabled={savingPreview}
                      onClick={handleSavePreview}
                      className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {savingPreview ? 'Import...' : 'Importer cette recette'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Direct Cookidoo Catalog Search */}
          {tab === 'search' &&
            (!status?.configured ? (
              <NotConfiguredBanner onConfigure={openCookidooSettings} />
            ) : (
              <div className="space-y-4">
                <form onSubmit={handleCookidooSearch} className="flex gap-2">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Rechercher sur Cookidoo (ex. blanquette, risotto, pâte brisée, velouté)..."
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E]"
                    required
                  />
                  <button
                    type="submit"
                    disabled={searchLoading}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {searchLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Search className="w-4 h-4" />
                    )}
                    Chercher
                  </button>
                </form>

                {searchError && (
                  <div className="p-3 rounded-xl bg-[#FDECEC] text-[#B93838] text-xs font-medium">
                    {searchError}
                  </div>
                )}

                {searchTotal !== null && (
                  <p className="text-xs text-[#6B746E]">
                    {searchTotal} recette{searchTotal > 1 ? 's' : ''} trouvée
                    {searchTotal > 1 ? 's' : ''} sur Cookidoo
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {searchHits.map((hit) => (
                    <div
                      key={hit.id}
                      className="flex items-center gap-3 p-3 rounded-xl border border-[#EAE4DC] bg-[#FAF8F5]/60"
                    >
                      {hit.thumbnail || hit.image ? (
                        <img
                          src={hit.thumbnail || hit.image || ''}
                          alt={hit.name}
                          className="w-16 h-16 rounded-lg object-cover shrink-0 bg-white border border-[#EAE4DC]"
                        />
                      ) : (
                        <div className="w-16 h-16 rounded-lg bg-white border border-[#EAE4DC] flex items-center justify-center text-2xl shrink-0">
                          🍲
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-2">
                        <a
                          href={hit.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs font-semibold text-[#1F2421] hover:text-[#3D7A5E] line-clamp-2 inline-flex items-start gap-1"
                        >
                          <span>{hit.name}</span>
                          <ExternalLink className="w-3 h-3 shrink-0 mt-0.5 opacity-60" />
                        </a>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={importingId === hit.id}
                            onClick={() => handleImportCookidoo(hit.id, false)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                              hit.alreadyImported
                                ? 'bg-[#EEF5F1] text-[#2E5F48]'
                                : 'bg-[#3D7A5E] text-white hover:bg-[#2E5F48]'
                            }`}
                          >
                            {importingId === hit.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : hit.alreadyImported ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Download className="w-3 h-3" />
                            )}
                            {hit.alreadyImported ? 'Importée' : 'Importer'}
                          </button>

                          <button
                            type="button"
                            disabled={importingId === hit.id}
                            onClick={() => handleImportCookidoo(hit.id, true)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-white border border-[#DDD6CC] text-[#1F2421] hover:border-[#3D7A5E] cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            Menu
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}

          {/* TAB 3: Cookidoo "Ma semaine", Collections & Shopping Sync */}
          {tab === 'account' &&
            (!status?.configured ? (
              <NotConfiguredBanner onConfigure={openCookidooSettings} />
            ) : (
              <div className="space-y-5">
                {/* Quick sync actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-2xl bg-[#EEF5F1] border border-[#CBE1D5]">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={syncingAction !== null}
                      onClick={handleImportWeek}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                    >
                      {syncingAction === 'week' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Calendar className="w-3.5 h-3.5" />
                      )}
                      Importer « Ma semaine » au menu
                    </button>
                    <button
                      type="button"
                      disabled={syncingAction !== null}
                      onClick={handleSyncShopping}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1F2421] hover:bg-[#343C37] text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                    >
                      {syncingAction === 'shopping' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ShoppingCart className="w-3.5 h-3.5" />
                      )}
                      Importer liste de courses Cookidoo
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={calendarLoading}
                    onClick={loadCookidooAccountData}
                    className="p-2 rounded-xl bg-white border border-[#D4E6DC] text-[#2E5F48] hover:bg-[#FAF8F5] cursor-pointer"
                    title="Actualiser"
                  >
                    <RefreshCw className={`w-4 h-4 ${calendarLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {accountError && (
                  <div className="p-3 rounded-xl bg-[#FDECEC] text-[#B93838] text-xs font-medium">
                    {accountError}
                  </div>
                )}

                {calendarLoading ? (
                  <div className="py-10 text-center text-xs text-[#6B746E]">
                    Synchronisation avec Cookidoo…
                  </div>
                ) : (
                  <>
                    {/* Weekly calendar */}
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[#3D7A5E] mb-2">
                        Ma semaine sur Cookidoo
                      </h4>
                      {calendarDays.every((d) => d.recipes.length === 0) ? (
                        <p className="text-xs text-[#6B746E] p-4 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC]">
                          Aucune recette planifiée cette semaine dans ton calendrier Cookidoo.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {calendarDays
                            .filter((d) => d.recipes.length > 0)
                            .map((day) => (
                              <div
                                key={day.id}
                                className="p-3 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC] space-y-2"
                              >
                                <div className="text-xs font-bold text-[#1F2421]">{day.title}</div>
                                <div className="space-y-1.5">
                                  {day.recipes.map((r) => (
                                    <div
                                      key={r.id}
                                      className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-[#EFEAE2]"
                                    >
                                      <span className="text-xs font-semibold text-[#1F2421] truncate">
                                        {r.name}
                                      </span>
                                      <button
                                        type="button"
                                        disabled={importingId === r.id}
                                        onClick={() => handleImportCookidoo(r.id, true)}
                                        className="shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#EEF5F1] text-[#2E5F48] hover:bg-[#3D7A5E] hover:text-white cursor-pointer"
                                      >
                                        {r.alreadyImported ? 'Maj + Menu' : 'Importer'}
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>

                    {/* Custom recipes ("Mes créations") */}
                    {collections && collections.customRecipes.length > 0 && (
                      <div>
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[#3D7A5E] mb-2">
                          Mes créations Cookidoo ({collections.customRecipes.length})
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {collections.customRecipes.map((cr) => (
                            <div
                              key={cr.id}
                              className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC]"
                            >
                              <span className="text-xs font-semibold text-[#1F2421] truncate">
                                {cr.name}
                              </span>
                              <button
                                type="button"
                                disabled={importingId === `custom:${cr.id}`}
                                onClick={() => handleImportCustom(cr.id)}
                                className="shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white border border-[#DDD6CC] hover:border-[#3D7A5E] cursor-pointer"
                              >
                                {cr.alreadyImported ? 'Actualiser' : 'Importer'}
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Collections */}
                    {collections &&
                      (collections.customCollections.length > 0 ||
                        collections.managedCollections.length > 0) && (
                        <div>
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[#3D7A5E] mb-2 flex items-center gap-1.5">
                            <BookOpen className="w-3.5 h-3.5" />
                            Mes collections Cookidoo
                          </h4>
                          <div className="space-y-2.5">
                            {[...collections.customCollections, ...collections.managedCollections]
                              .slice(0, 8)
                              .map((col) => {
                                const recs = col.chapters.flatMap((ch) => ch.recipes);
                                return (
                                  <div
                                    key={col.id}
                                    className="p-3 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC]"
                                  >
                                    <div className="text-xs font-bold text-[#1F2421] mb-2">
                                      {col.name} ({recs.length})
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                      {recs.slice(0, 8).map((r) => (
                                        <button
                                          key={r.id}
                                          type="button"
                                          disabled={importingId === r.id}
                                          onClick={() => handleImportCookidoo(r.id, false)}
                                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#E5DFD6] hover:border-[#3D7A5E] text-[11px] font-medium text-[#1F2421] cursor-pointer"
                                        >
                                          <Download className="w-3 h-3 text-[#3D7A5E]" />
                                          {r.name}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                );
                              })}
                          </div>
                        </div>
                      )}
                  </>
                )}
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
