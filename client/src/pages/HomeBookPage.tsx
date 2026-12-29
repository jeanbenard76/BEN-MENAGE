import { useMemo, useState, type FormEvent } from 'react';
import {
  Bell,
  BellOff,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  ExternalLink,
  KeyRound,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Pin,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { copyTextSafe, getLocalTodayDateStr, useModalBehavior } from '../utils/ui';
import type {
  Checklist,
  DeadlineCategory,
  HomeBookData,
  HomeDeadline,
  HomeNote,
  HomeNoteCategory,
  HomeNoteField,
  HomeNoteFieldType,
} from '../types';
import { formatDueLabel, formatShortDate } from '../utils/format';

interface HomeBookPageProps {
  data: HomeBookData;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

type SubTab = 'deadlines' | 'notes' | 'checklists';

const DEADLINE_CAT_META: Record<DeadlineCategory, { label: string; emoji: string; badge: string }> = {
  garantie: { label: 'Garantie', emoji: '🛡️', badge: 'bg-[#EEF5F1] text-[#2E5F48]' },
  assurance: { label: 'Assurance', emoji: '📄', badge: 'bg-[#EEF2F7] text-[#35547A]' },
  logement: { label: 'Logement', emoji: '🏠', badge: 'bg-[#FDF1EA] text-[#9A4F25]' },
  admin: { label: 'Administratif', emoji: '🪪', badge: 'bg-[#F5EFF8] text-[#6B467C]' },
  vehicule: { label: 'Véhicule / Vélo', emoji: '🚲', badge: 'bg-[#EDF6EB] text-[#3B6D34]' },
  sante: { label: 'Santé', emoji: '🩺', badge: 'bg-[#FDECEC] text-[#B93838]' },
  abonnement: { label: 'Abonnement', emoji: '💳', badge: 'bg-[#FEF5E7] text-[#A66A15]' },
};

const NOTE_CAT_META: Record<HomeNoteCategory, { label: string; emoji: string }> = {
  acces: { label: 'Accès & Wi-Fi', emoji: '🔑' },
  contacts: { label: 'Contacts utiles', emoji: '☎️' },
  equipements: { label: 'Appareils & Réf.', emoji: '⚙️' },
  dimensions: { label: 'Dimensions', emoji: '📐' },
  infos: { label: 'Divers', emoji: '📌' },
};

const NOTE_FIELD_PRESETS: Record<
  HomeNoteFieldType,
  { defaultLabel: string; placeholder: string; shortBtn: string }
> = {
  phone: { defaultLabel: 'Téléphone', placeholder: '06 12 34 56 78', shortBtn: 'Tél.' },
  email: { defaultLabel: 'Email', placeholder: 'contact@exemple.fr', shortBtn: 'Email' },
  code: { defaultLabel: 'Code', placeholder: 'Ex. A4582B, mot de passe…', shortBtn: 'Code' },
  url: { defaultLabel: 'Site / Lien', placeholder: 'https://…', shortBtn: 'Lien' },
  address: { defaultLabel: 'Adresse', placeholder: '12 rue…', shortBtn: 'Adresse' },
  text: { defaultLabel: 'Info', placeholder: 'N° contrat, étage, réf…', shortBtn: 'Autre' },
};

function renderFieldIcon(type: HomeNoteFieldType) {
  const cls = 'w-3.5 h-3.5 shrink-0 text-[#3D7A5E]';
  if (type === 'phone') return <Phone className={cls} />;
  if (type === 'email') return <Mail className={cls} />;
  if (type === 'code') return <KeyRound className={cls} />;
  if (type === 'url') return <ExternalLink className={cls} />;
  if (type === 'address') return <MapPin className={cls} />;
  return <Tag className={cls} />;
}

const CHECKLIST_EMOJIS = ['✈️', '🧳', '🥂', '🚗', '🏔️', '🏖️', '🎉', '📦', '🧹', '📝'];

export function HomeBookPage({ data, onRefresh, onToast }: HomeBookPageProps) {
  const [subTab, setSubTab] = useState<SubTab>('deadlines');
  const [search, setSearch] = useState('');

  // Deadline modal state
  const [deadlineModalOpen, setDeadlineModalOpen] = useState(false);
  const [editingDeadline, setEditingDeadline] = useState<HomeDeadline | null>(null);
  const [dlTitle, setDlTitle] = useState('');
  const [dlCat, setDlCat] = useState<DeadlineCategory>('garantie');
  const [dlDate, setDlDate] = useState(getLocalTodayDateStr());
  const [dlRecurrence, setDlRecurrence] = useState(0);
  const [dlRemindDays, setDlRemindDays] = useState(30);
  const [dlEmail, setDlEmail] = useState(true);
  const [dlProvider, setDlProvider] = useState('');
  const [dlReference, setDlReference] = useState('');
  const [dlAmount, setDlAmount] = useState('');
  const [dlNotes, setDlNotes] = useState('');
  const [dlSaving, setDlSaving] = useState(false);

  // Note modal state
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<HomeNote | null>(null);
  const [nTitle, setNTitle] = useState('');
  const [nCat, setNCat] = useState<HomeNoteCategory>('acces');
  const [nValue, setNValue] = useState('');
  const [nDetails, setNDetails] = useState('');
  const [nFields, setNFields] = useState<HomeNoteField[]>([]);
  const [nPinned, setNPinned] = useState(false);
  const [nSaving, setNSaving] = useState(false);

  // Checklists state
  const [activeChecklistId, setActiveChecklistId] = useState<number>(data.checklists[0]?.id || 0);
  const [newItemLabel, setNewItemLabel] = useState('');
  const [newItemSection, setNewItemSection] = useState('Général');
  const [showNewChecklist, setShowNewChecklist] = useState(false);
  const [newClTitle, setNewClTitle] = useState('');
  const [newClEmoji, setNewClEmoji] = useState('🧳');
  const [newClDesc, setNewClDesc] = useState('');
  const [optimisticChecks, setOptimisticChecks] = useState<Record<number, boolean>>({});

  useModalBehavior(() => setDeadlineModalOpen(false), deadlineModalOpen);
  useModalBehavior(() => setNoteModalOpen(false), noteModalOpen);

  const alertDeadlinesCount = data.deadlines.filter(
    (d) => !d.completed && (d.status === 'overdue' || d.status === 'upcoming')
  ).length;

  const filteredDeadlines = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return data.deadlines;
    return data.deadlines.filter((d) =>
      `${d.title} ${d.provider} ${d.reference} ${d.notes} ${d.category}`.toLowerCase().includes(q)
    );
  }, [data.deadlines, search]);

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return data.notes;
    return data.notes.filter((n) => {
      const fieldsTxt = (n.fields || []).map((f) => `${f.label} ${f.value}`).join(' ');
      return `${n.title} ${n.value} ${n.details} ${n.category} ${fieldsTxt}`
        .toLowerCase()
        .includes(q);
    });
  }, [data.notes, search]);

  const activeChecklist: Checklist | undefined =
    data.checklists.find((c) => c.id === activeChecklistId) || data.checklists[0];

  const groupedChecklistItems = useMemo(() => {
    if (!activeChecklist) return [];
    const map = new Map<string, Checklist['items']>();
    for (const item of activeChecklist.items) {
      const sec = item.section || 'Général';
      const arr = map.get(sec) || [];
      arr.push(item);
      map.set(sec, arr);
    }
    return Array.from(map.entries());
  }, [activeChecklist]);

  const checklistSections = useMemo(() => {
    const s = new Set<string>(['Général']);
    activeChecklist?.items.forEach((i) => s.add(i.section || 'Général'));
    return Array.from(s);
  }, [activeChecklist]);

  // ---- Deadline handlers ----
  function openCreateDeadline() {
    setEditingDeadline(null);
    setDlTitle('');
    setDlCat('garantie');
    setDlDate(getLocalTodayDateStr());
    setDlRecurrence(0);
    setDlRemindDays(30);
    setDlEmail(true);
    setDlProvider('');
    setDlReference('');
    setDlAmount('');
    setDlNotes('');
    setDeadlineModalOpen(true);
  }

  function openEditDeadline(d: HomeDeadline) {
    setEditingDeadline(d);
    setDlTitle(d.title);
    setDlCat(d.category);
    setDlDate(d.due_date);
    setDlRecurrence(d.recurrence_months);
    setDlRemindDays(d.remind_days_before);
    setDlEmail(d.email_reminder_enabled);
    setDlProvider(d.provider);
    setDlReference(d.reference);
    setDlAmount(d.amount);
    setDlNotes(d.notes);
    setDeadlineModalOpen(true);
  }

  async function handleSaveDeadline(e: FormEvent) {
    e.preventDefault();
    if (!dlTitle.trim()) return;
    setDlSaving(true);
    try {
      const payload = {
        title: dlTitle.trim(),
        category: dlCat,
        due_date: dlDate,
        recurrence_months: Number(dlRecurrence) || 0,
        remind_days_before: Math.max(0, Number(dlRemindDays) || 0),
        email_reminder_enabled: dlEmail,
        provider: dlProvider.trim(),
        reference: dlReference.trim(),
        amount: dlAmount.trim(),
        notes: dlNotes.trim(),
      };
      if (editingDeadline) {
        await api.updateDeadline(editingDeadline.id, payload);
        onToast('Échéance mise à jour.');
      } else {
        await api.createDeadline(payload);
        onToast('Échéance ajoutée !');
      }
      setDeadlineModalOpen(false);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setDlSaving(false);
    }
  }

  async function handleCompleteDeadline(d: HomeDeadline) {
    try {
      await api.completeDeadline(d.id);
      await onRefresh();
      onToast(
        d.recurrence_months > 0
          ? `« ${d.title} » renouvelée (+${d.recurrence_months} mois) !`
          : d.completed
            ? `« ${d.title} » réactivée.`
            : `« ${d.title} » marquée comme réglée !`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleDeleteDeadline(d: HomeDeadline) {
    if (!window.confirm(`Supprimer l’échéance « ${d.title} » ?`)) return;
    try {
      await api.deleteDeadline(d.id);
      setDeadlineModalOpen(false);
      await onRefresh();
      onToast('Échéance supprimée.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  // ---- Home Note handlers ----
  function openCreateNote() {
    setEditingNote(null);
    setNTitle('');
    setNCat('contacts');
    setNValue('');
    setNDetails('');
    setNFields([]);
    setNPinned(false);
    setNoteModalOpen(true);
  }

  function openEditNote(n: HomeNote) {
    setEditingNote(n);
    setNTitle(n.title);
    setNCat(n.category);
    setNValue(n.value);
    setNDetails(n.details);
    setNFields(n.fields ? n.fields.map((f) => ({ ...f })) : []);
    setNPinned(n.pinned);
    setNoteModalOpen(true);
  }

  function addNoteField(type: HomeNoteFieldType) {
    const preset = NOTE_FIELD_PRESETS[type];
    setNFields((prev) => [...prev, { type, label: preset.defaultLabel, value: '' }]);
  }

  function updateNoteField(idx: number, patch: Partial<HomeNoteField>) {
    setNFields((prev) => prev.map((f, i) => (i === idx ? { ...f, ...patch } : f)));
  }

  function removeNoteField(idx: number) {
    setNFields((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSaveNote(e: FormEvent) {
    e.preventDefault();
    if (!nTitle.trim()) return;
    setNSaving(true);
    try {
      const cleanFields = nFields
        .map((f) => ({
          type: f.type,
          label: f.label.trim() || NOTE_FIELD_PRESETS[f.type].defaultLabel,
          value: f.value.trim(),
        }))
        .filter((f) => f.value.length > 0);
      const payload = {
        title: nTitle.trim(),
        category: nCat,
        value: nValue.trim(),
        details: nDetails.trim(),
        fields: cleanFields,
        pinned: nPinned,
      };
      if (editingNote) {
        await api.updateHomeNote(editingNote.id, payload);
        onToast('Fiche mise à jour.');
      } else {
        await api.createHomeNote(payload);
        onToast('Fiche ajoutée au carnet !');
      }
      setNoteModalOpen(false);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setNSaving(false);
    }
  }

  async function handleDeleteNote(n: HomeNote) {
    if (!window.confirm(`Supprimer la fiche « ${n.title} » ?`)) return;
    try {
      await api.deleteHomeNote(n.id);
      setNoteModalOpen(false);
      await onRefresh();
      onToast('Fiche supprimée.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  // ---- Checklist handlers (with optimistic check-off for snappy 4G UX) ----
  async function handleToggleChecklistItem(itemId: number, currentChecked: boolean) {
    const nextVal = !currentChecked;
    setOptimisticChecks((prev) => ({ ...prev, [itemId]: nextVal }));
    try {
      await api.updateChecklistItem(itemId, { checked: nextVal });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setOptimisticChecks((prev) => {
        const next = { ...prev };
        delete next[itemId];
        return next;
      });
    }
  }

  async function handleAddChecklistItem(e: FormEvent) {
    e.preventDefault();
    if (!activeChecklist || !newItemLabel.trim()) return;
    try {
      await api.addChecklistItem(activeChecklist.id, {
        label: newItemLabel.trim(),
        section: newItemSection.trim() || 'Général',
      });
      setNewItemLabel('');
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleDeleteChecklistItem(itemId: number) {
    try {
      await api.deleteChecklistItem(itemId);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleResetChecklist(cl: Checklist) {
    try {
      await api.resetChecklist(cl.id);
      await onRefresh();
      onToast(`Checklist « ${cl.title} » réinitialisée !`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleCreateChecklist(e: FormEvent) {
    e.preventDefault();
    if (!newClTitle.trim()) return;
    try {
      const res = await api.createChecklist({
        title: newClTitle.trim(),
        emoji: newClEmoji,
        description: newClDesc.trim(),
      });
      setNewClTitle('');
      setNewClDesc('');
      setShowNewChecklist(false);
      await onRefresh();
      setActiveChecklistId(res.checklist.id);
      onToast(`Checklist « ${res.checklist.title} » créée !`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleDeleteChecklist(cl: Checklist) {
    if (!window.confirm(`Supprimer définitivement la checklist « ${cl.title} » ?`)) return;
    try {
      await api.deleteChecklist(cl.id);
      await onRefresh();
      onToast('Checklist supprimée.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-[#1F2421]">
            Carnet &amp; Checklists
          </h1>
          <p className="text-sm text-[#5D6660] mt-0.5">
            Garanties, échéances importantes (avec rappels email), infos de l’appart et checklists
            réutilisables.
          </p>
        </div>

        {subTab === 'deadlines' && (
          <button
            type="button"
            onClick={openCreateDeadline}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nouvelle échéance
          </button>
        )}
        {subTab === 'notes' && (
          <button
            type="button"
            onClick={openCreateNote}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nouvelle fiche
          </button>
        )}
        {subTab === 'checklists' && (
          <button
            type="button"
            onClick={() => setShowNewChecklist((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nouvelle checklist
          </button>
        )}
      </div>

      {/* Sub-navigation pills */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        {(
          [
            {
              id: 'deadlines' as const,
              label: 'Échéances & Garanties',
              icon: CalendarClock,
              badge: alertDeadlinesCount > 0 ? alertDeadlinesCount : undefined,
            },
            {
              id: 'notes' as const,
              label: `Infos de l’appart (${data.notes.length})`,
              icon: KeyRound,
            },
            {
              id: 'checklists' as const,
              label: `Checklists (${data.checklists.length})`,
              icon: ClipboardCheck,
            },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                active
                  ? 'bg-[#1F2421] text-white border-[#1F2421]'
                  : 'bg-white text-[#4C554F] border-[#EAE4DC] hover:border-[#3D7A5E]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
              {'badge' in t && t.badge !== undefined && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#D4942A] text-white">
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Quick search bar on Deadlines & Notes */}
      {(subTab === 'deadlines' || subTab === 'notes') && (
        <div className="relative">
          <Search className="w-4 h-4 text-[#8C968F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              subTab === 'notes'
                ? 'Rechercher un code, Wi-Fi, contact, appareil…'
                : 'Rechercher une garantie, assurance, échéance…'
            }
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-[#EAE4DC] text-sm focus:outline-none focus:border-[#3D7A5E]"
          />
        </div>
      )}

      {/* ===================== TAB 1: DEADLINES & WARRANTIES ===================== */}
      {subTab === 'deadlines' && (
        <div className="space-y-3">
          {filteredDeadlines.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#EAE4DC] py-14 text-center">
              <ShieldCheck className="w-10 h-10 text-[#3D7A5E] mx-auto mb-2 opacity-75" />
              <p className="font-semibold text-[#1F2421]">
                {search.trim() ? 'Aucune échéance trouvée' : 'Aucune échéance enregistrée'}
              </p>
              <p className="text-xs text-[#6B746E] mt-1">
                {search.trim()
                  ? 'Essaie un autre mot-clé.'
                  : 'Ajoute tes garanties (Thermomix, électroménager), assurance habitation ou entretiens annuels.'}
              </p>
            </div>
          ) : (
            filteredDeadlines.map((d) => {
              const meta = DEADLINE_CAT_META[d.category] || DEADLINE_CAT_META.logement;
              const badgeCls =
                d.status === 'done'
                  ? 'bg-[#F2EDE6] text-[#6B746E] border-[#E5DFD6]'
                  : d.status === 'overdue'
                    ? 'bg-[#FDECEC] text-[#B93838] border-[#F8D0D0]'
                    : d.status === 'upcoming'
                      ? 'bg-[#FEF5E7] text-[#A66A15] border-[#F6DFB7]'
                      : 'bg-[#EEF5F1] text-[#2E5F48] border-[#D3E6DC]';

              return (
                <div
                  key={d.id}
                  className={`bg-white rounded-2xl border p-4 sm:p-5 transition ${
                    d.completed
                      ? 'border-[#EAE4DC] opacity-65'
                      : d.status === 'overdue'
                        ? 'border-[#F2CECE]'
                        : d.status === 'upcoming'
                          ? 'border-[#F2DCBA]'
                          : 'border-[#EAE4DC]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base">{meta.emoji}</span>
                        <h3
                          className={`font-semibold text-[15px] text-[#1F2421] ${
                            d.completed ? 'line-through' : ''
                          }`}
                        >
                          {d.title}
                        </h3>
                        <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${meta.badge}`}>
                          {meta.label}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5D6660]">
                        <span>
                          Échéance : <strong className="text-[#1F2421]">{formatShortDate(d.due_date)}</strong>{' '}
                          ({d.due_date.slice(0, 4)})
                        </span>
                        {d.recurrence_months > 0 && (
                          <span>
                            · Tous les{' '}
                            {d.recurrence_months === 12
                              ? 'ans'
                              : `${d.recurrence_months} mois`}
                          </span>
                        )}
                        {d.provider && <span>· {d.provider}</span>}
                        {d.reference && <span>· Réf. {d.reference}</span>}
                        {d.amount && <span>· {d.amount}</span>}
                        {d.email_reminder_enabled ? (
                          <span className="inline-flex items-center gap-1 text-[#3D7A5E] font-medium">
                            <Bell className="w-3.5 h-3.5" />
                            Alerte email J-{d.remind_days_before}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#9DA6A0]">
                            <BellOff className="w-3.5 h-3.5" />
                            Sans email
                          </span>
                        )}
                      </div>

                      {d.notes && (
                        <p className="text-xs text-[#6B746E] mt-2 leading-relaxed">{d.notes}</p>
                      )}
                    </div>

                    <span
                      className={`shrink-0 px-3 py-1 rounded-full text-xs font-semibold border ${badgeCls}`}
                    >
                      {d.completed ? 'Réglée' : formatDueLabel(d.days_until_due)}
                    </span>
                  </div>

                  <div className="mt-3.5 pt-3 border-t border-[#F4F0EA] flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleCompleteDeadline(d)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#EEF5F1] text-[#2E5F48] hover:bg-[#3D7A5E] hover:text-white transition cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      {d.recurrence_months > 0
                        ? `Fait (renouveler +${d.recurrence_months} mois)`
                        : d.completed
                          ? 'Réactiver'
                          : 'Marquer réglée'}
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditDeadline(d)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#5D6660] hover:text-[#1F2421] hover:bg-[#F5F2EC] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Modifier
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ===================== TAB 2: APARTMENT INFO NOTES ===================== */}
      {subTab === 'notes' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredNotes.length === 0 ? (
            <div className="md:col-span-2 bg-white rounded-2xl border border-[#EAE4DC] py-14 text-center">
              <BookOpen className="w-10 h-10 text-[#3D7A5E] mx-auto mb-2 opacity-75" />
              <p className="font-semibold text-[#1F2421]">
                {search.trim() ? 'Aucune fiche trouvée' : 'Aucune fiche dans le carnet'}
              </p>
            </div>
          ) : (
            filteredNotes.map((n) => {
              const meta = NOTE_CAT_META[n.category] || NOTE_CAT_META.infos;
              return (
                <div
                  key={n.id}
                  className={`bg-white rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-3 ${
                    n.pinned ? 'border-[#3D7A5E]/40 shadow-sm' : 'border-[#EAE4DC]'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-lg">{meta.emoji}</span>
                        <div className="min-w-0">
                          <h3 className="font-semibold text-sm text-[#1F2421] truncate">
                            {n.title}
                          </h3>
                          <span className="text-[11px] text-[#7A837D]">{meta.label}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {n.pinned && <Pin className="w-3.5 h-3.5 text-[#3D7A5E]" />}
                        <button
                          type="button"
                          onClick={() => openEditNote(n)}
                          className="p-1.5 rounded-lg text-[#6B746E] hover:bg-[#F5F2EC] cursor-pointer"
                          title="Modifier"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {n.value && (
                      <div className="mt-3 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC]">
                        <span className="text-xs font-semibold text-[#1F2421] break-all">
                          {n.value}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await copyTextSafe(n.value);
                            onToast(ok ? `« ${n.title} » copié !` : 'Copie impossible sur ce navigateur.');
                          }}
                          className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-[#5D6660] hover:text-[#3D7A5E] hover:bg-white cursor-pointer"
                          title="Copier"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {/* Structured optional fields (phone, email, code, link, address, custom) — shown ONLY if present */}
                    {n.fields && n.fields.length > 0 && (
                      <div className="mt-2.5 space-y-1.5">
                        {n.fields.map((field, fIdx) => {
                          const href =
                            field.type === 'phone'
                              ? `tel:${field.value.replace(/[^+\d]/g, '')}`
                              : field.type === 'email'
                                ? `mailto:${field.value}`
                                : field.type === 'url'
                                  ? /^https?:\/\//i.test(field.value)
                                    ? field.value
                                    : `https://${field.value}`
                                  : null;
                          return (
                            <div
                              key={fIdx}
                              className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC]"
                            >
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                {renderFieldIcon(field.type)}
                                <div className="min-w-0 flex-1">
                                  {field.label && (
                                    <div className="text-[10px] font-medium text-[#7A837D] leading-tight">
                                      {field.label}
                                    </div>
                                  )}
                                  {href ? (
                                    <a
                                      href={href}
                                      target={field.type === 'url' ? '_blank' : undefined}
                                      rel={field.type === 'url' ? 'noreferrer' : undefined}
                                      className="text-xs font-semibold text-[#24533E] hover:underline break-all block"
                                    >
                                      {field.value}
                                    </a>
                                  ) : (
                                    <span className="text-xs font-semibold text-[#1F2421] break-all block">
                                      {field.value}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await copyTextSafe(field.value);
                                  onToast(
                                    ok
                                      ? `${field.label || 'Info'} copié !`
                                      : 'Copie impossible sur ce navigateur.'
                                  );
                                }}
                                aria-label={`Copier ${field.label || field.value}`}
                                className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-[#5D6660] hover:text-[#3D7A5E] hover:bg-white cursor-pointer"
                                title="Copier"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {n.details && (
                      <div className="mt-2.5 flex items-start justify-between gap-2 px-3 py-2 rounded-xl bg-[#FCFAF7] border border-[#F1ECE5]">
                        <p className="text-xs text-[#5D6660] whitespace-pre-line leading-relaxed select-text flex-1">
                          {n.details}
                        </p>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await copyTextSafe(n.details);
                            onToast(
                              ok
                                ? `Description de « ${n.title} » copiée !`
                                : 'Copie impossible sur ce navigateur.'
                            );
                          }}
                          className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-[#5D6660] hover:text-[#3D7A5E] hover:bg-white cursor-pointer"
                          title="Copier le message / description"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {(n.value || n.details || (n.fields && n.fields.length > 0)) && (
                    <div className="pt-2 border-t border-[#F4F0EA] flex justify-end">
                      <button
                        type="button"
                        onClick={async () => {
                          const fieldLines = (n.fields || []).map((f) =>
                            f.label ? `${f.label} : ${f.value}` : f.value
                          );
                          const parts = [
                            `${meta.emoji} ${n.title}`,
                            n.value ? n.value : '',
                            ...fieldLines,
                            n.details ? n.details : '',
                          ].filter(Boolean);
                          const ok = await copyTextSafe(parts.join('\n'));
                          onToast(
                            ok
                              ? `Fiche complète « ${n.title} » copiée !`
                              : 'Copie impossible sur ce navigateur.'
                          );
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#3D7A5E] hover:bg-[#EEF5F1] transition cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        Copier tout
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ===================== TAB 3: REUSABLE CHECKLISTS ===================== */}
      {subTab === 'checklists' && (
        <div className="space-y-4">
          {/* New Checklist Form */}
          {showNewChecklist && (
            <form
              onSubmit={handleCreateChecklist}
              className="bg-white rounded-2xl border border-[#3D7A5E]/40 p-4 sm:p-5 space-y-3 shadow-sm"
            >
              <div className="text-sm font-semibold text-[#1F2421]">
                Créer une checklist réutilisable
              </div>
              <div className="flex flex-wrap gap-1.5">
                {CHECKLIST_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setNewClEmoji(em)}
                    className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer ${
                      newClEmoji === em
                        ? 'bg-[#EEF5F1] border-[#3D7A5E]'
                        : 'bg-[#FAF8F5] border-[#EAE4DC]'
                    }`}
                  >
                    {em}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={newClTitle}
                  onChange={(e) => setNewClTitle(e.target.value)}
                  placeholder="Titre (ex. Départ ski, Séjour famille...)"
                  className="px-3.5 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                  required
                />
                <input
                  type="text"
                  value={newClDesc}
                  onChange={(e) => setNewClDesc(e.target.value)}
                  placeholder="Courte description (optionnel)"
                  className="px-3.5 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewChecklist(false)}
                  className="px-3 py-1.5 rounded-lg text-xs text-[#6B746E] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-[#3D7A5E] text-white cursor-pointer"
                >
                  Créer
                </button>
              </div>
            </form>
          )}

          {/* Checklist selector: compact horizontal scroll on mobile, 3-col grid on tablet+ */}
          <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-0.5 sm:grid sm:grid-cols-3 sm:overflow-visible">
            {data.checklists.map((cl) => {
              const active = cl.id === activeChecklist?.id;
              const pct =
                cl.total_count > 0 ? Math.round((cl.checked_count / cl.total_count) * 100) : 0;
              return (
                <button
                  key={cl.id}
                  type="button"
                  onClick={() => setActiveChecklistId(cl.id)}
                  className={`shrink-0 w-44 sm:w-auto text-left p-3.5 sm:p-4 rounded-2xl border transition cursor-pointer ${
                    active
                      ? 'bg-[#1F2421] text-white border-[#1F2421] shadow-sm'
                      : 'bg-white text-[#1F2421] border-[#EAE4DC] hover:border-[#3D7A5E]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xl">{cl.emoji}</span>
                    <span
                      className={`text-xs font-bold ${
                        active ? 'text-[#8FD1AE]' : 'text-[#3D7A5E]'
                      }`}
                    >
                      {cl.checked_count}/{cl.total_count}
                    </span>
                  </div>
                  <div className="font-semibold text-sm mt-2 leading-snug">{cl.title}</div>
                  <div
                    className={`mt-2.5 h-1.5 rounded-full overflow-hidden ${
                      active ? 'bg-white/15' : 'bg-[#EFEAE2]'
                    }`}
                  >
                    <div
                      className="h-full rounded-full bg-[#3D7A5E] transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Checklist workspace */}
          {activeChecklist && (
            <div className="bg-white rounded-2xl border border-[#EAE4DC] overflow-hidden shadow-[0_1px_3px_rgba(31,36,33,0.04)]">
              <div className="px-5 py-4 bg-[#FAF8F5] border-b border-[#F1ECE5] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif-display text-lg font-bold text-[#1F2421] flex items-center gap-2">
                    <span>{activeChecklist.emoji}</span>
                    {activeChecklist.title}
                  </h2>
                  {activeChecklist.description && (
                    <p className="text-xs text-[#6B746E] mt-0.5">{activeChecklist.description}</p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleResetChecklist(activeChecklist)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#DDD6CC] hover:border-[#3D7A5E] text-xs font-semibold text-[#1F2421] transition cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[#3D7A5E]" />
                    Tout décocher (réutiliser)
                  </button>
                  {data.checklists.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteChecklist(activeChecklist)}
                      className="p-2 rounded-xl text-[#9DA6A0] hover:text-[#B93838] hover:bg-[#FDECEC] cursor-pointer"
                      title="Supprimer cette checklist"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Quick add item */}
              <form
                onSubmit={handleAddChecklistItem}
                className="p-4 border-b border-[#F1ECE5] grid grid-cols-1 sm:grid-cols-12 gap-2"
              >
                <input
                  type="text"
                  value={newItemLabel}
                  onChange={(e) => setNewItemLabel(e.target.value)}
                  placeholder="Ajouter un point à vérifier..."
                  className="sm:col-span-7 px-3.5 py-2 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E]"
                  required
                />
                <input
                  type="text"
                  list="checklist-sections-list"
                  value={newItemSection}
                  onChange={(e) => setNewItemSection(e.target.value)}
                  placeholder="Section"
                  className="sm:col-span-3 px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                />
                <datalist id="checklist-sections-list">
                  {checklistSections.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
                <button
                  type="submit"
                  className="sm:col-span-2 px-4 py-2 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs font-semibold cursor-pointer"
                >
                  + Ajouter
                </button>
              </form>

              {/* All-checked celebration */}
              {activeChecklist.total_count > 0 &&
                activeChecklist.checked_count === activeChecklist.total_count && (
                  <div className="px-5 py-3 bg-[#EEF5F1] text-[#24533E] text-xs font-semibold flex items-center gap-2 border-b border-[#D4E6DC]">
                    <CheckCircle2 className="w-4 h-4 text-[#3D7A5E]" />
                    Tout est vérifié ! Vous êtes 100 % prêts.
                  </div>
                )}

              {/* Grouped items */}
              <div className="p-4 sm:p-5 space-y-5">
                {groupedChecklistItems.length === 0 ? (
                  <p className="text-xs text-[#6B746E] text-center py-6">
                    Ajoute ton premier élément ci-dessus.
                  </p>
                ) : (
                  groupedChecklistItems.map(([section, items]) => (
                    <div key={section}>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#3D7A5E] mb-2">
                        {section}
                      </div>
                      <div className="divide-y divide-[#F4F0EA] border border-[#EAE4DC] rounded-xl overflow-hidden">
                        {items.map((item) => {
                          const isChecked =
                            optimisticChecks[item.id] !== undefined
                              ? optimisticChecks[item.id]
                              : item.checked;
                          return (
                            <div
                              key={item.id}
                              className={`px-3.5 py-2.5 flex items-center justify-between gap-2 transition ${
                                isChecked ? 'bg-[#FAF8F5]/75 opacity-70' : 'bg-white hover:bg-[#FCFAF7]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => void handleToggleChecklistItem(item.id, isChecked)}
                                className="flex items-center gap-3 min-w-0 flex-1 py-1 text-left cursor-pointer"
                              >
                                <span
                                  className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 border-2 transition ${
                                    isChecked
                                      ? 'bg-[#3D7A5E] border-[#3D7A5E] text-white'
                                      : 'border-[#C8C0B4] bg-white'
                                  }`}
                                >
                                  {isChecked && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                                </span>
                                <span
                                  className={`text-sm ${
                                    isChecked ? 'line-through text-[#6B746E]' : 'text-[#1F2421]'
                                  }`}
                                >
                                  {item.label}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteChecklistItem(item.id)}
                                aria-label={`Supprimer ${item.label}`}
                                className="w-9 h-9 rounded-xl flex items-center justify-center text-[#9DA6A0] hover:text-[#B93838] hover:bg-[#FDECEC] cursor-pointer shrink-0"
                                title="Supprimer"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================== DEADLINE MODAL ===================== */}
      {deadlineModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setDeadlineModalOpen(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-2xl border border-[#EAE4DC] shadow-2xl w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
          >
            <div className="px-5 py-4 border-b border-[#F1ECE5] flex items-center justify-between shrink-0">
              <h3 className="font-serif-display text-lg font-bold text-[#1F2421]">
                {editingDeadline ? 'Modifier l’échéance' : 'Nouvelle échéance / garantie'}
              </h3>
              <button
                type="button"
                onClick={() => setDeadlineModalOpen(false)}
                aria-label="Fermer"
                className="p-2 -mr-1 rounded-xl text-[#6B746E] hover:bg-[#F5F2EC] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveDeadline} className="p-5 space-y-4 overflow-y-auto flex-1">
              <div>
                <label className="block text-xs font-semibold text-[#4C554F] mb-1">Titre *</label>
                <input
                  type="text"
                  value={dlTitle}
                  onChange={(e) => setDlTitle(e.target.value)}
                  placeholder="Ex. Fin de garantie Thermomix, Assurance auto..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDD6CC] text-sm"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                    Catégorie
                  </label>
                  <select
                    value={dlCat}
                    onChange={(e) => setDlCat(e.target.value as DeadlineCategory)}
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
                  >
                    {Object.entries(DEADLINE_CAT_META).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.emoji} {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                    Date d’échéance *
                  </label>
                  <input
                    type="date"
                    value={dlDate}
                    onChange={(e) => setDlDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                    Récurrence
                  </label>
                  <select
                    value={dlRecurrence}
                    onChange={(e) => setDlRecurrence(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
                  >
                    <option value={0}>Date unique (ex. fin de garantie)</option>
                    <option value={6}>Tous les 6 mois</option>
                    <option value={12}>Tous les ans</option>
                    <option value={24}>Tous les 2 ans (ex. contrôle technique)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                    Prévenir combien de jours avant ?
                  </label>
                  <select
                    value={dlRemindDays}
                    onChange={(e) => setDlRemindDays(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
                  >
                    <option value={7}>7 jours avant (J-7)</option>
                    <option value={15}>15 jours avant (J-15)</option>
                    <option value={30}>30 jours avant (J-30)</option>
                    <option value={60}>60 jours avant (J-60)</option>
                    <option value={90}>90 jours avant (J-90)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={dlProvider}
                  onChange={(e) => setDlProvider(e.target.value)}
                  placeholder="Organisme / Marque"
                  className="px-3 py-2 rounded-xl border border-[#DDD6CC] text-xs"
                />
                <input
                  type="text"
                  value={dlReference}
                  onChange={(e) => setDlReference(e.target.value)}
                  placeholder="N° contrat / facture"
                  className="px-3 py-2 rounded-xl border border-[#DDD6CC] text-xs"
                />
                <input
                  type="text"
                  value={dlAmount}
                  onChange={(e) => setDlAmount(e.target.value)}
                  placeholder="Montant (optionnel)"
                  className="px-3 py-2 rounded-xl border border-[#DDD6CC] text-xs"
                />
              </div>

              <textarea
                rows={2}
                value={dlNotes}
                onChange={(e) => setDlNotes(e.target.value)}
                placeholder="Notes, contacts ou détails utiles..."
                className="w-full px-3.5 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              />

              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC] cursor-pointer">
                <input
                  type="checkbox"
                  checked={dlEmail}
                  onChange={(e) => setDlEmail(e.target.checked)}
                  className="w-4 h-4 accent-[#3D7A5E]"
                />
                <span className="text-xs font-medium text-[#2E3530]">
                  Envoyer un rappel automatique par email à partir de J-{dlRemindDays}
                </span>
              </label>

              <div className="flex items-center justify-between pt-2 border-t border-[#F1ECE5]">
                {editingDeadline ? (
                  <button
                    type="button"
                    onClick={() => handleDeleteDeadline(editingDeadline)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold text-[#B93838] hover:bg-[#FDECEC] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    Supprimer
                  </button>
                ) : (
                  <div />
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setDeadlineModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-sm text-[#5D6660] hover:bg-[#F5F2EC] cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={dlSaving}
                    className="px-5 py-2 rounded-xl text-sm font-semibold bg-[#3D7A5E] text-white hover:bg-[#2E5F48] cursor-pointer disabled:opacity-50"
                  >
                    {dlSaving ? 'Enregistrement...' : 'Enregistrer'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================== APARTMENT NOTE MODAL ===================== */}
      {noteModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setNoteModalOpen(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-2xl border border-[#EAE4DC] shadow-2xl w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
          >
            <div className="px-5 py-4 border-b border-[#F1ECE5] flex items-center justify-between shrink-0">
              <h3 className="font-serif-display text-lg font-bold text-[#1F2421]">
                {editingNote ? 'Modifier la fiche' : 'Nouvelle fiche pratique'}
              </h3>
              <button
                type="button"
                onClick={() => setNoteModalOpen(false)}
                aria-label="Fermer"
                className="p-2 -mr-1 rounded-xl text-[#6B746E] hover:bg-[#F5F2EC] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveNote} className="p-5 space-y-4 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#4C554F] mb-1">Titre *</label>
                  <input
                    type="text"
                    value={nTitle}
                    onChange={(e) => setNTitle(e.target.value)}
                    placeholder="Ex. Wi-Fi, Plombier, Digicode..."
                    className="w-full px-3.5 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                    Catégorie
                  </label>
                  <select
                    value={nCat}
                    onChange={(e) => setNCat(e.target.value as HomeNoteCategory)}
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
                  >
                    {Object.entries(NOTE_CAT_META).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.emoji} {v.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                  Info principale (optionnel — ex. mot de passe Wi-Fi, digicode)
                </label>
                <input
                  type="text"
                  value={nValue}
                  onChange={(e) => setNValue(e.target.value)}
                  placeholder="Laisse vide si tu préfères utiliser les champs ci-dessous"
                  className="w-full px-3.5 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                />
              </div>

              {/* Optional on-demand fields (phone, email, code, link, address, custom) — zero clutter when unused */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <label className="text-xs font-semibold text-[#4C554F]">
                    Coordonnées &amp; champs à ajouter
                  </label>
                  <span className="text-[11px] text-[#7A837D]">Ajoute uniquement l’utile</span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(
                    ['phone', 'email', 'code', 'url', 'address', 'text'] as HomeNoteFieldType[]
                  ).map((ft) => (
                    <button
                      key={ft}
                      type="button"
                      onClick={() => addNoteField(ft)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#FAF8F5] border border-[#E3DDD3] hover:border-[#3D7A5E] hover:bg-[#EEF5F1] text-xs font-semibold text-[#2E3530] transition cursor-pointer"
                    >
                      <Plus className="w-3 h-3 text-[#3D7A5E]" />
                      {renderFieldIcon(ft)}
                      <span>{NOTE_FIELD_PRESETS[ft].shortBtn}</span>
                    </button>
                  ))}
                </div>

                {nFields.length > 0 && (
                  <div className="space-y-2 pt-1">
                    {nFields.map((field, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC] space-y-1.5 sm:space-y-0 sm:flex sm:items-center sm:gap-2"
                      >
                        <div className="flex items-center gap-1.5 sm:w-36 shrink-0">
                          {renderFieldIcon(field.type)}
                          <input
                            type="text"
                            value={field.label}
                            onChange={(e) => updateNoteField(idx, { label: e.target.value })}
                            placeholder={NOTE_FIELD_PRESETS[field.type].defaultLabel}
                            className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-xs font-semibold"
                          />
                          <button
                            type="button"
                            onClick={() => removeNoteField(idx)}
                            aria-label="Retirer ce champ"
                            className="sm:hidden shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-[#9DA6A0] hover:text-[#B93838] hover:bg-[#FDECEC] cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        <input
                          type={
                            field.type === 'phone'
                              ? 'tel'
                              : field.type === 'email'
                                ? 'email'
                                : 'text'
                          }
                          inputMode={
                            field.type === 'phone'
                              ? 'tel'
                              : field.type === 'email'
                                ? 'email'
                                : field.type === 'url'
                                  ? 'url'
                                  : 'text'
                          }
                          value={field.value}
                          onChange={(e) => updateNoteField(idx, { value: e.target.value })}
                          placeholder={NOTE_FIELD_PRESETS[field.type].placeholder}
                          className="w-full sm:flex-1 px-2.5 py-1.5 rounded-lg border border-[#DDD6CC] bg-white text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => removeNoteField(idx)}
                          aria-label="Retirer ce champ"
                          className="hidden sm:flex shrink-0 w-8 h-8 rounded-lg items-center justify-center text-[#9DA6A0] hover:text-[#B93838] hover:bg-[#FDECEC] cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                  Détails / message libre (optionnel)
                </label>
                <textarea
                  rows={3}
                  value={nDetails}
                  onChange={(e) => setNDetails(e.target.value)}
                  placeholder="Instructions invités, horaires, remarques…"
                  className="w-full px-3.5 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-[#2E3530] cursor-pointer">
                <input
                  type="checkbox"
                  checked={nPinned}
                  onChange={(e) => setNPinned(e.target.checked)}
                  className="w-4 h-4 accent-[#3D7A5E]"
                />
                Épingler cette fiche en haut du carnet
              </label>

              <div className="flex items-center justify-between pt-2 border-t border-[#F1ECE5]">
                {editingNote ? (
                  <button
                    type="button"
                    onClick={() => handleDeleteNote(editingNote)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold text-[#B93838] hover:bg-[#FDECEC] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    Supprimer
                  </button>
                ) : (
                  <div />
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setNoteModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-sm text-[#5D6660] hover:bg-[#F5F2EC] cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={nSaving}
                    className="px-5 py-2 rounded-xl text-sm font-semibold bg-[#3D7A5E] text-white hover:bg-[#2E5F48] cursor-pointer disabled:opacity-50"
                  >
                    {nSaving ? 'Enregistrement...' : 'Enregistrer'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
