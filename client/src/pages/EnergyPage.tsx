import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  Flame,
  Gauge,
  Leaf,
  Link2,
  Moon,
  Plus,
  RefreshCw,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../api/client';
import type { EnergyAnalytics, EnergyApiConfig, EnergyTariff, ToastAction } from '../types';

interface EnergyPageProps {
  onToast: (msg: string, action?: ToastAction) => void;
}

type EnergySubTab = 'compare' | 'conso' | 'tariffs';

const HC_PRESETS = [
  { label: '22h00 – 06h00 (classique)', value: '22:00-06:00' },
  { label: '22h30 – 06h30', value: '22:30-06:30' },
  { label: '23h00 – 07h00', value: '23:00-07:00' },
  { label: '23h30 – 07h30', value: '23:30-07:30' },
  { label: 'Méridiennes (00h30-06h30 + 12h30-14h30)', value: '00:30-06:30,12:30-14:30' },
];

const KVA_OPTIONS = [3, 6, 9, 12];

const DOW_ROWS = [
  { dow: 1, label: 'Lun' },
  { dow: 2, label: 'Mar' },
  { dow: 3, label: 'Mer' },
  { dow: 4, label: 'Jeu' },
  { dow: 5, label: 'Ven' },
  { dow: 6, label: 'Sam' },
  { dow: 0, label: 'Dim' },
];

function formatShortFrDate(iso: string | null): string {
  if (!iso) return '—';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0].slice(2)}`;
}

function formatSyncTimestamp(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function EnergyPage({ onToast }: EnergyPageProps) {
  const [subTab, setSubTab] = useState<EnergySubTab>('compare');
  const [analytics, setAnalytics] = useState<EnergyAnalytics | null>(null);
  const [tariffs, setTariffs] = useState<EnergyTariff[]>([]);
  const [apiConfig, setApiConfig] = useState<EnergyApiConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Simulator parameters
  const [hcRanges, setHcRanges] = useState('22:00-06:00');
  const [powerKva, setPowerKva] = useState<number>(6);
  const [bonusDay, setBonusDay] = useState<number>(3);
  const [shiftPct, setShiftPct] = useState<number>(0);
  const [redReductionPct, setRedReductionPct] = useState<number>(0);
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  // Linky auto-sync form state (Conso API / MyElectricalData)
  const [drawerMode, setDrawerMode] = useState<'linky' | 'csv'>('linky');
  const [apiProvider, setApiProvider] = useState<'conso_api' | 'myelectricaldata'>('conso_api');
  const [apiPrm, setApiPrm] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [apiDays, setApiDays] = useState<number>(90);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(true);
  const [syncingLinky, setSyncingLinky] = useState(false);

  // Clean progressive disclosure toggles
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [showSimulator, setShowSimulator] = useState(false);
  const [showAllOffers, setShowAllOffers] = useState(false);
  const [expandedOfferIds, setExpandedOfferIds] = useState<Record<number, boolean>>({});
  const [showAdvancedConso, setShowAdvancedConso] = useState(false);
  const [syncingTempo, setSyncingTempo] = useState(false);

  // Touch-friendly tap-to-inspect states for charts
  const [selectedHour, setSelectedHour] = useState<number | null>(null);
  const [selectedHeat, setSelectedHeat] = useState<{ dow: number; hour: number } | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  // Custom tariff form
  const [showAddTariff, setShowAddTariff] = useState(false);
  const [tName, setTName] = useState('');
  const [tProvider, setTProvider] = useState('');
  const [tType, setTType] = useState<'base' | 'hphc' | 'tempo' | 'weekend'>('base');
  const [tKva, setTKva] = useState(6);
  const [tSub, setTSub] = useState('15.86');
  const [tBase, setTBase] = useState('0.1950');
  const [tHp, setTHp] = useState('0.2100');
  const [tHc, setTHc] = useState('0.1580');
  const [tWeekend, setTWeekend] = useState('0.1550');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const [an, tf, cfg] = await Promise.all([
        api.getEnergyAnalytics({
          from: dateFrom || undefined,
          to: dateTo || undefined,
          hcRanges,
          shiftPct,
          redReductionPct,
          powerKva,
          bonusDay,
        }),
        api.getEnergyTariffs(),
        api.getEnergyApiConfig(),
      ]);
      setAnalytics(an);
      setTariffs(tf.tariffs);
      setApiConfig(cfg);
      setApiProvider(cfg.provider || 'conso_api');
      setApiPrm((prev) => prev || cfg.prm || '');
      setAutoSyncEnabled(cfg.autoSync !== false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur chargement énergie');
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, hcRanges, shiftPct, redReductionPct, powerKva, bonusDay, onToast]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  async function handleLinkySync(e?: FormEvent, quickDays?: number) {
    if (e) e.preventDefault();
    const prmClean = (apiPrm || apiConfig?.prm || '').replace(/\s+/g, '');
    const tokenClean = apiToken.trim();
    if (!prmClean || (!tokenClean && !apiConfig?.tokenConfigured)) {
      onToast('Renseigne ton PRM (14 chiffres) et ton token conso.boris.sh.');
      setDrawerMode('linky');
      setShowImportPanel(true);
      return;
    }
    setSyncingLinky(true);
    try {
      const res = await api.syncEnergyApi({
        provider: apiProvider,
        prm: prmClean,
        token: tokenClean || undefined,
        days: quickDays ?? apiDays,
        autoSync: autoSyncEnabled,
      });
      setApiToken('');
      setShowImportPanel(false);
      setSubTab('compare');
      onToast(
        `Linky synchronisé : ${res.result.loadCurvePoints.toLocaleString('fr-FR')} pts (30 min) · ${res.result.dailyDays} j !`
      );
      await loadAnalytics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur de synchronisation Linky');
      await loadAnalytics();
    } finally {
      setSyncingLinky(false);
    }
  }

  async function handleToggleAutoSync(next: boolean) {
    setAutoSyncEnabled(next);
    try {
      await api.saveEnergyApiConfig({ autoSync: next });
      onToast(next ? 'Synchro auto chaque matin (8h) activée.' : 'Synchro auto quotidienne mise en pause.');
      await loadAnalytics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const text = await file.text();
      const res = await api.importEnergyData(text);
      const s = res.summary;
      onToast(
        s.kind === 'load_curve'
          ? `CSV importé : ${s.insertedReadings.toLocaleString('fr-FR')} points sur ${s.insertedDays} jours !`
          : `Données ${s.kind === 'pmax' ? 'Pmax' : 'journalières'} importées (${s.insertedDays} j) !`
      );
      setShowImportPanel(false);
      setSubTab('compare');
      await loadAnalytics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Échec de l’import du fichier CSV');
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleSeedDemo() {
    setBusy(true);
    try {
      const res = await api.seedDemoEnergy();
      onToast(`Données démo chargées (${res.summary.insertedDays} jours).`);
      setShowImportPanel(false);
      setSubTab('compare');
      await loadAnalytics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur génération démo');
    } finally {
      setBusy(false);
    }
  }

  async function handleClearData(onlyDemo: boolean) {
    if (
      !onlyDemo &&
      !window.confirm('Effacer définitivement toutes tes données de consommation importées ?')
    ) {
      return;
    }
    setBusy(true);
    try {
      await api.clearEnergyData(onlyDemo);
      onToast(onlyDemo ? 'Données démo supprimées.' : 'Toutes les données énergie ont été effacées.');
      await loadAnalytics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur suppression');
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncTempo() {
    setSyncingTempo(true);
    try {
      const res = await api.syncTempoCalendar();
      onToast(`Calendrier EDF Tempo mis à jour (${res.result.synced} jours).`);
      await loadAnalytics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur synchro Tempo');
    } finally {
      setSyncingTempo(false);
    }
  }

  async function handleSetCurrentTariff(id: number) {
    try {
      await api.setCurrentEnergyTariff(id);
      onToast('Contrat actuel mis à jour !');
      await loadAnalytics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleCreateTariff(e: FormEvent) {
    e.preventDefault();
    if (!tName.trim()) return;
    try {
      await api.createEnergyTariff({
        name: tName.trim(),
        provider: tProvider.trim() || 'Personnalisé',
        type: tType,
        power_kva: tKva,
        subscription_monthly: Number(tSub.replace(',', '.')) || 15.86,
        price_base: tType === 'base' ? Number(tBase.replace(',', '.')) : null,
        price_hp: tType === 'hphc' || tType === 'weekend' ? Number(tHp.replace(',', '.')) : null,
        price_hc: tType === 'hphc' ? Number(tHc.replace(',', '.')) : null,
        price_weekend: tType === 'weekend' ? Number(tWeekend.replace(',', '.')) : null,
        hc_ranges: hcRanges,
      });
      setTName('');
      setTProvider('');
      setShowAddTariff(false);
      onToast('Offre personnalisée ajoutée !');
      await loadAnalytics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur création tarif');
    }
  }

  async function handleDeleteTariff(id: number) {
    try {
      await api.deleteEnergyTariff(id);
      onToast('Offre supprimée.');
      await loadAnalytics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  const maxHourlyW = Math.max(1, ...(analytics?.hourlyProfile.map((h) => h.avgPowerW) || [1]));
  const maxHeatW = Math.max(1, ...(analytics?.heatmap.map((c) => c.avgPowerW) || [1]));
  const maxDailyKwh = Math.max(1, ...(analytics?.dailySeries.map((d) => d.kwh) || [1]));

  const hasData = Boolean(analytics?.hasData);
  const linkyConnected = Boolean(apiConfig?.tokenConfigured && apiConfig?.prm);
  const simModified =
    shiftPct > 0 || redReductionPct > 0 || Boolean(dateFrom) || Boolean(dateTo) || powerKva !== 6;

  // Build visible offers list: Top 5 + always keep current contract visible
  const rankedOffers = analytics?.tariffs || [];
  const visibleOffers = showAllOffers
    ? rankedOffers
    : rankedOffers.filter((t, idx) => idx < 5 || t.isCurrent);
  const hiddenOffersCount = Math.max(0, rankedOffers.length - visibleOffers.length);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Hidden global file input — 1-click CSV upload from anywhere on the page */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.txt,.json"
        onChange={(e) => void handleFileUpload(e)}
        className="hidden"
      />

      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h1 className="hidden lg:flex font-serif-display text-3xl font-bold text-[#1F2421] items-center gap-2.5">
            <Zap className="w-7 h-7 text-[#D4942A]" />
            Suivi Énergie
          </h1>
          <p className="text-xs sm:text-sm text-[#5D6660] lg:mt-0.5 truncate">
            {hasData && analytics
              ? `${linkyConnected && autoSyncEnabled ? 'Linky auto (8h) · ' : ''}${analytics.summary.totalDays} j (${formatShortFrDate(analytics.summary.dateFrom)} → ${formatShortFrDate(analytics.summary.dateTo)})`
              : 'Connecte Linky (synchro auto chaque matin) ou importe un CSV'}
          </p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowImportPanel((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
              showImportPanel
                ? 'bg-[#EEF5F1] border-[#3D7A5E] text-[#24533E]'
                : 'bg-white border-[#EAE4DC] text-[#3F4842] hover:border-[#3D7A5E]'
            }`}
            title="Connexion Linky auto, import CSV et gestion des données"
          >
            <Link2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            <span className="hidden sm:inline">{linkyConnected ? 'Linky & CSV' : 'CSV / Options'}</span>
          </button>

          {linkyConnected ? (
            <button
              type="button"
              disabled={syncingLinky}
              onClick={() => void handleLinkySync(undefined, 14)}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs sm:text-sm font-semibold shadow-sm transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${syncingLinky ? 'animate-spin' : ''}`} />
              <span>{syncingLinky ? 'Synchro…' : 'Synchroniser'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDrawerMode('linky');
                setShowImportPanel(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs sm:text-sm font-semibold shadow-sm transition cursor-pointer"
            >
              <Zap className="w-4 h-4" />
              <span>Connecter Linky</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Linky Auto-Sync & CSV Drawer */}
      {showImportPanel && (
        <div className="bg-white rounded-2xl border border-[#C6DFD1] p-4 sm:p-5 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex p-1 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC]">
              <button
                type="button"
                onClick={() => setDrawerMode('linky')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  drawerMode === 'linky'
                    ? 'bg-[#1F2421] text-white'
                    : 'text-[#5D6660] hover:text-[#1F2421]'
                }`}
              >
                <Zap className="w-3.5 h-3.5" />
                Synchro auto Linky
              </button>
              <button
                type="button"
                onClick={() => setDrawerMode('csv')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  drawerMode === 'csv'
                    ? 'bg-[#1F2421] text-white'
                    : 'text-[#5D6660] hover:text-[#1F2421]'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                CSV &amp; Données
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowImportPanel(false)}
              aria-label="Fermer"
              className="p-1.5 rounded-lg text-[#6B746E] hover:bg-[#F5F2EC] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {drawerMode === 'linky' ? (
            <form onSubmit={(e) => void handleLinkySync(e)} className="space-y-3.5">
              <div className="p-3.5 rounded-xl bg-[#F5FAF7] border border-[#D4E6DC] text-xs text-[#3C5B4B] space-y-1.5">
                <div className="font-bold text-[#24533E]">
                  Connexion automatique au pas 30 min (gratuit, sans SIRET, sans extension Chrome) :
                </div>
                <ol className="list-decimal pl-4 space-y-1 leading-relaxed">
                  <li>
                    Ouvre{' '}
                    <a
                      href="https://conso.boris.sh"
                      target="_blank"
                      rel="noreferrer"
                      className="font-bold text-[#24533E] underline inline-flex items-center gap-0.5"
                    >
                      conso.boris.sh
                      <ExternalLink className="w-3 h-3" />
                    </a>{' '}
                    et clique <strong>Obtenir un token</strong> (consentement officiel via ton compte Enedis).
                  </li>
                  <li>
                    Colle ton <strong>n° PRM (14 chiffres)</strong> et ton <strong>Token</strong> ci-dessous :
                    Ben’Ménage récupère ton historique 30 min tout de suite, puis se synchronise{' '}
                    <strong>automatiquement chaque matin dès 8h00</strong>.
                  </li>
                </ol>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#4C554F] mb-1">
                    N° PRM / PDL (14 chiffres)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={apiPrm}
                    onChange={(e) => setApiPrm(e.target.value)}
                    placeholder="Ex. 21362952201297"
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#4C554F] mb-1">
                    Token API {apiConfig?.tokenConfigured ? '(déjà enregistré)' : '*'}
                  </label>
                  <input
                    type="password"
                    value={apiToken}
                    onChange={(e) => setApiToken(e.target.value)}
                    placeholder={
                      apiConfig?.tokenConfigured
                        ? 'Laisse vide pour conserver'
                        : 'Colle ton token conso.boris.sh'
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#4C554F] mb-1">
                    Historique à récupérer
                  </label>
                  <select
                    value={apiDays}
                    onChange={(e) => setApiDays(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
                  >
                    <option value={14}>14 derniers jours (rapide)</option>
                    <option value={30}>30 derniers jours (30 min)</option>
                    <option value={90}>90 derniers jours (30 min)</option>
                    <option value={365}>1 an (90 j en 30 min + 1 an/j)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#4C554F] mb-1">
                    Passerelle
                  </label>
                  <select
                    value={apiProvider}
                    onChange={(e) =>
                      setApiProvider(e.target.value as 'conso_api' | 'myelectricaldata')
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
                  >
                    <option value="conso_api">Conso API (conso.boris.sh)</option>
                    <option value="myelectricaldata">MyElectricalData</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#2E3530] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSyncEnabled}
                    onChange={(e) => void handleToggleAutoSync(e.target.checked)}
                    className="w-4 h-4 accent-[#3D7A5E]"
                  />
                  Synchroniser automatiquement chaque matin (08h00)
                </label>

                <button
                  type="submit"
                  disabled={syncingLinky}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs font-semibold shadow-sm cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingLinky ? 'animate-spin' : ''}`} />
                  {syncingLinky
                    ? 'Synchronisation en cours…'
                    : linkyConnected
                      ? 'Enregistrer & synchroniser'
                      : 'Connecter & synchroniser'}
                </button>
              </div>

              {apiConfig?.lastSyncAt && (
                <div
                  className={`px-3 py-2 rounded-xl text-xs flex flex-wrap items-center justify-between gap-2 ${
                    apiConfig.lastSyncStatus?.startsWith('error:')
                      ? 'bg-[#FDECEC] text-[#B93838] border border-[#F8D0D0]'
                      : 'bg-[#FAF8F5] text-[#4C554F] border border-[#EAE4DC]'
                  }`}
                >
                  <span>
                    Dernière synchro : <strong>{formatSyncTimestamp(apiConfig.lastSyncAt)}</strong>
                  </span>
                  <span>
                    {apiConfig.lastSyncStatus?.startsWith('error:')
                      ? apiConfig.lastSyncStatus.replace(/^error:\s*/i, '')
                      : apiConfig.lastSyncSummary || 'OK'}
                  </span>
                </div>
              )}
            </form>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC]">
              <div className="space-y-2">
                <p className="text-xs text-[#5D6660]">
                  Tu peux aussi importer manuellement un fichier CSV Enedis (courbe 30 min, conso
                  journalière ou Pmax) ou actualiser le calendrier EDF Tempo.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Importer un CSV
                  </button>
                  <button
                    type="button"
                    disabled={syncingTempo}
                    onClick={() => void handleSyncTempo()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#DDD6CC] hover:border-[#3D7A5E] text-xs font-semibold text-[#3F4842] cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingTempo ? 'animate-spin' : ''}`} />
                    Jours Tempo EDF
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSeedDemo()}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white border border-[#DDD6CC] text-xs font-semibold text-[#8E5B0E] cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Démo 90 j
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleClearData(true)}
                  className="text-xs text-[#6B746E] hover:underline cursor-pointer"
                >
                  Retirer démo
                </button>
                <span className="text-[#D4CCC1]">·</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleClearData(false)}
                  className="text-xs font-semibold text-[#B93838] hover:underline cursor-pointer"
                >
                  Tout effacer
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Clean 3-tab navigation (only when data exists or on tariffs) */}
      {(hasData || subTab === 'tariffs') && (
        <div className="inline-flex p-1 rounded-xl bg-white border border-[#EAE4DC] shadow-[0_1px_2px_rgba(31,36,33,0.03)] max-w-full overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'compare' as const, label: 'Comparateur', icon: Award },
              { id: 'conso' as const, label: 'Ma conso', icon: BarChart3 },
              { id: 'tariffs' as const, label: `Mes offres (${tariffs.length})`, icon: Sliders },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold shrink-0 transition cursor-pointer ${
                  active ? 'bg-[#1F2421] text-white' : 'text-[#5D6660] hover:text-[#1F2421]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Loading state */}
      {loading && !analytics && (
        <div className="py-16 flex flex-col items-center justify-center text-[#6B746E] gap-2">
          <div className="w-7 h-7 rounded-lg border-2 border-[#3D7A5E] border-t-transparent animate-spin" />
          <span className="text-xs">Analyse de ta consommation…</span>
        </div>
      )}

      {/* Empty State: Simple 2-step Linky Auto-Sync Onboarding */}
      {!loading && analytics && !hasData && subTab !== 'tariffs' && (
        <div className="bg-white rounded-2xl border border-[#EAE4DC] p-5 sm:p-7 max-w-2xl mx-auto space-y-5">
          <div className="text-center space-y-1.5">
            <div className="w-12 h-12 rounded-2xl bg-[#FFF5E2] text-[#D4942A] flex items-center justify-center mx-auto">
              <Zap className="w-6 h-6" />
            </div>
            <h2 className="font-serif-display text-xl sm:text-2xl font-bold text-[#1F2421]">
              Connecte ton Linky en 30 secondes
            </h2>
            <p className="text-xs sm:text-sm text-[#5D6660] max-w-md mx-auto">
              Ben’Ménage récupère ta courbe <strong>30 min</strong> immédiatement puis se met à jour{' '}
              <strong>automatiquement chaque matin</strong>.
            </p>
          </div>

          <form onSubmit={(e) => void handleLinkySync(e)} className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[#F5FAF7] border border-[#CFE4D8] text-xs text-[#3C5B4B] space-y-1">
              <div>
                <strong>1.</strong> Ouvre{' '}
                <a
                  href="https://conso.boris.sh"
                  target="_blank"
                  rel="noreferrer"
                  className="font-bold text-[#24533E] underline inline-flex items-center gap-0.5"
                >
                  conso.boris.sh
                  <ExternalLink className="w-3 h-3" />
                </a>{' '}
                → clique <strong>Obtenir un token</strong> (gratuit, officiel via ton compte Enedis).
              </div>
              <div>
                <strong>2.</strong> Colle ton <strong>PRM (14 chiffres)</strong> et ton{' '}
                <strong>Token</strong> ci-dessous :
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                inputMode="numeric"
                value={apiPrm}
                onChange={(e) => setApiPrm(e.target.value)}
                placeholder="N° PRM / PDL (14 chiffres)"
                className="px-3.5 py-2.5 rounded-xl border border-[#DDD6CC] text-sm"
                required
              />
              <input
                type="password"
                value={apiToken}
                onChange={(e) => setApiToken(e.target.value)}
                placeholder="Token conso.boris.sh"
                className="px-3.5 py-2.5 rounded-xl border border-[#DDD6CC] text-sm"
                required={!apiConfig?.tokenConfigured}
              />
            </div>

            <button
              type="submit"
              disabled={syncingLinky}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-sm font-semibold shadow-sm cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${syncingLinky ? 'animate-spin' : ''}`} />
              {syncingLinky
                ? 'Récupération de ta courbe 30 min…'
                : 'Connecter & synchroniser (synchro auto chaque matin)'}
            </button>
          </form>

          <div className="pt-3 border-t border-[#F1ECE5] flex flex-wrap items-center justify-center gap-4 text-xs">
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 font-semibold text-[#3F4842] hover:text-[#3D7A5E] cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Ou importer un fichier CSV
            </button>
            <span className="text-[#D4CCC1]">·</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSeedDemo()}
              className="inline-flex items-center gap-1.5 font-semibold text-[#8E5B0E] hover:underline cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Tester avec des données démo
            </button>
          </div>
        </div>
      )}

      {/* ==================== TAB 1: COMPARATEUR ==================== */}
      {subTab === 'compare' && analytics && hasData && (
        <div className="space-y-4">
          {/* 1. Single Focal Hero Verdict Card */}
          {analytics.bestTariff && (
            <div className="bg-gradient-to-br from-[#EEF5F1] via-white to-[#FAF8F5] rounded-2xl border border-[#BFE0CD] p-4 sm:p-5 shadow-xs space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#2E5F48]">
                    <Award className="w-3.5 h-3.5" />
                    Meilleure offre pour ta consommation
                  </div>
                  <h2 className="font-serif-display text-xl sm:text-2xl font-bold text-[#1F2421] leading-snug">
                    {analytics.bestTariff.name}
                  </h2>
                  <p className="text-xs text-[#5D6660]">
                    {analytics.bestTariff.provider} · {powerKva} kVA ·{' '}
                    {analytics.bestTariff.effectivePricePerKwh.toFixed(3)} €/kWh tout compris
                  </p>
                </div>

                <div className="flex sm:flex-col items-baseline sm:items-end justify-between gap-1 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#DCECE3]">
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-serif-display text-2xl sm:text-3xl font-bold text-[#1F2421]">
                      {analytics.bestTariff.annualProjectedCost} €
                    </span>
                    <span className="text-xs font-medium text-[#6B746E]">/an</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#5D6660]">
                      ~{Math.round(analytics.bestTariff.annualProjectedCost / 12)} €/mois
                    </span>
                    {analytics.bestTariff.savingsVsCurrentAnnual > 0 && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#3D7A5E] text-white text-xs font-bold">
                        -{analytics.bestTariff.savingsVsCurrentAnnual} €/an
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Clean 3-stat mini summary strip */}
              <div className="pt-3 border-t border-[#DCECE3] grid grid-cols-3 gap-2 text-center sm:text-left">
                <div>
                  <div className="text-[10px] sm:text-[11px] text-[#5D6660]">Projection</div>
                  <div className="text-xs sm:text-sm font-bold text-[#1F2421]">
                    {analytics.summary.annualProjectedKwh.toLocaleString('fr-FR')} kWh/an
                  </div>
                </div>
                <div>
                  <div className="text-[10px] sm:text-[11px] text-[#5D6660]">Part HC / WE</div>
                  <div className="text-xs sm:text-sm font-bold text-[#2E5F48]">
                    {analytics.summary.hcSharePct}% HC · {analytics.summary.weekendSharePct}% WE
                  </div>
                </div>
                <div>
                  <div className="text-[10px] sm:text-[11px] text-[#5D6660]">Puissance max</div>
                  <div className="text-xs sm:text-sm font-bold text-[#1F2421]">
                    {analytics.powerAnalysis.maxPowerKw.toFixed(1)} kVA{' '}
                    <span className="text-[11px] font-semibold text-[#3D7A5E]">
                      ({analytics.powerAnalysis.recommendedKva} kVA)
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2. Sleek Collapsible Simulator Bar (closed by default to keep page light!) */}
          <div className="bg-white rounded-2xl border border-[#EAE4DC] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowSimulator((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-[#FCFAF7] transition cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Sliders className="w-4 h-4 text-[#3D7A5E] shrink-0" />
                <span className="text-xs sm:text-sm font-semibold text-[#1F2421] truncate">
                  Simuler mes paramètres
                </span>
                <span className="text-[11px] text-[#6B746E] hidden sm:inline">
                  ({powerKva} kVA · {hcRanges}
                  {shiftPct > 0 ? ` · +${shiftPct}% HC` : ''}
                  {redReductionPct > 0 ? ` · -${redReductionPct}% Rouges` : ''})
                </span>
                {simModified && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#EEF5F1] text-[#24533E] text-[10px] font-bold shrink-0">
                    Modifié
                  </span>
                )}
              </div>
              {showSimulator ? (
                <ChevronUp className="w-4 h-4 text-[#6B746E] shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#6B746E] shrink-0" />
              )}
            </button>

            {showSimulator && (
              <div className="px-4 pb-4 pt-2 border-t border-[#F1ECE5] space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#4C554F] mb-1.5">
                      Puissance compteur (kVA)
                    </label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {KVA_OPTIONS.map((kva) => (
                        <button
                          key={kva}
                          type="button"
                          onClick={() => setPowerKva(kva)}
                          className={`py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                            powerKva === kva
                              ? 'bg-[#3D7A5E] text-white border-[#3D7A5E]'
                              : 'bg-[#FAF8F5] text-[#4C554F] border-[#EAE4DC]'
                          }`}
                        >
                          {kva} kVA
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#4C554F] mb-1.5">
                      Plage Heures Creuses
                    </label>
                    <select
                      value={hcRanges}
                      onChange={(e) => setHcRanges(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] bg-[#FAF8F5] text-xs font-medium text-[#1F2421]"
                    >
                      {HC_PRESETS.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#4C554F] mb-1.5">
                      Jour bonus Zen Week-End Plus
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        { dow: 1, label: 'Lundi' },
                        { dow: 3, label: 'Mercredi' },
                        { dow: 5, label: 'Vendredi' },
                      ].map((d) => (
                        <button
                          key={d.dow}
                          type="button"
                          onClick={() => setBonusDay(d.dow)}
                          className={`py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                            bonusDay === d.dow
                              ? 'bg-[#1F2421] text-white border-[#1F2421]'
                              : 'bg-[#FAF8F5] text-[#4C554F] border-[#EAE4DC]'
                          }`}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs font-semibold text-[#4C554F] mb-1">
                      <span>Décaler appareils HP → HC</span>
                      <span className="text-[#3D7A5E] font-bold">+{shiftPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={50}
                      step={5}
                      value={shiftPct}
                      onChange={(e) => setShiftPct(Number(e.target.value))}
                      className="w-full accent-[#3D7A5E] cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs font-semibold text-[#4C554F] mb-1">
                      <span>Effort jours Rouges / Sobriété</span>
                      <span className="text-[#B93838] font-bold">-{redReductionPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={60}
                      step={5}
                      value={redReductionPct}
                      onChange={(e) => setRedReductionPct(Number(e.target.value))}
                      className="w-full accent-[#B93838] cursor-pointer"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#4C554F] mb-1.5">
                      Filtrer la période (optionnel)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        value={dateFrom}
                        onChange={(e) => setDateFrom(e.target.value)}
                        className="compact-input flex-1 min-w-0 px-2 py-1.5 rounded-xl border border-[#DDD6CC] bg-[#FAF8F5] text-xs"
                      />
                      <span className="text-xs text-[#7A837D]">→</span>
                      <input
                        type="date"
                        value={dateTo}
                        onChange={(e) => setDateTo(e.target.value)}
                        className="compact-input flex-1 min-w-0 px-2 py-1.5 rounded-xl border border-[#DDD6CC] bg-[#FAF8F5] text-xs"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. Clean Compact Ranked Offers (Top 5 by default, expandable details per row!) */}
          <div className="bg-white rounded-2xl border border-[#EAE4DC] overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#F1ECE5] flex items-center justify-between gap-2">
              <h3 className="font-serif-display text-base sm:text-lg font-bold text-[#1F2421]">
                Classement des offres ({powerKva} kVA)
              </h3>
              <span className="text-[11px] text-[#6B746E]">Du moins cher au plus cher</span>
            </div>

            <div className="divide-y divide-[#F4F0EA]">
              {visibleOffers.map((t) => {
                const rank = rankedOffers.findIndex((x) => x.tariffId === t.tariffId) + 1;
                const isWinner = rank === 1;
                const isExpanded = Boolean(expandedOfferIds[t.tariffId]);
                return (
                  <div
                    key={t.tariffId}
                    className={`px-4 sm:px-5 py-3.5 space-y-2 ${isWinner ? 'bg-[#F5FAF7]/75' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className={`w-6 h-6 mt-0.5 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${
                            isWinner
                              ? 'bg-[#3D7A5E] text-white'
                              : 'bg-[#F2EDE6] text-[#4C554F]'
                          }`}
                        >
                          {rank}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-bold text-[#1F2421] leading-snug">
                              {t.name}
                            </span>
                            {t.isCurrent && (
                              <span className="px-2 py-0.5 rounded-full bg-[#1F2421] text-white text-[10px] font-bold">
                                Actuel
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#6B746E] mt-0.5">
                            ~{Math.round(t.annualProjectedCost / 12)} €/mois ·{' '}
                            {t.effectivePricePerKwh.toFixed(3)} €/kWh
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-base sm:text-lg font-bold text-[#1F2421]">
                          {t.annualProjectedCost} €/an
                        </div>
                        {!t.isCurrent && (
                          <div
                            className={`text-[11px] font-bold ${
                              t.savingsVsCurrentAnnual > 0
                                ? 'text-[#2E5F48]'
                                : t.savingsVsCurrentAnnual < 0
                                  ? 'text-[#B93838]'
                                  : 'text-[#7A837D]'
                            }`}
                          >
                            {t.savingsVsCurrentAnnual > 0
                              ? `-${t.savingsVsCurrentAnnual} €/an`
                              : t.savingsVsCurrentAnnual < 0
                                ? `+${Math.abs(t.savingsVsCurrentAnnual)} €/an`
                                : 'Identique'}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Subtle 1-row footer: Details toggle + Set as current */}
                    <div className="flex items-center justify-between gap-2 pl-8">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedOfferIds((prev) => ({
                            ...prev,
                            [t.tariffId]: !prev[t.tariffId],
                          }))
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5D6660] hover:text-[#1F2421] cursor-pointer"
                      >
                        {isExpanded ? 'Masquer le détail' : 'Voir le détail'}
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {!t.isCurrent && (
                        <button
                          type="button"
                          onClick={() => void handleSetCurrentTariff(t.tariffId)}
                          className="px-2.5 py-1 rounded-lg bg-[#FAF8F5] border border-[#E3DDD3] hover:border-[#3D7A5E] text-[11px] font-semibold text-[#3F4842] cursor-pointer"
                        >
                          Définir comme mon contrat
                        </button>
                      )}
                    </div>

                    {isExpanded && (
                      <div className="ml-8 p-3 rounded-xl bg-[#FAF8F5] border border-[#EFEAE2] space-y-2 text-xs">
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#4C554F]">
                          <span>
                            Abonnement : <strong>{t.subscriptionMonthly.toFixed(2)} €/mois</strong>
                          </span>
                          <span>
                            Coût période ({analytics.summary.totalDays} j) :{' '}
                            <strong>{t.periodTotalCost.toFixed(2)} €</strong>
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {Object.entries(t.breakdown).map(([label, val]) => (
                            <span
                              key={label}
                              className="px-2 py-0.5 rounded-md bg-white border border-[#EAE4DC] text-[11px] text-[#3F4842]"
                            >
                              {label} : {val.kwh} kWh ({val.cost.toFixed(2)} €)
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {hiddenOffersCount > 0 && (
              <button
                type="button"
                onClick={() => setShowAllOffers(true)}
                className="w-full py-3 border-t border-[#F1ECE5] text-xs font-semibold text-[#3D7A5E] hover:bg-[#FAF8F5] transition cursor-pointer"
              >
                Voir les {hiddenOffersCount} autres offres ({rankedOffers.length} au total)
              </button>
            )}
            {showAllOffers && rankedOffers.length > 6 && (
              <button
                type="button"
                onClick={() => setShowAllOffers(false)}
                className="w-full py-3 border-t border-[#F1ECE5] text-xs font-semibold text-[#6B746E] hover:bg-[#FAF8F5] transition cursor-pointer"
              >
                Afficher uniquement le Top 5
              </button>
            )}
          </div>

          {/* 4. Top 3 Concise Actionable Recommendations */}
          {analytics.recommendations.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="font-serif-display text-base font-bold text-[#1F2421]">
                Conseils pour réduire ta facture
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {analytics.recommendations.slice(0, 4).map((rec) => (
                  <div
                    key={rec.id}
                    className="bg-white rounded-2xl border border-[#EAE4DC] p-4 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        {rec.priority === 'high' ? (
                          <Sparkles className="w-4 h-4 text-[#3D7A5E] shrink-0" />
                        ) : rec.priority === 'medium' ? (
                          <AlertTriangle className="w-4 h-4 text-[#D4942A] shrink-0" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4 text-[#3D7A5E] shrink-0" />
                        )}
                        <h4 className="text-xs sm:text-sm font-bold text-[#1F2421]">{rec.title}</h4>
                      </div>
                      {rec.impactEurYear !== null && rec.impactEurYear > 0 && (
                        <span className="shrink-0 px-2 py-0.5 rounded-full bg-[#EEF5F1] text-[#24533E] text-[11px] font-bold">
                          ~{rec.impactEurYear} €/an
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#5D6660] leading-relaxed">{rec.action}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: MA CONSO ==================== */}
      {subTab === 'conso' && analytics && hasData && (
        <div className="space-y-4">
          {/* Compact 2x2 Key Metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
            <div className="bg-white rounded-2xl border border-[#EAE4DC] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#6B746E]">
                <span>Moyenne / jour</span>
                <Activity className="w-3.5 h-3.5 text-[#3D7A5E]" />
              </div>
              <div className="mt-1.5 font-serif-display text-xl sm:text-2xl font-bold text-[#1F2421]">
                {analytics.summary.avgDailyKwh}{' '}
                <span className="text-xs font-sans font-medium text-[#6B746E]">kWh/j</span>
              </div>
              <div className="text-[11px] text-[#7A837D] mt-1 flex items-center gap-1">
                <Leaf className="w-3 h-3 text-[#3D7A5E]" />~{analytics.summary.co2KgAnnual} kg CO₂/an
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-[#EAE4DC] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#6B746E]">
                <span>Heures Creuses</span>
                <Clock className="w-3.5 h-3.5 text-[#3D7A5E]" />
              </div>
              <div className="mt-1.5 font-serif-display text-xl sm:text-2xl font-bold text-[#2E5F48]">
                {analytics.summary.hcSharePct} %
              </div>
              <div className="text-[11px] text-[#7A837D] mt-1">
                Week-end : {analytics.summary.weekendSharePct} %
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-[#EAE4DC] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#6B746E]">
                <span>Talon nuit</span>
                <Moon className="w-3.5 h-3.5 text-[#3B6E9C]" />
              </div>
              <div className="mt-1.5 font-serif-display text-xl sm:text-2xl font-bold text-[#1F2421]">
                {analytics.baseLoad.watts}{' '}
                <span className="text-xs font-sans font-medium text-[#6B746E]">W</span>
              </div>
              <div className="text-[11px] text-[#7A837D] mt-1">
                ~{analytics.baseLoad.annualCostEur} €/an en veille
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-[#EAE4DC] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#6B746E]">
                <span>Pic max (Pmax)</span>
                <Gauge className="w-3.5 h-3.5 text-[#D4942A]" />
              </div>
              <div className="mt-1.5 font-serif-display text-xl sm:text-2xl font-bold text-[#1F2421]">
                {analytics.powerAnalysis.maxPowerKw.toFixed(1)}{' '}
                <span className="text-xs font-sans font-medium text-[#6B746E]">kVA</span>
              </div>
              <div className="text-[11px] text-[#3D7A5E] font-semibold mt-1">
                Conseillé : {analytics.powerAnalysis.recommendedKva} kVA
              </div>
            </div>
          </div>

          {/* 24h Hourly Profile (touch-friendly scrollable + tap readout) */}
          <div className="bg-white rounded-2xl border border-[#EAE4DC] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-serif-display text-base sm:text-lg font-bold text-[#1F2421]">
                  Quand tu consommes (24h)
                </h2>
                <p className="text-xs text-[#6B746E]">Touche une heure pour voir la puissance exacte.</p>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-semibold">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded bg-[#3D7A5E]" /> HC
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded bg-[#D4942A]" /> HP
                </span>
              </div>
            </div>

            {selectedHour !== null &&
              (() => {
                const activeH = analytics.hourlyProfile.find((x) => x.hour === selectedHour);
                if (!activeH) return null;
                return (
                  <div className="px-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC] text-xs flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#1F2421]">
                      {String(activeH.hour).padStart(2, '0')}h –{' '}
                      {String((activeH.hour + 1) % 24).padStart(2, '0')}h ({activeH.isHc ? 'HC' : 'HP'})
                    </span>
                    <span className="text-[#3F4842]">
                      Moy. <strong>{activeH.avgPowerW} W</strong> · Pic{' '}
                      <strong>{activeH.maxPowerW} W</strong>
                    </span>
                  </div>
                );
              })()}

            <div className="overflow-x-auto no-scrollbar pb-1">
              <div className="flex items-end gap-1 h-40 pt-3 min-w-[480px]">
                {analytics.hourlyProfile.map((h) => {
                  const pct = Math.max(5, Math.round((h.avgPowerW / maxHourlyW) * 100));
                  const isSel = selectedHour === h.hour;
                  return (
                    <button
                      key={h.hour}
                      type="button"
                      onClick={() => setSelectedHour(isSel ? null : h.hour)}
                      className="flex-1 flex flex-col items-center gap-1 h-full justify-end group cursor-pointer focus:outline-none"
                    >
                      <div
                        className={`w-full rounded-t-md transition-all ${
                          h.isHc ? 'bg-[#3D7A5E]' : 'bg-[#D4942A]'
                        } ${isSel ? 'ring-2 ring-[#1F2421] ring-offset-1' : ''}`}
                        style={{ height: `${pct}%` }}
                      />
                      <span
                        className={`text-[10px] ${
                          isSel ? 'font-bold text-[#1F2421]' : 'text-[#6B746E]'
                        }`}
                      >
                        {String(h.hour).padStart(2, '0')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Daily Evolution (45 last days, touchable) */}
          <div className="bg-white rounded-2xl border border-[#EAE4DC] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-serif-display text-base sm:text-lg font-bold text-[#1F2421]">
                Consommation par jour
              </h2>
              <span className="text-[11px] text-[#7A837D]">Touche un jour · 🔴 = pic</span>
            </div>

            {selectedDay &&
              (() => {
                const d = analytics.dailySeries.find((x) => x.date === selectedDay);
                if (!d) return null;
                return (
                  <div className="px-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC] text-xs flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#1F2421]">
                      {formatShortFrDate(d.date)} {d.isAnomaly ? '⚠️ Pic' : ''}
                    </span>
                    <span className="text-[#3F4842]">
                      <strong>{d.kwh} kWh</strong> (HC {d.hcKwh} / HP {d.hpKwh})
                    </span>
                  </div>
                );
              })()}

            <div className="flex items-end gap-1 h-36 overflow-x-auto no-scrollbar pb-1">
              {analytics.dailySeries.slice(-45).map((d) => {
                const totalPct = Math.max(5, Math.round((d.kwh / maxDailyKwh) * 100));
                const hcRatio = d.kwh > 0 ? (d.hcKwh / d.kwh) * 100 : 0;
                const isSel = selectedDay === d.date;
                return (
                  <button
                    key={d.date}
                    type="button"
                    onClick={() => setSelectedDay(isSel ? null : d.date)}
                    className="flex-1 min-w-[10px] h-full flex flex-col justify-end items-center gap-1 cursor-pointer focus:outline-none"
                  >
                    {d.isAnomaly && <span className="w-1.5 h-1.5 rounded-full bg-[#C84B4B]" />}
                    <div
                      className={`w-full rounded-t overflow-hidden flex flex-col justify-end bg-[#D4942A] ${
                        isSel ? 'ring-2 ring-[#1F2421]' : ''
                      }`}
                      style={{ height: `${totalPct}%` }}
                    >
                      <div className="w-full bg-[#3D7A5E]" style={{ height: `${hcRatio}%` }} />
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="flex justify-between text-[10px] text-[#7A837D]">
              <span>{formatShortFrDate(analytics.dailySeries.slice(-45)[0]?.date || null)}</span>
              <span>
                {formatShortFrDate(
                  analytics.dailySeries[analytics.dailySeries.length - 1]?.date || null
                )}
              </span>
            </div>
          </div>

          {/* Weekday + Monthly summaries side-by-side */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-2xl border border-[#EAE4DC] p-4 sm:p-5 space-y-3">
              <h3 className="font-serif-display text-base font-bold text-[#1F2421]">
                Moyenne par jour de semaine
              </h3>
              <div className="space-y-2">
                {analytics.weekdayProfile.map((wp) => {
                  const maxDow = Math.max(1, ...analytics.weekdayProfile.map((x) => x.avgDailyKwh));
                  return (
                    <div key={wp.dow} className="flex items-center gap-2.5 text-xs">
                      <span className="w-8 font-semibold text-[#4C554F]">{wp.label}</span>
                      <div className="flex-1 h-2.5 rounded-full bg-[#F1ECE5] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#3D7A5E]"
                          style={{ width: `${Math.round((wp.avgDailyKwh / maxDow) * 100)}%` }}
                        />
                      </div>
                      <span className="w-16 text-right font-bold text-[#1F2421]">
                        {wp.avgDailyKwh} kWh
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-[#EAE4DC] p-4 sm:p-5 space-y-3">
              <h3 className="font-serif-display text-base font-bold text-[#1F2421]">
                Synthèse par mois
              </h3>
              <div className="divide-y divide-[#F4F0EA] text-xs">
                {analytics.monthlySeries.map((m) => (
                  <div key={m.month} className="py-2 flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#1F2421]">{m.month}</span>
                    <span className="text-[#5D6660]">{m.kwh} kWh</span>
                    <span className="text-[#3D7A5E] font-medium hidden sm:inline">
                      {m.hcSharePct}% HC
                    </span>
                    <span className="font-bold text-[#1F2421]">~{m.estimatedCost.toFixed(0)} €</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Collapsible Deep-Dive (Heatmap + Best HC Windows + Top 10 Peaks) */}
          <div className="bg-white rounded-2xl border border-[#EAE4DC] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvancedConso((v) => !v)}
              className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between text-left hover:bg-[#FCFAF7] cursor-pointer"
            >
              <span className="text-xs sm:text-sm font-bold text-[#1F2421]">
                Analyse avancée (Heatmap 7×24, meilleures plages HC &amp; pics)
              </span>
              {showAdvancedConso ? (
                <ChevronUp className="w-4 h-4 text-[#6B746E]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#6B746E]" />
              )}
            </button>

            {showAdvancedConso && (
              <div className="px-4 sm:px-5 pb-5 pt-2 border-t border-[#F1ECE5] space-y-5">
                {analytics.hasLoadCurve && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[#5D6660]">
                        Carte de chaleur (Jour × Heure)
                      </h4>
                      <div className="flex items-center gap-1 text-[10px] text-[#6B746E]">
                        <span>Faible</span>
                        <span className="w-3 h-3 rounded bg-[#EEF5F1]" />
                        <span className="w-3 h-3 rounded bg-[#BCE0CD]" />
                        <span className="w-3 h-3 rounded bg-[#F5D69B]" />
                        <span className="w-3 h-3 rounded bg-[#E69B6B]" />
                        <span className="w-3 h-3 rounded bg-[#C84B4B]" />
                        <span>Fort</span>
                      </div>
                    </div>

                    {selectedHeat &&
                      (() => {
                        const dayLabel =
                          DOW_ROWS.find((d) => d.dow === selectedHeat.dow)?.label || '';
                        const cell = analytics.heatmap.find(
                          (c) => c.dow === selectedHeat.dow && c.hour === selectedHeat.hour
                        );
                        return (
                          <div className="px-3 py-1.5 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC] text-xs flex items-center justify-between">
                            <span className="font-bold text-[#1F2421]">
                              {dayLabel} · {String(selectedHeat.hour).padStart(2, '0')}h00
                            </span>
                            <span className="font-semibold text-[#2E5F48]">
                              {cell?.avgPowerW || 0} W moy.
                            </span>
                          </div>
                        );
                      })()}

                    <div className="overflow-x-auto pb-1">
                      <div className="min-w-[560px] space-y-1">
                        <div className="grid grid-cols-[36px_repeat(24,1fr)] gap-1 text-[10px] text-[#7A837D] text-center">
                          <div />
                          {Array.from({ length: 24 }, (_, h) => (
                            <div key={h}>{String(h).padStart(2, '0')}</div>
                          ))}
                        </div>
                        {DOW_ROWS.map((row) => (
                          <div
                            key={row.dow}
                            className="grid grid-cols-[36px_repeat(24,1fr)] gap-1 items-center"
                          >
                            <div className="text-xs font-semibold text-[#4C554F]">{row.label}</div>
                            {Array.from({ length: 24 }, (_, h) => {
                              const cell = analytics.heatmap.find(
                                (c) => c.dow === row.dow && c.hour === h
                              );
                              const w = cell?.avgPowerW || 0;
                              const ratio = w / maxHeatW;
                              const isSel =
                                selectedHeat?.dow === row.dow && selectedHeat?.hour === h;
                              const bg =
                                ratio < 0.2
                                  ? 'bg-[#EEF5F1]'
                                  : ratio < 0.4
                                    ? 'bg-[#BCE0CD]'
                                    : ratio < 0.65
                                      ? 'bg-[#F5D69B]'
                                      : ratio < 0.85
                                        ? 'bg-[#E69B6B]'
                                        : 'bg-[#C84B4B]';
                              return (
                                <button
                                  key={h}
                                  type="button"
                                  onClick={() =>
                                    setSelectedHeat(isSel ? null : { dow: row.dow, hour: h })
                                  }
                                  className={`h-6 rounded ${bg} cursor-pointer ${
                                    isSel ? 'ring-2 ring-[#1F2421]' : ''
                                  }`}
                                />
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {analytics.optimalHcWindows.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[#5D6660]">
                        Meilleures plages HC selon tes habitudes
                      </h4>
                      <div className="space-y-2">
                        {analytics.optimalHcWindows.map((w, i) => (
                          <div key={w.range} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className={i === 0 ? 'font-bold text-[#1F2421]' : 'text-[#4C554F]'}>
                                {w.label} {i === 0 && '★'}
                              </span>
                              <span className="font-semibold text-[#3D7A5E]">
                                {w.hcSharePct}% HC
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-[#F1ECE5] overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  i === 0 ? 'bg-[#3D7A5E]' : 'bg-[#94B8A5]'
                                }`}
                                style={{ width: `${Math.min(100, w.hcSharePct)}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {analytics.topPeaks.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[#5D6660] flex items-center gap-1.5">
                        <Flame className="w-3.5 h-3.5 text-[#C84B4B]" />
                        Top pics de puissance
                      </h4>
                      <div className="divide-y divide-[#F4F0EA] text-xs">
                        {analytics.topPeaks.slice(0, 6).map((pk, idx) => (
                          <div key={pk.ts} className="py-1.5 flex items-center justify-between gap-2">
                            <span className="text-[#7A837D] w-5">#{idx + 1}</span>
                            <span className="font-medium text-[#1F2421] flex-1">
                              {formatShortFrDate(pk.date)} à {String(pk.hour).padStart(2, '0')}h
                              {String(pk.minute).padStart(2, '0')}
                            </span>
                            <span className="font-bold text-[#C84B4B]">
                              {(pk.powerW / 1000).toFixed(2)} kW
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 3: MES OFFRES ==================== */}
      {subTab === 'tariffs' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs sm:text-sm text-[#5D6660]">
              Offres EDF 2026 pré-remplies. Ajoute ton contrat exact si tu es chez un autre
              fournisseur.
            </p>
            <button
              type="button"
              onClick={() => setShowAddTariff((v) => !v)}
              className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#3D7A5E] text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Ajouter mon offre
            </button>
          </div>

          {showAddTariff && (
            <form
              onSubmit={(e) => void handleCreateTariff(e)}
              className="bg-white rounded-2xl border border-[#3D7A5E]/40 p-4 sm:p-5 space-y-3"
            >
              <div className="text-sm font-bold text-[#1F2421]">Nouveau contrat / offre</div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={tName}
                  onChange={(e) => setTName(e.target.value)}
                  placeholder="Nom (ex. Octopus Eco)"
                  className="sm:col-span-2 px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                  required
                />
                <input
                  type="text"
                  value={tProvider}
                  onChange={(e) => setTProvider(e.target.value)}
                  placeholder="Fournisseur"
                  className="px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                />
                <select
                  value={tType}
                  onChange={(e) =>
                    setTType(e.target.value as 'base' | 'hphc' | 'tempo' | 'weekend')
                  }
                  className="px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
                >
                  <option value="base">Base (prix unique)</option>
                  <option value="hphc">HP / HC</option>
                  <option value="weekend">Week-End</option>
                  <option value="tempo">Tempo</option>
                </select>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] text-[#6B746E] mb-1">Puissance (kVA)</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={tKva}
                    onChange={(e) => setTKva(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#6B746E] mb-1">Abo €/mois TTC</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={tSub}
                    onChange={(e) => setTSub(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                  />
                </div>
                {tType === 'base' && (
                  <div>
                    <label className="block text-[11px] text-[#6B746E] mb-1">Prix €/kWh TTC</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={tBase}
                      onChange={(e) => setTBase(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                    />
                  </div>
                )}
                {(tType === 'hphc' || tType === 'weekend') && (
                  <div>
                    <label className="block text-[11px] text-[#6B746E] mb-1">
                      {tType === 'weekend' ? 'Prix Semaine €/kWh' : 'Prix HP €/kWh'}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={tHp}
                      onChange={(e) => setTHp(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                    />
                  </div>
                )}
                {tType === 'hphc' && (
                  <div>
                    <label className="block text-[11px] text-[#6B746E] mb-1">Prix HC €/kWh</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={tHc}
                      onChange={(e) => setTHc(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                    />
                  </div>
                )}
                {tType === 'weekend' && (
                  <div>
                    <label className="block text-[11px] text-[#6B746E] mb-1">
                      Prix Week-End €/kWh
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={tWeekend}
                      onChange={(e) => setTWeekend(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                    />
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddTariff(false)}
                  className="px-3 py-2 rounded-xl text-xs text-[#6B746E] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#3D7A5E] text-white cursor-pointer"
                >
                  Enregistrer
                </button>
              </div>
            </form>
          )}

          <div className="bg-white rounded-2xl border border-[#EAE4DC] divide-y divide-[#F4F0EA]">
            {tariffs.map((t) => (
              <div
                key={t.id}
                className="p-3.5 sm:p-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-bold text-[#1F2421]">{t.name}</span>
                    {t.is_current === 1 && (
                      <span className="px-2 py-0.5 rounded-full bg-[#1F2421] text-white text-[10px] font-bold">
                        Actuel
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[#5D6660] mt-0.5">
                    {t.subscription_monthly.toFixed(2)} €/mois
                    {t.price_base ? ` · ${t.price_base} €/kWh` : ''}
                    {t.price_hp ? ` · HP ${t.price_hp} €` : ''}
                    {t.price_hc ? ` / HC ${t.price_hc} €` : ''}
                    {t.price_weekend ? ` / WE ${t.price_weekend} €` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {t.is_current !== 1 && (
                    <button
                      type="button"
                      onClick={() => void handleSetCurrentTariff(t.id)}
                      className="px-3 py-1.5 rounded-xl bg-[#FAF8F5] border border-[#DDD6CC] hover:border-[#3D7A5E] text-xs font-semibold text-[#3F4842] cursor-pointer"
                    >
                      Actuel
                    </button>
                  )}
                  {!t.code && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteTariff(t.id)}
                      aria-label={`Supprimer ${t.name}`}
                      className="w-9 h-9 rounded-xl flex items-center justify-center text-[#9DA6A0] hover:text-[#B93838] hover:bg-[#FDECEC] cursor-pointer"
                      title="Supprimer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default EnergyPage;
