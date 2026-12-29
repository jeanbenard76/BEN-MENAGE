import { useEffect, useState, type FormEvent } from 'react';
import {
  Bell,
  CheckCircle2,
  Database,
  Download,
  Mail,
  Pencil,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  AppSettings,
  CookidooStatus,
  DeadlineReminderCandidate,
  EmailLog,
  ReminderCandidate,
  User,
} from '../types';
import { formatRelativeTime, getInitials } from '../utils/format';

interface SettingsPageProps {
  currentUser: User;
  users: User[];
  onUsersChanged: () => Promise<void>;
  onHouseholdNameChanged: (name: string) => void;
  onToast: (msg: string) => void;
}

const AVATAR_COLORS = ['#3D7A5E', '#D97742', '#3B6E9C', '#8B5A8E', '#B85C5C', '#5B7A3D'];

export function SettingsPage({
  currentUser,
  users,
  onUsersChanged,
  onHouseholdNameChanged,
  onToast,
}: SettingsPageProps) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [previewTasks, setPreviewTasks] = useState<ReminderCandidate[]>([]);
  const [previewDeadlines, setPreviewDeadlines] = useState<DeadlineReminderCandidate[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [testEmailTarget, setTestEmailTarget] = useState(currentUser.email);

  // Cookidoo settings state
  const [cookidoo, setCookidoo] = useState<CookidooStatus | null>(null);
  const [ckEmail, setCkEmail] = useState('');
  const [ckPassword, setCkPassword] = useState('');
  const [ckRegion, setCkRegion] = useState('fr|fr-FR');
  const [ckBusy, setCkBusy] = useState(false);

  // Add new household member state
  const [showAddUser, setShowAddUser] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newColor, setNewColor] = useState('#D97742');

  // Inline user profile / password editor
  const [settingsTab, setSettingsTab] = useState<'email' | 'household' | 'integrations'>('email');
  const [editingUserId, setEditingUserId] = useState<number | null>(null);
  const [editUserName, setEditUserName] = useState('');
  const [editUserEmail, setEditUserEmail] = useState('');
  const [editUserPassword, setEditUserPassword] = useState('');
  const [editUserColor, setEditUserColor] = useState(AVATAR_COLORS[0]);
  const [savingUserEdit, setSavingUserEdit] = useState(false);

  function startEditUser(u: User) {
    setEditingUserId(u.id);
    setEditUserName(u.name);
    setEditUserEmail(u.email);
    setEditUserPassword('');
    setEditUserColor(u.avatar_color);
  }

  async function handleSaveUserEdit(e: FormEvent, u: User) {
    e.preventDefault();
    if (!editUserName.trim() || !editUserEmail.trim()) return;
    const pwd = editUserPassword.trim();
    if (pwd.length > 0 && pwd.length < 6) {
      onToast('Le nouveau mot de passe doit faire au moins 6 caractères.');
      return;
    }
    setSavingUserEdit(true);
    try {
      await api.updateUser(u.id, {
        name: editUserName.trim(),
        email: editUserEmail.trim(),
        avatarColor: editUserColor,
        ...(pwd.length >= 6 ? { password: pwd } : {}),
      });
      setEditingUserId(null);
      setEditUserPassword('');
      await onUsersChanged();
      onToast(`Profil de ${editUserName.trim()} mis à jour !`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur mise à jour profil');
    } finally {
      setSavingUserEdit(false);
    }
  }

  async function loadSettings() {
    setLoading(true);
    try {
      const [data, ckStatus] = await Promise.all([
        api.getSettings(),
        api.getCookidooStatus().catch(() => null),
      ]);
      setSettings(data.settings);
      setPreviewTasks(data.previewTasks);
      setPreviewDeadlines(data.previewDeadlines || []);
      setEmailLogs(data.emailLogs);
      if (ckStatus) {
        setCookidoo(ckStatus);
        setCkEmail(ckStatus.email || '');
        setCkRegion(`${ckStatus.country || 'fr'}|${ckStatus.language || 'fr-FR'}`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur chargement paramètres');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSettings();
  }, []);

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      await api.saveSettings({
        household_name: settings.household_name,
        app_url: settings.app_url,
        email_enabled: settings.email_enabled,
        email_check_time: settings.email_check_time,
        default_grace_days: settings.default_grace_days,
        reminder_cooldown_days: settings.reminder_cooldown_days,
        email_include_low_stock: settings.email_include_low_stock,
        email_daily_global: settings.email_daily_global ?? 'true',
        email_mode: settings.email_mode,
        smtp_host: settings.smtp_host,
        smtp_port: settings.smtp_port,
        smtp_secure: settings.smtp_secure,
        smtp_user: settings.smtp_user,
        smtp_pass: settings.smtp_pass,
        smtp_from: settings.smtp_from,
      });
      onHouseholdNameChanged(settings.household_name);
      onToast('Paramètres enregistrés !');
      await loadSettings();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur d’enregistrement');
    } finally {
      setSaving(false);
    }
  }

  async function handleTestEmail() {
    setTesting(true);
    try {
      const res = await api.sendTestEmail(testEmailTarget);
      onToast(res.message);
      await loadSettings();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Échec du test SMTP');
      await loadSettings();
    } finally {
      setTesting(false);
    }
  }

  async function handleSendNow() {
    setDispatching(true);
    try {
      const res = await api.sendRemindersNow(true);
      onToast(res.message);
      await loadSettings();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur envoi rappels');
      await loadSettings();
    } finally {
      setDispatching(false);
    }
  }

  async function handleSaveAndConnectCookidoo(e: FormEvent) {
    e.preventDefault();
    if (!ckEmail.trim()) return;
    setCkBusy(true);
    try {
      const [country, language] = ckRegion.split('|');
      await api.saveCookidooConfig({
        email: ckEmail.trim(),
        password: ckPassword || undefined,
        country,
        language,
      });
      const res = await api.connectCookidoo();
      setCookidoo(res.status);
      setCkPassword('');
      onToast(
        `Connecté à Cookidoo (${res.profile?.username || ckEmail})${
          res.profile?.devices?.length ? ` · ${res.profile.devices.join(', ')}` : ''
        } !`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Échec de connexion Cookidoo');
      const st = await api.getCookidooStatus().catch(() => null);
      if (st) setCookidoo(st);
    } finally {
      setCkBusy(false);
    }
  }

  async function handleDisconnectCookidoo() {
    setCkBusy(true);
    try {
      const res = await api.disconnectCookidoo();
      setCookidoo(res.status);
      setCkPassword('');
      onToast('Compte Cookidoo déconnecté.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setCkBusy(false);
    }
  }

  async function handleToggleUserEmail(user: User) {
    try {
      await api.updateUser(user.id, { receiveEmails: !user.receive_emails });
      await onUsersChanged();
      onToast(
        !user.receive_emails
          ? `Emails activés pour ${user.name}`
          : `Emails désactivés pour ${user.name}`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleAddUser(e: FormEvent) {
    e.preventDefault();
    try {
      await api.createUser({
        name: newName.trim(),
        email: newEmail.trim(),
        password: newPassword,
        avatarColor: newColor,
        receiveEmails: true,
      });
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setShowAddUser(false);
      await onUsersChanged();
      onToast('Compte ajouté au foyer !');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Impossible d’ajouter le compte');
    }
  }

  async function handleDeleteUser(user: User) {
    if (!window.confirm(`Supprimer le compte de ${user.name} ?`)) return;
    try {
      await api.deleteUser(user.id);
      await onUsersChanged();
      onToast(`Compte de ${user.name} supprimé.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  if (loading || !settings) {
    return (
      <div className="py-16 text-center text-sm text-[#6B746E]">Chargement des paramètres...</div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="hidden lg:block">
        <h1 className="font-serif-display text-3xl font-bold text-[#1F2421]">
          Rappels &amp; Paramètres
        </h1>
        <p className="text-sm text-[#5D6660] mt-0.5">
          Configure les emails automatiques, les règles de deadline et les membres de votre foyer.
        </p>
      </div>

      {/* Clean sub-tabs so Settings is effortless on smartphones instead of a 1000-line scroll */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        {(
          [
            { id: 'email', label: '📧 Rappels & Email' },
            { id: 'household', label: `👥 Foyer (${users.length})` },
            { id: 'integrations', label: '🍲 Cookidoo & Backup' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSettingsTab(tab.id)}
            className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
              settingsTab === tab.id
                ? 'bg-[#1F2421] text-white border-[#1F2421]'
                : 'bg-white text-[#4C554F] border-[#EAE4DC] hover:border-[#3D7A5E]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Main settings form + email preview & logs */}
      {settingsTab === 'email' && (
      <div className="space-y-5">
      <form onSubmit={handleSaveSettings} className="space-y-6">
        {/* Section 1: Automatic email reminder rules */}
        <section className="bg-white rounded-2xl border border-[#EAE4DC] p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1ECE5] pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#EEF5F1] text-[#3D7A5E] flex items-center justify-center">
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-serif-display text-lg font-bold text-[#1F2421]">
                  Récapitulatif quotidien &amp; Rappels email
                </h2>
                <p className="text-xs text-[#6B746E]">
                  1 email par jour avec les tâches du jour et un récap global de toute la maison
                  (courses, menu, stocks, échéances, énergie).
                </p>
              </div>
            </div>

            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
              <span className="text-xs font-semibold text-[#1F2421]">
                {settings.email_enabled === 'true' ? 'Activés' : 'Désactivés'}
              </span>
              <input
                type="checkbox"
                checked={settings.email_enabled === 'true'}
                onChange={(e) =>
                  setSettings({ ...settings, email_enabled: e.target.checked ? 'true' : 'false' })
                }
                className="w-5 h-5 accent-[#3D7A5E]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Heure d’envoi (Paris)
              </label>
              <input
                type="time"
                value={settings.email_check_time}
                onChange={(e) => setSettings({ ...settings, email_check_time: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Déclenchement après échéance
              </label>
              <select
                value={settings.default_grace_days}
                onChange={(e) => setSettings({ ...settings, default_grace_days: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
              >
                <option value="0">Dès le jour J (0 j de tolérance)</option>
                <option value="1">Après 1 jour de retard</option>
                <option value="2">Après 2 jours de retard</option>
                <option value="3">Après 3 jours de retard</option>
                <option value="5">Après 5 jours de retard</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Anti-spam (relance même tâche)
              </label>
              <select
                value={settings.reminder_cooldown_days}
                onChange={(e) =>
                  setSettings({ ...settings, reminder_cooldown_days: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
              >
                <option value="1">Tous les jours tant que non fait</option>
                <option value="2">Max 1 fois tous les 2 jours</option>
                <option value="3">Max 1 fois tous les 3 jours</option>
                <option value="7">Max 1 fois par semaine</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Destinataires
              </label>
              <select
                value={settings.email_mode}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    email_mode: e.target.value as 'shared_digest' | 'per_user',
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
              >
                <option value="shared_digest">Récap commun au couple</option>
                <option value="per_user">Personnalisé par personne</option>
              </select>
            </div>
          </div>

          <div className="space-y-2.5">
            <label className="flex items-center gap-2.5 text-xs font-medium text-[#1F2421] cursor-pointer">
              <input
                type="checkbox"
                checked={settings.email_daily_global !== 'false'}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    email_daily_global: e.target.checked ? 'true' : 'false',
                  })
                }
                className="w-4 h-4 accent-[#3D7A5E]"
              />
              <span>
                <strong>Récap global quotidien (1x/jour)</strong> : envoyer chaque jour le bilan
                complet (score appart, tâches du jour + demain, courses, menu, stocks, échéances,
                énergie), même si 0 tâche n’est en retard
              </span>
            </label>

            <label className="flex items-center gap-2.5 text-xs font-medium text-[#3F4842] cursor-pointer">
              <input
                type="checkbox"
                checked={settings.email_include_low_stock === 'true'}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    email_include_low_stock: e.target.checked ? 'true' : 'false',
                  })
                }
                className="w-4 h-4 accent-[#3D7A5E]"
              />
              Inclure les produits en stock bas ou épuisés (avec quantités restantes)
            </label>
          </div>
        </section>

        {/* Section 2: SMTP configuration */}
        <section className="bg-white rounded-2xl border border-[#EAE4DC] p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-2.5 border-b border-[#F1ECE5] pb-4">
            <div className="w-9 h-9 rounded-xl bg-[#FDF1EA] text-[#D97742] flex items-center justify-center">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-serif-display text-lg font-bold text-[#1F2421]">
                Serveur SMTP &amp; Domaine
              </h2>
              <p className="text-xs text-[#6B746E]">
                Compatible Gmail (mot de passe d’application), Brevo, OVH, Mailjet, Resend…
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Hôte SMTP
              </label>
              <input
                type="text"
                value={settings.smtp_host}
                onChange={(e) => setSettings({ ...settings, smtp_host: e.target.value })}
                placeholder="smtp.gmail.com / smtp-relay.brevo.com"
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">Port SMTP</label>
              <input
                type="number"
                value={settings.smtp_port}
                onChange={(e) => setSettings({ ...settings, smtp_port: e.target.value })}
                placeholder="587"
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Sécurité TLS/SSL
              </label>
              <select
                value={settings.smtp_secure}
                onChange={(e) => setSettings({ ...settings, smtp_secure: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
              >
                <option value="false">STARTTLS (port 587 — recommandé)</option>
                <option value="true">SSL/TLS direct (port 465)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Utilisateur SMTP
              </label>
              <input
                type="text"
                value={settings.smtp_user}
                onChange={(e) => setSettings({ ...settings, smtp_user: e.target.value })}
                placeholder="monadresse@gmail.com"
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Mot de passe SMTP{' '}
                {settings.smtp_pass_configured && (
                  <span className="text-[#3D7A5E] font-normal">(déjà enregistré)</span>
                )}
              </label>
              <input
                type="password"
                value={settings.smtp_pass}
                onChange={(e) => setSettings({ ...settings, smtp_pass: e.target.value })}
                placeholder={
                  settings.smtp_pass_configured ? 'Laisser vide pour conserver' : '••••••••'
                }
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Expéditeur (From)
              </label>
              <input
                type="text"
                value={settings.smtp_from}
                onChange={(e) => setSettings({ ...settings, smtp_from: e.target.value })}
                placeholder="Ben'Ménage <noreply@mondomaine.fr>"
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#F4F0EA]">
            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Nom du foyer
              </label>
              <input
                type="text"
                value={settings.household_name}
                onChange={(e) => setSettings({ ...settings, household_name: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                URL publique du site (pour les liens dans les emails)
              </label>
              <input
                type="url"
                value={settings.app_url}
                onChange={(e) => setSettings({ ...settings, app_url: e.target.value })}
                placeholder="https://menage.mondomaine.fr"
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-sm font-semibold transition cursor-pointer disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Enregistrement...' : 'Enregistrer les réglages'}
            </button>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <input
                type="email"
                value={testEmailTarget}
                onChange={(e) => setTestEmailTarget(e.target.value)}
                placeholder="Email de test"
                className="px-3 py-2 rounded-xl border border-[#DDD6CC] text-xs w-full sm:w-48"
              />
              <button
                type="button"
                disabled={testing}
                onClick={handleTestEmail}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 rounded-xl bg-[#F5F2EC] hover:bg-[#EAE4DC] text-xs font-semibold text-[#1F2421] transition cursor-pointer disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#3D7A5E]" />
                {testing ? 'Envoi...' : 'Tester le SMTP'}
              </button>
              <button
                type="button"
                disabled={dispatching}
                onClick={handleSendNow}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 rounded-xl bg-[#1F2421] hover:bg-[#343C37] text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {dispatching ? 'Envoi...' : 'Envoyer maintenant'}
              </button>
            </div>
          </div>
        </section>
      </form>

      {/* Preview of tasks matching email criteria right now */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="bg-white rounded-2xl border border-[#EAE4DC] p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-[#1F2421]">
              Aperçu du prochain rappel ({previewTasks.length + previewDeadlines.length})
            </h3>
            <span className="text-[11px] text-[#7A837D]">
              Tâches &amp; échéances maison
            </span>
          </div>
          {previewTasks.length === 0 && previewDeadlines.length === 0 ? (
            <p className="text-xs text-[#6B746E] py-6 text-center">
              Aucune tâche ni échéance maison n’atteint encore le seuil de rappel email.
            </p>
          ) : (
            <div className="divide-y divide-[#F4F0EA] max-h-64 overflow-y-auto">
              {previewDeadlines.map((d) => (
                <div key={`dl-${d.id}`} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#1F2421] truncate">🛡️ {d.title}</p>
                    <p className="text-[11px] text-[#7A837D]">
                      Échéance maison · {d.due_date}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      d.days_until_due < 0
                        ? 'bg-[#FDECEC] text-[#B93838]'
                        : 'bg-[#FEF5E7] text-[#A66A15]'
                    }`}
                  >
                    {d.days_until_due < 0
                      ? `+${Math.abs(d.days_until_due)}j retard`
                      : `J-${d.days_until_due}`}
                  </span>
                </div>
              ))}
              {previewTasks.map((t) => (
                <div key={t.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#1F2421] truncate">{t.title}</p>
                    <p className="text-[11px] text-[#7A837D]">{t.room_name}</p>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      t.days_overdue > 0
                        ? 'bg-[#FDECEC] text-[#B93838]'
                        : 'bg-[#FEF5E7] text-[#A66A15]'
                    }`}
                  >
                    {t.days_overdue > 0 ? `+${t.days_overdue}j retard` : 'Jour J'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Email logs */}
        <section className="bg-white rounded-2xl border border-[#EAE4DC] p-5">
          <h3 className="text-sm font-semibold text-[#1F2421] mb-3">
            Historique des emails envoyés
          </h3>
          {emailLogs.length === 0 ? (
            <p className="text-xs text-[#6B746E] py-6 text-center">
              Aucun email envoyé pour le moment.
            </p>
          ) : (
            <div className="divide-y divide-[#F4F0EA] max-h-64 overflow-y-auto">
              {emailLogs.map((log) => (
                <div key={log.id} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {log.status === 'sent' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#3D7A5E] shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-[#C84B4B] shrink-0" />
                      )}
                      <span className="font-semibold text-[#1F2421] truncate">{log.subject}</span>
                    </div>
                    <p className="text-[11px] text-[#7A837D] truncate mt-0.5">
                      À : {log.recipients}
                    </p>
                    {log.error && (
                      <p className="text-[11px] text-[#B93838] mt-0.5 break-all">{log.error}</p>
                    )}
                  </div>
                  <span className="text-[11px] text-[#7A837D] shrink-0">
                    {formatRelativeTime(log.sent_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      </div>
      )}

      {/* Section 3: Thermomix / Cookidoo Account */}
      {settingsTab === 'integrations' && (
      <section className="bg-white rounded-2xl border border-[#EAE4DC] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1ECE5] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#E6F4EC] text-[#1E593D] flex items-center justify-center text-lg">
              🍲
            </div>
            <div>
              <h2 className="font-serif-display text-lg font-bold text-[#1F2421]">
                Thermomix &amp; Compte Cookidoo
              </h2>
              <p className="text-xs text-[#6B746E]">
                Connecte ton compte Cookidoo pour rechercher des recettes, importer « Ma semaine »
                et synchroniser la liste de courses.
              </p>
            </div>
          </div>

          {cookidoo?.connected && cookidoo.profile ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EEF5F1] text-[#2E5F48] text-xs font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Connecté ({cookidoo.profile.username}
              {cookidoo.profile.devices.length > 0
                ? ` · ${cookidoo.profile.devices.join(', ')}`
                : ''}
              )
            </span>
          ) : (
            <span className="px-3 py-1 rounded-full bg-[#F5F2EC] text-[#6B746E] text-xs font-medium">
              Non connecté
            </span>
          )}
        </div>

        <form onSubmit={handleSaveAndConnectCookidoo} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Email Cookidoo
              </label>
              <input
                type="email"
                value={ckEmail}
                onChange={(e) => setCkEmail(e.target.value)}
                placeholder="moncompte@exemple.fr"
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Mot de passe Cookidoo{' '}
                {cookidoo?.hasPassword && (
                  <span className="text-[#3D7A5E] font-normal">(enregistré)</span>
                )}
              </label>
              <input
                type="password"
                value={ckPassword}
                onChange={(e) => setCkPassword(e.target.value)}
                placeholder={
                  cookidoo?.hasPassword ? 'Laisser vide pour conserver' : '••••••••'
                }
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
                required={!cookidoo?.hasPassword}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Région Cookidoo
              </label>
              <select
                value={ckRegion}
                onChange={(e) => setCkRegion(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
              >
                <option value="fr|fr-FR">France (cookidoo.fr)</option>
                <option value="be|fr-BE">Belgique — FR (cookidoo.be)</option>
                <option value="ch|fr-CH">Suisse — FR (cookidoo.ch)</option>
                <option value="ca|fr-CA">Canada — FR (cookidoo.ca)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11px] text-[#7A837D] max-w-xl">
              Tes identifiants et jetons OAuth2 restent stockés uniquement en local dans ta base
              SQLite. L’import par URL et l’export JSON-LD « Mes créations » fonctionnent aussi sans
              connecter de compte.
            </p>

            <div className="flex items-center gap-2">
              {cookidoo?.configured && (
                <button
                  type="button"
                  disabled={ckBusy}
                  onClick={handleDisconnectCookidoo}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[#B93838] hover:bg-[#FDECEC] cursor-pointer"
                >
                  Déconnecter
                </button>
              )}
              <button
                type="submit"
                disabled={ckBusy}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
              >
                <ShieldCheck className="w-4 h-4" />
                {ckBusy ? 'Connexion...' : 'Enregistrer & Connecter'}
              </button>
            </div>
          </div>
        </form>
      </section>
      )}

      {/* Section 4: Household Members */}
      {settingsTab === 'household' && (
      <section className="bg-white rounded-2xl border border-[#EAE4DC] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1ECE5] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#EEF5F1] text-[#3D7A5E] flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-serif-display text-lg font-bold text-[#1F2421]">
                Membres du foyer
              </h2>
              <p className="text-xs text-[#6B746E]">
                Chaque membre dispose de son propre identifiant et peut recevoir les rappels.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowAddUser((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EEF5F1] text-[#2E5F48] hover:bg-[#3D7A5E] hover:text-white text-xs font-semibold transition cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            Ajouter un membre
          </button>
        </div>

        {showAddUser && (
          <form
            onSubmit={handleAddUser}
            className="p-4 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC] space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Prénom"
                className="px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm"
                required
              />
              <input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="Email"
                className="px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm"
                required
              />
              <input
                type="password"
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mot de passe (6+ car.)"
                className="px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm"
                required
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#5D6660]">Couleur :</span>
                {AVATAR_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setNewColor(c)}
                    className={`w-6 h-6 rounded-full cursor-pointer transition ${
                      newColor === c ? 'ring-2 ring-offset-2 ring-[#1F2421]' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddUser(false)}
                  className="px-3 py-1.5 rounded-lg text-xs text-[#6B746E] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-[#3D7A5E] text-white cursor-pointer"
                >
                  Créer le compte
                </button>
              </div>
            </div>
          </form>
        )}

        <div className="divide-y divide-[#F4F0EA]">
          {users.map((u) => (
            <div key={u.id} className="py-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className="w-9 h-9 rounded-full text-white text-xs font-bold flex items-center justify-center"
                    style={{ backgroundColor: u.avatar_color }}
                  >
                    {getInitials(u.name)}
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-[#1F2421]">
                      {u.name}{' '}
                      {u.id === currentUser.id && (
                        <span className="text-[11px] font-normal text-[#3D7A5E]">(toi)</span>
                      )}
                    </div>
                    <div className="text-xs text-[#6B746E]">{u.email}</div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <label className="inline-flex items-center gap-2 text-xs text-[#4C554F] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(u.receive_emails)}
                      onChange={() => handleToggleUserEmail(u)}
                      className="w-4 h-4 accent-[#3D7A5E]"
                    />
                    Recevoir les rappels
                  </label>

                  <button
                    type="button"
                    onClick={() =>
                      editingUserId === u.id ? setEditingUserId(null) : startEditUser(u)
                    }
                    className="p-1.5 rounded-lg text-[#6B746E] hover:text-[#3D7A5E] hover:bg-[#EEF5F1] cursor-pointer"
                    title="Modifier le profil / mot de passe"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>

                  {u.id !== currentUser.id && users.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteUser(u)}
                      className="p-1.5 rounded-lg text-[#9DA6A0] hover:text-[#B93838] hover:bg-[#FDECEC] cursor-pointer"
                      title="Supprimer ce membre"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {editingUserId === u.id && (
                <form
                  onSubmit={(e) => void handleSaveUserEdit(e, u)}
                  className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC] space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type="text"
                      value={editUserName}
                      onChange={(e) => setEditUserName(e.target.value)}
                      placeholder="Prénom"
                      className="px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm"
                      required
                    />
                    <input
                      type="email"
                      value={editUserEmail}
                      onChange={(e) => setEditUserEmail(e.target.value)}
                      placeholder="Email"
                      className="px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm"
                      required
                    />
                    <input
                      type="password"
                      value={editUserPassword}
                      onChange={(e) => setEditUserPassword(e.target.value)}
                      placeholder="Nouveau mot de passe (optionnel)"
                      className="px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-[#6B746E] mr-1">Couleur :</span>
                      {AVATAR_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setEditUserColor(c)}
                          className={`w-8 h-8 rounded-full cursor-pointer transition ${
                            editUserColor === c ? 'ring-2 ring-offset-2 ring-[#1F2421]' : ''
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingUserId(null)}
                        className="px-3 py-1.5 rounded-lg text-xs text-[#6B746E] cursor-pointer"
                      >
                        Annuler
                      </button>
                      <button
                        type="submit"
                        disabled={savingUserEdit}
                        className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-[#3D7A5E] text-white cursor-pointer disabled:opacity-50"
                      >
                        {savingUserEdit ? 'Enregistrement…' : 'Enregistrer'}
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </div>
          ))}
        </div>
      </section>
      )}

      {/* Safe SQLite hot-backup section */}
      {settingsTab === 'integrations' && (
      <section className="bg-white rounded-2xl border border-[#EAE4DC] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#EEF5F1] text-[#3D7A5E] flex items-center justify-center shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-serif-display text-lg font-bold text-[#1F2421]">
              Sauvegarde des données
            </h2>
            <p className="text-xs text-[#6B746E] mt-0.5">
              Télécharge une copie cohérente à chaud (SQLite WAL-safe) de toutes tes tâches,
              recettes, courses, carnet et données énergie.
            </p>
          </div>
        </div>
        <a
          href="/api/settings/backup"
          download
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1F2421] hover:bg-[#313834] text-white text-xs font-semibold transition"
        >
          <Download className="w-4 h-4" />
          Télécharger la base (.db)
        </a>
      </section>
      )}
    </div>
  );
}
