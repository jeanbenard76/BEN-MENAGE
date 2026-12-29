import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  CheckCircle2,
  Clock,
  CloudDownload,
  Flame,
  Gauge,
  Leaf,
  Moon,
  Plus,
  RefreshCw,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import { api } from '../api/client';
import type { EnergyAnalytics, EnergyApiConfig, EnergyTariff, ToastAction } from '../types';

interface EnergyPageProps {
  onToast: (msg: string, action?: ToastAction) => void;
}

type EnergySubTab = 'overview' | 'profiles' | 'import' | 'tariffs';

const HC_PRESETS = [
  { label: '22h00 – 06h00 (standard)', value: '22:00-06:00' },
  { label: '22h30 – 06h30', value: '22:30-06:30' },
  { label: '23h00 – 07h00', value: '23:00-07:00' },
  { label: '23h30 – 07h30', value: '23:30-07:30' },
  { label: 'Méridiennes (00h30-06h30 + 12h30-14h30)', value: '00:30-06:30,12:30-14:30' },
];

const KVA_OPTIONS = [3, 6, 9, 12];

export function EnergyPage({ onToast }: EnergyPageProps) {
  const [subTab, setSubTab] = useState<EnergySubTab>('overview');
  const [analytics, setAnalytics] = useState<EnergyAnalytics | null>(null);
  const [tariffs, setTariffs] = useState<EnergyTariff[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Simulator controls
  const [hcRanges, setHcRanges] = useState('22:00-06:00');
  const [powerKva, setPowerKva] = useState<number>(6);
  const [bonusDay, setBonusDay] = useState<number>(3); // 1=Lun, 3=Mer, 5=Ven (Zen Week-End Plus)
  const [shiftPct, setShiftPct] = useState<number>(0);
  const [redReductionPct, setRedReductionPct] = useState<number>(0);
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  // API config state
  const [apiCfg, setApiCfg] = useState<EnergyApiConfig>({
    provider: 'conso_api',
    prm: '',
    tokenConfigured: false,
    hcRanges: '22:00-06:00',
  });
  const [apiTokenInput, setApiTokenInput] = useState('');
  const [syncDays, setSyncDays] = useState(30);
  const [syncingApi, setSyncingApi] = useState(false);
  const [syncingTempo, setSyncingTempo] = useState(false);

  // New custom tariff form
  const [showAddTariff, setShowAddTariff] = useState(false);
  const [showSimulatorMobile, setShowSimulatorMobile] = useState(false);
  // Tap-to-inspect states for touch-friendly Energy charts
  const [selectedHour, setSelectedHour] = useState<number | null>(null);
  const [selectedHeat, setSelectedHeat] = useState<{ dow: number; hour: number } | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [tName, setTName] = useState('');
  const [tProvider, setTProvider] = useState('');
  const [tType, setTType] = useState<'base' | 'hphc' | 'tempo' | 'weekend'>('base');
  const [tKva, setTKva] = useState(6);
  const [tSub, setTSub] = useState('16.47');
  const [tBase, setTBase] = useState('0.1950');
  const [tHp, setTHp] = useState('0.2100');
  const [tHc, setTHc] = useState('0.1600');
  const [tWeekend, setTWeekend] = useState('0.1550');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const [an, tf] = await Promise.all([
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
      ]);
      setAnalytics(an);
      setTariffs(tf.tariffs);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur chargement énergie');
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, hcRanges, shiftPct, redReductionPct, powerKva, bonusDay, onToast]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    api
      .getEnergyApiConfig()
      .then((cfg) => {
        setApiCfg(cfg);
        if (cfg.hcRanges) setHcRanges(cfg.hcRanges);
      })
      .catch(() => undefined);
  }, []);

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
          ? `Courbe de charge importée : ${s.insertedReadings.toLocaleString('fr-FR')} points sur ${s.insertedDays} jours (pas ${s.stepMinutes} min, unité ${s.detectedUnit}).`
          : `Données ${s.kind === 'pmax' ? 'Pmax' : 'journalières'} importées : ${s.insertedDays} jours.`
      );
      setSubTab('overview');
      await loadAnalytics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Échec de l’import du fichier');
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleSeedDemo() {
    setBusy(true);
    try {
      const res = await api.seedDemoEnergy();
      onToast(
        `Courbe de charge démo chargée (${res.summary.insertedReadings.toLocaleString('fr-FR')} points sur ${res.summary.insertedDays} jours).`
      );
      setSubTab('overview');
      await loadAnalytics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur génération démo');
    } finally {
      setBusy(false);
    }
  }

  async function handleClearData(onlyDemo: boolean) {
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

  async function handleSaveApiConfig(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.saveEnergyApiConfig({
        provider: apiCfg.provider,
        prm: apiCfg.prm,
        token: apiTokenInput.trim() || undefined,
        hcRanges,
      });
      if (apiTokenInput.trim()) {
        setApiCfg((prev) => ({ ...prev, tokenConfigured: true }));
        setApiTokenInput('');
      }
      onToast('Configuration API Linky enregistrée (token chiffré en base).');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur sauvegarde config API');
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncApi() {
    setSyncingApi(true);
    try {
      const res = await api.syncEnergyApi({
        provider: apiCfg.provider,
        prm: apiCfg.prm,
        token: apiTokenInput.trim() || undefined,
        days: syncDays,
      });
      onToast(
        `Synchro Linky réussie : ${res.result.loadCurvePoints} points courbe, ${res.result.dailyDays} j conso, ${res.result.pmaxDays} j Pmax.`
      );
      setSubTab('overview');
      await loadAnalytics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur de synchronisation Linky');
    } finally {
      setSyncingApi(false);
    }
  }

  async function handleSyncTempo() {
    setSyncingTempo(true);
    try {
      const res = await api.syncTempoCalendar();
      onToast(`Calendrier EDF Tempo synchronisé (${res.result.synced} jours officiels).`);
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
        subscription_monthly: Number(tSub.replace(',', '.')) || 16.47,
        price_base: tType === 'base' ? Number(tBase.replace(',', '.')) : null,
        price_hp: tType === 'hphc' || tType === 'weekend' ? Number(tHp.replace(',', '.')) : null,
        price_hc: tType === 'hphc' ? Number(tHc.replace(',', '.')) : null,
        price_weekend: tType === 'weekend' ? Number(tWeekend.replace(',', '.')) : null,
        hc_ranges: hcRanges,
      });
      setTName('');
      setTProvider('');
      setShowAddTariff(false);
      onToast('Tarif personnalisé ajouté !');
      await loadAnalytics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur création tarif');
    }
  }

  async function handleDeleteTariff(id: number) {
    try {
      await api.deleteEnergyTariff(id);
      onToast('Tarif supprimé.');
      await loadAnalytics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  const maxHourlyW = Math.max(1, ...(analytics?.hourlyProfile.map((h) => h.avgPowerW) || [1]));
  const maxHeatW = Math.max(1, ...(analytics?.heatmap.map((c) => c.avgPowerW) || [1]));
  const maxDailyKwh = Math.max(1, ...(analytics?.dailySeries.map((d) => d.kwh) || [1]));

  const DOW_ROWS = [
    { dow: 1, label: 'Lun' },
    { dow: 2, label: 'Mar' },
    { dow: 3, label: 'Mer' },
    { dow: 4, label: 'Jeu' },
    { dow: 5, label: 'Ven' },
    { dow: 6, label: 'Sam' },
    { dow: 0, label: 'Dim' },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-[#1F2421] flex items-center gap-2.5">
            <Zap className="w-7 h-7 text-[#D4942A]" />
            Suivi Énergétique &amp; Tarifs
          </h1>
          <p className="text-sm text-[#5D6660] mt-0.5">
            Analyse ta courbe de charge Linky pour trouver l’abonnement le plus rentable, la bonne
            puissance kVA et les meilleurs créneaux horaires.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void handleSyncTempo()}
            disabled={syncingTempo}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#EAE4DC] hover:border-[#3D7A5E] text-xs font-semibold text-[#3F4842] transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingTempo ? 'animate-spin' : ''}`} />
            Calendrier Tempo
          </button>
          <button
            type="button"
            onClick={() => setSubTab('import')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs font-semibold shadow-sm transition cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Importer Enedis
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        {[
          { id: 'overview' as const, label: 'Abonnements & Conseils', icon: Award },
          { id: 'profiles' as const, label: 'Courbe & Profils', icon: BarChart3 },
          { id: 'import' as const, label: 'Importer / Linky API', icon: CloudDownload },
          { id: 'tariffs' as const, label: `Tarifs (${tariffs.length})`, icon: Sliders },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border shrink-0 transition cursor-pointer ${
                active
                  ? 'bg-[#1F2421] text-white border-[#1F2421]'
                  : 'bg-white text-[#4C554F] border-[#EAE4DC] hover:border-[#3D7A5E]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Empty onboarding banner when no data yet */}
      {!loading && analytics && !analytics.hasData && subTab !== 'import' && subTab !== 'tariffs' && (
        <div className="bg-white rounded-2xl border border-[#EAE4DC] p-6 sm:p-8 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#FFF5E2] text-[#D4942A] flex items-center justify-center mx-auto">
            <Zap className="w-7 h-7" />
          </div>
          <div className="max-w-lg mx-auto space-y-1.5">
            <h2 className="font-serif-display text-xl font-bold text-[#1F2421]">
              Importe ta courbe de charge Enedis Linky
            </h2>
            <p className="text-sm text-[#5D6660]">
              Télécharge ton export CSV (pas 30 min) depuis ton espace Enedis, connecte ton token
              Conso API / MyElectricalData, ou charge un jeu de données de démonstration réaliste
              (90 jours) pour tester le simulateur tout de suite.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => setSubTab('import')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-sm font-semibold cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Importer mon CSV Enedis
            </button>
            <button
              type="button"
              onClick={() => void handleSeedDemo()}
              disabled={busy}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FAF8F5] border border-[#DDD6CC] hover:border-[#3D7A5E] text-[#1F2421] text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4 text-[#D4942A]" />
              Tester avec 90 jours de données démo
            </button>
          </div>
        </div>
      )}

      {/* ==================== TAB 1: OVERVIEW & TARIFF OPTIMIZER ==================== */}
      {subTab === 'overview' && analytics && analytics.hasData && (
        <div className="space-y-5">
          {/* Top KPI Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {/* Best tariff card */}
            <div className="bg-white rounded-2xl border border-[#3D7A5E]/35 p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-[#3D7A5E]">
                <span>Abonnement optimal</span>
                <Award className="w-4 h-4" />
              </div>
              <div className="mt-2 font-serif-display text-lg font-bold text-[#1F2421] leading-snug">
                {analytics.bestTariff?.name || '—'}
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-xl font-bold text-[#3D7A5E]">
                  {analytics.bestTariff?.annualProjectedCost ?? 0} €/an
                </span>
                {analytics.bestTariff && analytics.bestTariff.savingsVsCurrentAnnual > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#EEF5F1] text-[#24533E] text-[11px] font-bold">
                    -{analytics.bestTariff.savingsVsCurrentAnnual} €/an
                  </span>
                )}
              </div>
              <div className="text-[11px] text-[#6B746E] mt-1">
                Soit {analytics.bestTariff?.effectivePricePerKwh.toFixed(3)} €/kWh tout compris
              </div>
            </div>

            {/* Consumption card */}
            <div className="bg-white rounded-2xl border border-[#EAE4DC] p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#5D6660]">
                <span>Consommation ({analytics.summary.totalDays} j)</span>
                <Activity className="w-4 h-4 text-[#3D7A5E]" />
              </div>
              <div className="mt-2 text-2xl font-bold text-[#1F2421]">
                {analytics.summary.annualProjectedKwh.toLocaleString('fr-FR')}{' '}
                <span className="text-sm font-medium text-[#6B746E]">kWh/an</span>
              </div>
              <div className="text-xs text-[#5D6660] mt-1">
                {analytics.summary.avgDailyKwh} kWh/jour •{' '}
                <span className="font-semibold text-[#3D7A5E]">
                  {analytics.summary.hcSharePct} % en HC
                </span>
              </div>
              <div className="text-[11px] text-[#7A837D] mt-1 flex items-center gap-1">
                <Leaf className="w-3 h-3 text-[#3D7A5E]" />~{analytics.summary.co2KgAnnual} kg
                CO₂/an • {analytics.summary.weekendSharePct} % week-end
              </div>
            </div>

            {/* Power / kVA card */}
            <div className="bg-white rounded-2xl border border-[#EAE4DC] p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#5D6660]">
                <span>Puissance max (Pmax)</span>
                <Gauge className="w-4 h-4 text-[#D4942A]" />
              </div>
              <div className="mt-2 text-2xl font-bold text-[#1F2421]">
                {analytics.powerAnalysis.maxPowerKw.toFixed(2)}{' '}
                <span className="text-sm font-medium text-[#6B746E]">kVA</span>
              </div>
              <div className="text-xs text-[#5D6660] mt-1">
                Recommandé :{' '}
                <span className="font-bold text-[#1F2421]">
                  {analytics.powerAnalysis.recommendedKva} kVA
                </span>{' '}
                (P99 : {(analytics.powerAnalysis.p99PowerW / 1000).toFixed(2)} kW)
              </div>
              <div className="text-[11px] text-[#7A837D] mt-1">
                {analytics.powerAnalysis.daysOver6Kva} j &gt; 6 kVA •{' '}
                {analytics.powerAnalysis.daysOver9Kva} j &gt; 9 kVA
              </div>
            </div>

            {/* Base load / Standby card */}
            <div className="bg-white rounded-2xl border border-[#EAE4DC] p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#5D6660]">
                <span>Talon de veille (nuit)</span>
                <Moon className="w-4 h-4 text-[#3B6E9C]" />
              </div>
              <div className="mt-2 text-2xl font-bold text-[#1F2421]">
                {analytics.baseLoad.watts}{' '}
                <span className="text-sm font-medium text-[#6B746E]">W</span>
              </div>
              <div className="text-xs text-[#5D6660] mt-1">
                ~{analytics.baseLoad.annualKwh} kWh/an soit{' '}
                <span className="font-semibold text-[#1F2421]">
                  {analytics.baseLoad.annualCostEur} €/an
                </span>
              </div>
              <div
                className={`text-[11px] font-semibold mt-1 ${
                  analytics.baseLoad.status === 'high'
                    ? 'text-[#B93838]'
                    : analytics.baseLoad.status === 'low'
                    ? 'text-[#3D7A5E]'
                    : 'text-[#8E5B0E]'
                }`}
              >
                {analytics.baseLoad.label}
              </div>
            </div>
          </div>

          {/* Interactive "What-If" Simulator Controls (collapsible on mobile to keep Comparator above fold) */}
          <div className="bg-white rounded-2xl border border-[#EAE4DC] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowSimulatorMobile((v) => !v)}
                className="flex items-center gap-2 text-left cursor-pointer md:cursor-default"
              >
                <Sliders className="w-4 h-4 text-[#3D7A5E]" />
                <h2 className="font-serif-display text-base sm:text-lg font-bold text-[#1F2421]">
                  Simulateur en direct ({powerKva} kVA)
                </h2>
                <span className="md:hidden text-[11px] font-semibold text-[#3D7A5E] bg-[#EEF5F1] px-2 py-0.5 rounded-full">
                  {showSimulatorMobile ? 'Masquer' : 'Régler'}
                </span>
              </button>
              <span className="text-[11px] sm:text-xs text-[#6B746E]">
                {analytics.summary.dateFrom} → {analytics.summary.dateTo}
              </span>
            </div>

            <div
              className={`${
                showSimulatorMobile ? 'grid' : 'hidden'
              } md:grid grid-cols-1 md:grid-cols-5 gap-4`}
            >
              {/* Power kVA selector */}
              <div>
                <label className="block text-xs font-semibold text-[#4C554F] mb-1.5">
                  Puissance souscrite
                </label>
                <div className="grid grid-cols-4 gap-1">
                  {KVA_OPTIONS.map((kva) => (
                    <button
                      key={kva}
                      type="button"
                      onClick={() => setPowerKva(kva)}
                      className={`py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        powerKva === kva
                          ? 'bg-[#3D7A5E] text-white border-[#3D7A5E]'
                          : 'bg-[#FAF8F5] text-[#4C554F] border-[#EAE4DC] hover:border-[#3D7A5E]'
                      }`}
                    >
                      {kva}
                    </button>
                  ))}
                </div>
              </div>

              {/* HC range selector */}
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

              {/* Bonus day selector for Zen Week-End Plus */}
              <div>
                <label className="block text-xs font-semibold text-[#4C554F] mb-1.5">
                  Jour bonus Zen WE+
                </label>
                <div className="grid grid-cols-3 gap-1">
                  {[
                    { dow: 1, label: 'Lun' },
                    { dow: 3, label: 'Mer' },
                    { dow: 5, label: 'Ven' },
                  ].map((d) => (
                    <button
                      key={d.dow}
                      type="button"
                      onClick={() => setBonusDay(d.dow)}
                      className={`py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        bonusDay === d.dow
                          ? 'bg-[#1F2421] text-white border-[#1F2421]'
                          : 'bg-[#FAF8F5] text-[#4C554F] border-[#EAE4DC] hover:border-[#3D7A5E]'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Shift HP -> HC slider */}
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-[#4C554F] mb-1.5">
                  <span>Décaler HP → HC</span>
                  <span className="text-[#3D7A5E] font-bold">+{shiftPct} %</span>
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
                <div className="text-[11px] text-[#7A837D]">
                  Lave-linge, lave-vaisselle, sèche-linge en différé
                </div>
              </div>

              {/* Tempo Red / Zen Flex Sobriété reduction slider */}
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-[#4C554F] mb-1.5">
                  <span>Effort Rouges / Sobriété</span>
                  <span className="text-[#B93838] font-bold">-{redReductionPct} %</span>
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
                <div className="text-[11px] text-[#7A837D]">
                  Réduction HP sur les 20–22 jours d’hiver
                </div>
              </div>
            </div>
          </div>

          {/* Tariff Comparison Table */}
          <div className="bg-white rounded-2xl border border-[#EAE4DC] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#F1ECE5] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-serif-display text-lg font-bold text-[#1F2421]">
                  Comparateur d’abonnements ({powerKva} kVA)
                </h2>
                <p className="text-xs text-[#6B746E]">
                  Classés du moins cher au plus cher sur la base de ta courbe de charge réelle.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="compact-input px-2.5 py-1.5 rounded-lg border border-[#EAE4DC] text-xs"
                  title="Date début"
                />
                <span className="text-[#7A837D]">→</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="compact-input px-2.5 py-1.5 rounded-lg border border-[#EAE4DC] text-xs"
                  title="Date fin"
                />
              </div>
            </div>

            <div className="divide-y divide-[#F4F0EA]">
              {analytics.tariffs.map((t, idx) => {
                const isWinner = idx === 0;
                return (
                  <div
                    key={t.tariffId}
                    className={`p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                      isWinner ? 'bg-[#F5FAF7]' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${
                            isWinner
                              ? 'bg-[#3D7A5E] text-white'
                              : 'bg-[#F2EDE6] text-[#4C554F]'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <span className="text-sm font-bold text-[#1F2421]">{t.name}</span>
                        <span className="text-[11px] text-[#6B746E]">({t.provider})</span>
                        {isWinner && (
                          <span className="px-2 py-0.5 rounded-full bg-[#3D7A5E] text-white text-[10px] font-bold">
                            Le plus rentable
                          </span>
                        )}
                        {t.isCurrent && (
                          <span className="px-2 py-0.5 rounded-full bg-[#1F2421] text-white text-[10px] font-bold">
                            Mon contrat actuel
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#5D6660] pl-8">
                        <span>Abo : {t.subscriptionMonthly.toFixed(2)} €/mois</span>
                        <span>
                          Période : <strong>{t.periodTotalCost.toFixed(2)} €</strong> (énerg.{' '}
                          {t.periodEnergyCost.toFixed(2)} €)
                        </span>
                        <span>Moy. {t.effectivePricePerKwh.toFixed(4)} €/kWh</span>
                      </div>

                      <div className="flex flex-wrap gap-1.5 pl-8 pt-0.5">
                        {Object.entries(t.breakdown).map(([label, val]) => (
                          <span
                            key={label}
                            className="px-2 py-0.5 rounded-md bg-white border border-[#EAE4DC] text-[11px] text-[#4C554F]"
                          >
                            {label} : {val.kwh} kWh ({val.cost.toFixed(2)} €)
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between lg:justify-end gap-4 pl-8 lg:pl-0 shrink-0">
                      <div className="text-left lg:text-right">
                        <div className="text-lg font-bold text-[#1F2421]">
                          {t.annualProjectedCost} €/an
                        </div>
                        {!t.isCurrent && (
                          <div
                            className={`text-xs font-bold ${
                              t.savingsVsCurrentAnnual > 0
                                ? 'text-[#3D7A5E]'
                                : t.savingsVsCurrentAnnual < 0
                                ? 'text-[#B93838]'
                                : 'text-[#7A837D]'
                            }`}
                          >
                            {t.savingsVsCurrentAnnual > 0
                              ? `Économie : ${t.savingsVsCurrentAnnual} €/an`
                              : t.savingsVsCurrentAnnual < 0
                              ? `+${Math.abs(t.savingsVsCurrentAnnual)} €/an`
                              : 'Équivalent'}
                          </div>
                        )}
                      </div>

                      {!t.isCurrent && (
                        <button
                          type="button"
                          onClick={() => void handleSetCurrentTariff(t.tariffId)}
                          className="px-3 py-1.5 rounded-xl bg-white border border-[#DDD6CC] hover:border-[#3D7A5E] text-xs font-semibold text-[#3F4842] cursor-pointer"
                        >
                          Mon contrat
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Personalized Recommendations ("Quand & Comment") */}
          {analytics.recommendations.length > 0 && (
            <div className="space-y-3">
              <h2 className="font-serif-display text-lg font-bold text-[#1F2421]">
                Plan d’action personnalisé — Quand &amp; Comment optimiser
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {analytics.recommendations.map((rec) => (
                  <div
                    key={rec.id}
                    className={`bg-white rounded-2xl border p-4 space-y-2 ${
                      rec.priority === 'high'
                        ? 'border-[#3D7A5E]/40'
                        : rec.priority === 'medium'
                        ? 'border-[#D4942A]/40'
                        : 'border-[#EAE4DC]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {rec.priority === 'high' ? (
                          <Sparkles className="w-4 h-4 text-[#3D7A5E] shrink-0" />
                        ) : rec.priority === 'medium' ? (
                          <AlertTriangle className="w-4 h-4 text-[#D4942A] shrink-0" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4 text-[#3D7A5E] shrink-0" />
                        )}
                        <h3 className="text-sm font-bold text-[#1F2421]">{rec.title}</h3>
                      </div>
                      {rec.impactEurYear !== null && rec.impactEurYear > 0 && (
                        <span className="shrink-0 px-2 py-0.5 rounded-full bg-[#EEF5F1] text-[#24533E] text-[11px] font-bold">
                          ~{rec.impactEurYear} €/an
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#5D6660] leading-relaxed">{rec.description}</p>
                    <div className="px-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#EFEAE2] text-xs text-[#2E3530]">
                      <strong>Action :</strong> {rec.action}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Best HC Windows for user habits */}
          {analytics.optimalHcWindows.length > 0 && (
            <div className="bg-white rounded-2xl border border-[#EAE4DC] p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#3D7A5E]" />
                <h2 className="font-serif-display text-base font-bold text-[#1F2421]">
                  Meilleure plage Heures Creuses selon tes habitudes
                </h2>
              </div>
              <div className="space-y-2.5">
                {analytics.optimalHcWindows.map((w, i) => (
                  <div key={w.range} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className={i === 0 ? 'font-bold text-[#1F2421]' : 'text-[#4C554F]'}>
                        {w.label} {i === 0 && '★'}
                      </span>
                      <span className="font-semibold text-[#3D7A5E]">
                        {w.hcSharePct} % en HC ({w.hcKwh} kWh)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#F1ECE5] overflow-hidden">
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
        </div>
      )}

      {/* ==================== TAB 2: LOAD CURVE & PROFILES ==================== */}
      {subTab === 'profiles' && analytics && analytics.hasData && (
        <div className="space-y-5">
          {/* 24h Hourly Profile (horizontally scrollable on mobile + tap-to-inspect!) */}
          <div className="bg-white rounded-2xl border border-[#EAE4DC] p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-serif-display text-lg font-bold text-[#1F2421]">
                  Profil horaire moyen (24h)
                </h2>
                <p className="text-xs text-[#6B746E]">
                  Touche une barre pour lire la puissance exacte (vert = HC, ambre = HP).
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-[#3D7A5E]" /> HC
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-[#D4942A]" /> HP
                </span>
              </div>
            </div>

            {(() => {
              const activeH =
                selectedHour !== null
                  ? analytics.hourlyProfile.find((x) => x.hour === selectedHour)
                  : null;
              return activeH ? (
                <div className="px-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC] text-xs flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#1F2421]">
                    {String(activeH.hour).padStart(2, '0')}h00 –{' '}
                    {String((activeH.hour + 1) % 24).padStart(2, '0')}h00 ({activeH.isHc ? 'HC' : 'HP'})
                  </span>
                  <span className="text-[#3F4842]">
                    Moyenne <strong>{activeH.avgPowerW} W</strong> · Pic{' '}
                    <strong>{activeH.maxPowerW} W</strong>
                  </span>
                </div>
              ) : null;
            })()}

            <div className="overflow-x-auto no-scrollbar pb-1">
              <div className="flex items-end gap-1 h-44 pt-4 min-w-[520px]">
                {analytics.hourlyProfile.map((h) => {
                  const pct = Math.max(4, Math.round((h.avgPowerW / maxHourlyW) * 100));
                  const isSel = selectedHour === h.hour;
                  return (
                    <button
                      key={h.hour}
                      type="button"
                      onClick={() => setSelectedHour(isSel ? null : h.hour)}
                      className="flex-1 flex flex-col items-center gap-1 h-full justify-end group cursor-pointer focus:outline-none"
                      title={`${String(h.hour).padStart(2, '0')}h : moy. ${h.avgPowerW} W (pic ${h.maxPowerW} W) — ${h.isHc ? 'HC' : 'HP'}`}
                    >
                      <div
                        className={`text-[9px] font-semibold transition ${
                          isSel
                            ? 'text-[#1F2421] opacity-100'
                            : 'text-[#7A837D] opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {h.avgPowerW}W
                      </div>
                      <div
                        className={`w-full rounded-t-md transition-all ${
                          h.isHc ? 'bg-[#3D7A5E]' : 'bg-[#D4942A]'
                        } ${isSel ? 'ring-2 ring-[#1F2421] ring-offset-1' : ''}`}
                        style={{ height: `${pct}%` }}
                      />
                      <span
                        className={`text-[10px] font-medium ${
                          isSel ? 'text-[#1F2421] font-bold' : 'text-[#6B746E]'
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

          {/* 7x24 Heatmap (tap-to-inspect + color legend) */}
          {analytics.hasLoadCurve && (
            <div className="bg-white rounded-2xl border border-[#EAE4DC] p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-serif-display text-lg font-bold text-[#1F2421]">
                    Carte de chaleur (Jour × Heure)
                  </h2>
                  <p className="text-xs text-[#6B746E]">
                    Touche une case pour voir la puissance moyenne du créneau.
                  </p>
                </div>
                <div className="flex items-center gap-1 text-[10px] text-[#6B746E]">
                  <span>Faible</span>
                  <span className="w-3.5 h-3.5 rounded bg-[#EEF5F1]" />
                  <span className="w-3.5 h-3.5 rounded bg-[#BCE0CD]" />
                  <span className="w-3.5 h-3.5 rounded bg-[#F5D69B]" />
                  <span className="w-3.5 h-3.5 rounded bg-[#E69B6B]" />
                  <span className="w-3.5 h-3.5 rounded bg-[#C84B4B]" />
                  <span>Fort</span>
                </div>
              </div>

              {selectedHeat && (() => {
                const dayLabel = DOW_ROWS.find((d) => d.dow === selectedHeat.dow)?.label || '';
                const cell = analytics.heatmap.find(
                  (c) => c.dow === selectedHeat.dow && c.hour === selectedHeat.hour
                );
                return (
                  <div className="px-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC] text-xs flex items-center justify-between">
                    <span className="font-bold text-[#1F2421]">
                      {dayLabel} · {String(selectedHeat.hour).padStart(2, '0')}h00
                    </span>
                    <span className="font-semibold text-[#2E5F48]">{cell?.avgPowerW || 0} W moy.</span>
                  </div>
                );
              })()}

              <div className="overflow-x-auto pb-1">
                <div className="min-w-[600px] space-y-1">
                  <div className="grid grid-cols-[42px_repeat(24,1fr)] gap-1 text-[10px] text-[#7A837D] text-center">
                    <div />
                    {Array.from({ length: 24 }, (_, h) => (
                      <div key={h}>{String(h).padStart(2, '0')}</div>
                    ))}
                  </div>
                  {DOW_ROWS.map((row) => (
                    <div
                      key={row.dow}
                      className="grid grid-cols-[42px_repeat(24,1fr)] gap-1 items-center"
                    >
                      <div className="text-xs font-semibold text-[#4C554F]">{row.label}</div>
                      {Array.from({ length: 24 }, (_, h) => {
                        const cell = analytics.heatmap.find((c) => c.dow === row.dow && c.hour === h);
                        const w = cell?.avgPowerW || 0;
                        const ratio = w / maxHeatW;
                        const isSel = selectedHeat?.dow === row.dow && selectedHeat?.hour === h;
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
                            onClick={() => setSelectedHeat(isSel ? null : { dow: row.dow, hour: h })}
                            title={`${row.label} ${String(h).padStart(2, '0')}h : ${w} W moy.`}
                            className={`h-6 rounded ${bg} transition hover:ring-2 hover:ring-[#1F2421] cursor-pointer ${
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

          {/* Daily Evolution + Weekday Profile */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Daily series (last 45 days, tap-to-inspect!) */}
            <div className="lg:col-span-2 bg-white rounded-2xl border border-[#EAE4DC] p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-serif-display text-base font-bold text-[#1F2421]">
                  Consommation journalière
                </h2>
                <span className="text-[11px] text-[#7A837D]">
                  Touche un jour · points rouges = pics
                </span>
              </div>
              {selectedDay && (() => {
                const d = analytics.dailySeries.find((x) => x.date === selectedDay);
                if (!d) return null;
                return (
                  <div className="px-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC] text-xs flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#1F2421]">
                      {d.date} {d.isAnomaly ? '⚠️ Pic inhabituel' : ''}
                    </span>
                    <span className="text-[#3F4842]">
                      <strong>{d.kwh} kWh</strong> (HC {d.hcKwh} / HP {d.hpKwh}) · Tempo{' '}
                      <strong>{d.tempoColor}</strong>
                    </span>
                  </div>
                );
              })()}
              <div className="flex items-end gap-1 h-40 overflow-x-auto pb-2">
                {analytics.dailySeries.slice(-45).map((d) => {
                  const totalPct = Math.max(4, Math.round((d.kwh / maxDailyKwh) * 100));
                  const hcRatio = d.kwh > 0 ? (d.hcKwh / d.kwh) * 100 : 0;
                  const isSel = selectedDay === d.date;
                  return (
                    <button
                      key={d.date}
                      type="button"
                      onClick={() => setSelectedDay(isSel ? null : d.date)}
                      className="flex-1 min-w-[10px] h-full flex flex-col justify-end items-center gap-1 cursor-pointer focus:outline-none"
                      title={`${d.date} : ${d.kwh} kWh (HC ${d.hcKwh} / HP ${d.hpKwh}) • Tempo ${d.tempoColor}${d.isAnomaly ? ' ⚠️ Pic inhabituel' : ''}`}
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
                <span>{analytics.dailySeries.slice(-45)[0]?.date}</span>
                <span>{analytics.dailySeries[analytics.dailySeries.length - 1]?.date}</span>
              </div>
            </div>

            {/* Weekday averages */}
            <div className="bg-white rounded-2xl border border-[#EAE4DC] p-5 space-y-3">
              <h2 className="font-serif-display text-base font-bold text-[#1F2421]">
                Moyenne par jour
              </h2>
              <div className="space-y-2.5">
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
          </div>

          {/* Monthly summary & Top Peaks */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-2xl border border-[#EAE4DC] p-5 space-y-3">
              <h2 className="font-serif-display text-base font-bold text-[#1F2421]">
                Synthèse mensuelle
              </h2>
              <div className="divide-y divide-[#F4F0EA] text-xs">
                {analytics.monthlySeries.map((m) => (
                  <div key={m.month} className="py-2 flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#1F2421]">{m.month}</span>
                    <span className="text-[#5D6660]">{m.kwh} kWh ({m.avgDailyKwh} kWh/j)</span>
                    <span className="text-[#3D7A5E] font-medium">{m.hcSharePct} % HC</span>
                    <span className="font-bold text-[#1F2421]">~{m.estimatedCost.toFixed(0)} €</span>
                  </div>
                ))}
              </div>
            </div>

            {analytics.topPeaks.length > 0 && (
              <div className="bg-white rounded-2xl border border-[#EAE4DC] p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Flame className="w-4 h-4 text-[#C84B4B]" />
                  <h2 className="font-serif-display text-base font-bold text-[#1F2421]">
                    Top 10 pics de puissance
                  </h2>
                </div>
                <div className="divide-y divide-[#F4F0EA] text-xs">
                  {analytics.topPeaks.map((pk, idx) => (
                    <div key={pk.ts} className="py-2 flex items-center justify-between gap-2">
                      <span className="text-[#7A837D] w-5">#{idx + 1}</span>
                      <span className="font-medium text-[#1F2421] flex-1">
                        {pk.date} à {String(pk.hour).padStart(2, '0')}h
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

      {/* ==================== TAB 3: IMPORT & LINKY API ==================== */}
      {subTab === 'import' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Enedis CSV / JSON Upload */}
          <div className="bg-white rounded-2xl border border-[#EAE4DC] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Upload className="w-5 h-5 text-[#3D7A5E]" />
              <h2 className="font-serif-display text-lg font-bold text-[#1F2421]">
                Importer un fichier Enedis (CSV ou JSON)
              </h2>
            </div>

            <div className="p-4 rounded-xl bg-[#FAF8F5] border border-dashed border-[#C8C0B4] text-center space-y-3">
              <p className="text-xs text-[#5D6660]">
                Formats reconnus automatiquement : <strong>Courbe de charge Enedis</strong> (pas
                15/30/60 min en W, Wh ou kWh), <strong>Conso quotidienne</strong>,{' '}
                <strong>Puissance max (Pmax)</strong>, ou export JSON Linky.
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.txt,.json"
                onChange={(e) => void handleFileUpload(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={busy}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-4 h-4" />
                {busy ? 'Import en cours…' : 'Choisir un fichier CSV / JSON'}
              </button>
            </div>

            <div className="text-xs text-[#5D6660] space-y-1.5 bg-[#F5FAF7] border border-[#D4E6DC] rounded-xl p-3.5">
              <div className="font-bold text-[#24533E]">Comment récupérer ta courbe sur Enedis ?</div>
              <ol className="list-decimal pl-4 space-y-1">
                <li>
                  Connecte-toi sur <strong>mon-compte-particulier.enedis.fr</strong>
                </li>
                <li>
                  Active la collecte de la courbe de charge (<em>Mes mesures → Heures</em>) si ce
                  n’est pas déjà fait
                </li>
                <li>
                  Clique sur <strong>Télécharger mes données</strong> (CSV « Consommation horaire »
                  et/ou « Puissance maximale ») et importe le fichier ici.
                </li>
              </ol>
            </div>

            <div className="pt-2 border-t border-[#F1ECE5] flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void handleSeedDemo()}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FFF5E2] border border-[#EBD19E] text-[#8E5B0E] text-xs font-semibold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Charger démo 90 jours
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleClearData(true)}
                  disabled={busy}
                  className="px-3 py-2 rounded-xl text-xs text-[#6B746E] hover:bg-[#F5F2EC] cursor-pointer"
                >
                  Retirer démo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm(
                        'Effacer définitivement TOUTES tes données de consommation énergie ?'
                      )
                    ) {
                      void handleClearData(false);
                    }
                  }}
                  disabled={busy}
                  className="px-3 py-2 rounded-xl text-xs text-[#B93838] hover:bg-[#FDECEC] cursor-pointer"
                >
                  Tout effacer
                </button>
              </div>
            </div>
          </div>

          {/* Automatic Linky API Sync */}
          <div className="bg-white rounded-2xl border border-[#EAE4DC] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <CloudDownload className="w-5 h-5 text-[#3B6E9C]" />
              <h2 className="font-serif-display text-lg font-bold text-[#1F2421]">
                Synchronisation API Linky (optionnel)
              </h2>
            </div>

            <p className="text-xs text-[#5D6660]">
              Connecte ton compteur Linky via <strong>Conso API</strong> (<code>conso.boris.sh</code>
              ) ou <strong>MyElectricalData</strong> pour rapatrier automatiquement ta courbe de
              charge 30 min, ta conso quotidienne et tes pics Pmax.
            </p>

            <form onSubmit={(e) => void handleSaveApiConfig(e)} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                    Passerelle API
                  </label>
                  <select
                    value={apiCfg.provider}
                    onChange={(e) =>
                      setApiCfg((prev) => ({
                        ...prev,
                        provider: e.target.value as 'conso_api' | 'myelectricaldata',
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
                  >
                    <option value="conso_api">Conso API (conso.boris.sh)</option>
                    <option value="myelectricaldata">MyElectricalData</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                    Point de Livraison (PRM / PDL)
                  </label>
                  <input
                    type="text"
                    value={apiCfg.prm}
                    onChange={(e) => setApiCfg((prev) => ({ ...prev, prm: e.target.value }))}
                    placeholder="14 chiffres"
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                  Token API{' '}
                  {apiCfg.tokenConfigured && (
                    <span className="text-[#3D7A5E] font-normal">(déjà enregistré et chiffré)</span>
                  )}
                </label>
                <input
                  type="password"
                  value={apiTokenInput}
                  onChange={(e) => setApiTokenInput(e.target.value)}
                  placeholder={
                    apiCfg.tokenConfigured
                      ? 'Laisser vide pour conserver le token actuel'
                      : 'Colle ton token Bearer'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-[#FAF8F5] border border-[#DDD6CC] hover:border-[#3D7A5E] text-xs font-semibold text-[#1F2421] cursor-pointer"
                >
                  Enregistrer les identifiants
                </button>

                <div className="flex items-center gap-2">
                  <select
                    value={syncDays}
                    onChange={(e) => setSyncDays(Number(e.target.value))}
                    className="px-2.5 py-2 rounded-xl border border-[#DDD6CC] text-xs bg-white"
                  >
                    <option value={14}>14 derniers jours</option>
                    <option value={30}>30 derniers jours</option>
                    <option value={60}>60 derniers jours</option>
                    <option value={180}>6 mois (quotidien)</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleSyncApi()}
                    disabled={syncingApi}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingApi ? 'animate-spin' : ''}`} />
                    {syncingApi ? 'Synchro…' : 'Synchroniser'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== TAB 4: CUSTOM TARIFFS ==================== */}
      {subTab === 'tariffs' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs sm:text-sm text-[#5D6660]">
              Les tarifs TRV EDF et offres de marché sont pré-remplis (TTC 6 kVA, ajustés
              automatiquement si tu changes de kVA). Ajoute ton contrat exact pour une comparaison au
              centime près.
            </p>
            <button
              type="button"
              onClick={() => setShowAddTariff((v) => !v)}
              className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#3D7A5E] text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Ajouter un tarif
            </button>
          </div>

          {showAddTariff && (
            <form
              onSubmit={(e) => void handleCreateTariff(e)}
              className="bg-white rounded-2xl border border-[#3D7A5E]/40 p-5 space-y-3"
            >
              <div className="text-sm font-bold text-[#1F2421]">Nouveau contrat / offre</div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={tName}
                  onChange={(e) => setTName(e.target.value)}
                  placeholder="Nom (ex. Octopus Intelligent)"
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
                  <option value="hphc">Heures Pleines / Creuses</option>
                  <option value="weekend">Week-End</option>
                  <option value="tempo">Tempo</option>
                </select>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] text-[#6B746E] mb-1">Puissance (kVA)</label>
                  <input
                    type="number"
                    value={tKva}
                    onChange={(e) => setTKva(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#6B746E] mb-1">Abo €/mois TTC</label>
                  <input
                    type="text"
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
                  className="px-3 py-1.5 rounded-lg text-xs text-[#6B746E] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-[#3D7A5E] text-white cursor-pointer"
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
                className="p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[#1F2421]">{t.name}</span>
                    <span className="text-xs text-[#6B746E]">• {t.provider}</span>
                    {t.is_current === 1 && (
                      <span className="px-2 py-0.5 rounded-full bg-[#1F2421] text-white text-[10px] font-bold">
                        Actuel
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[#5D6660] mt-0.5">
                    {t.power_kva} kVA • {t.subscription_monthly.toFixed(2)} €/mois
                    {t.price_base ? ` • ${t.price_base} €/kWh` : ''}
                    {t.price_hp ? ` • HP ${t.price_hp} €` : ''}
                    {t.price_hc ? ` / HC ${t.price_hc} €` : ''}
                    {t.price_weekend ? ` / WE ${t.price_weekend} €` : ''}
                    {t.type === 'tempo'
                      ? ` • Bleu ${t.price_tempo_blue_hc}/${t.price_tempo_blue_hp} • Blanc ${t.price_tempo_white_hc}/${t.price_tempo_white_hp} • Rouge ${t.price_tempo_red_hc}/${t.price_tempo_red_hp}`
                      : ''}
                    {t.type === 'zen_flex'
                      ? ` • 17h HC Éco ${t.price_hc} / HP ${t.price_hp} • Sobriété ${t.price_tempo_red_hc}/${t.price_tempo_red_hp}`
                      : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {t.is_current !== 1 && (
                    <button
                      type="button"
                      onClick={() => void handleSetCurrentTariff(t.id)}
                      className="px-3 py-1.5 rounded-xl bg-[#FAF8F5] border border-[#DDD6CC] hover:border-[#3D7A5E] text-xs font-semibold text-[#3F4842] cursor-pointer"
                    >
                      Définir actuel
                    </button>
                  )}
                  {!t.code && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteTariff(t.id)}
                      className="p-1.5 rounded-lg text-[#9DA6A0] hover:text-[#B93838] hover:bg-[#FDECEC] cursor-pointer"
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
