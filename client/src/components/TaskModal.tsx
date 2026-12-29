import { useState, type FormEvent } from 'react';
import { Trash2, X } from 'lucide-react';
import type { Room, Task, TaskCategory, TaskPriority, User } from '../types';
import { getLocalTodayDateStr, useModalBehavior } from '../utils/ui';

interface TaskModalProps {
  task: Task | null; // null = create mode
  defaultRoomId?: string;
  rooms: Room[];
  users: User[];
  onClose: () => void;
  onSave: (payload: Partial<Task>, existingId?: number) => Promise<void>;
  onDelete?: (id: number) => Promise<void>;
}

const INTERVAL_PRESETS = [
  { label: '2 j', days: 2 },
  { label: '3 j', days: 3 },
  { label: '1 sem.', days: 7 },
  { label: '2 sem.', days: 14 },
  { label: '1 mois', days: 30 },
  { label: '2 mois', days: 60 },
  { label: '3 mois', days: 90 },
  { label: 'Ponctuelle', days: 0 },
];

export function TaskModal({
  task,
  defaultRoomId,
  rooms,
  users,
  onClose,
  onSave,
  onDelete,
}: TaskModalProps) {
  const [title, setTitle] = useState(task?.title || '');
  const [description, setDescription] = useState(task?.description || '');
  const [roomId, setRoomId] = useState(task?.room_id || defaultRoomId || rooms[0]?.id || 'cuisine');
  const [category, setCategory] = useState<TaskCategory>(task?.category || 'menage');
  const [intervalDays, setIntervalDays] = useState<number>(task ? task.interval_days : 7);
  const [nextDueAt, setNextDueAt] = useState(
    task?.next_due_at || getLocalTodayDateStr()
  );
  const [assignedTo, setAssignedTo] = useState<string>(
    task?.assigned_to ? String(task.assigned_to) : ''
  );
  const [estimatedMinutes, setEstimatedMinutes] = useState<number>(task?.estimated_minutes || 10);
  const [priority, setPriority] = useState<TaskPriority>(task?.priority || 'normal');
  const [emailEnabled, setEmailEnabled] = useState<boolean>(
    task ? task.email_reminder_enabled : true
  );
  const [graceDays, setGraceDays] = useState<string>(
    task?.reminder_grace_days !== null && task?.reminder_grace_days !== undefined
      ? String(task.reminder_grace_days)
      : ''
  );
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  useModalBehavior(onClose);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('Donne un titre à la tâche.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(
        {
          title: title.trim(),
          description: description.trim(),
          room_id: roomId,
          category,
          interval_days: Math.max(0, Number(intervalDays) || 0),
          next_due_at: nextDueAt,
          assigned_to: assignedTo ? Number(assignedTo) : null,
          estimated_minutes: Math.max(1, Number(estimatedMinutes) || 10),
          priority,
          email_reminder_enabled: emailEnabled,
          reminder_grace_days: graceDays === '' ? null : Math.max(0, Number(graceDays) || 0),
        },
        task?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!task || !onDelete) return;
    setSaving(true);
    try {
      await onDelete(task.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer');
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px] p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-t-3xl sm:rounded-2xl border border-[#EAE4DC] shadow-2xl w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
      >
        <div className="px-5 py-4 border-b border-[#F1ECE5] flex items-center justify-between shrink-0">
          <h3 className="font-serif-display text-lg font-bold text-[#1F2421]">
            {task ? 'Modifier la tâche' : 'Nouvelle tâche'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-2 -mr-1 rounded-xl text-[#6B746E] hover:bg-[#F5F2EC] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form id="task-modal-form" onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto flex-1">
          {error && (
            <div className="p-3 rounded-xl bg-[#FDECEC] text-[#B93838] text-xs font-medium">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#4C554F] mb-1">
              Intitulé de la tâche *
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex. Détartrer la paroi de douche"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E] focus:ring-2 focus:ring-[#3D7A5E]/15"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">Pièce</label>
              <select
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#DDD6CC] text-sm bg-white focus:outline-none focus:border-[#3D7A5E]"
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">Catégorie</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as TaskCategory)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#DDD6CC] text-sm bg-white focus:outline-none focus:border-[#3D7A5E]"
              >
                <option value="menage">Ménage</option>
                <option value="entretien">Entretien & Appareils</option>
                <option value="plantes">Plantes</option>
                <option value="linge">Linge & Literie</option>
                <option value="poubelles">Poubelles & Tri</option>
              </select>
            </div>
          </div>

          {/* Recurrence frequency */}
          <div>
            <label className="block text-xs font-semibold text-[#4C554F] mb-1.5">
              Fréquence (délai avant prochain rappel)
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {INTERVAL_PRESETS.map((p) => (
                <button
                  key={p.days}
                  type="button"
                  onClick={() => setIntervalDays(p.days)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    intervalDays === p.days
                      ? 'bg-[#3D7A5E] text-white'
                      : 'bg-[#F5F2EC] text-[#4C554F] hover:bg-[#EAE4DC]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#6B746E]">Personnalisé (jours, 0 = ponctuelle) :</span>
              <input
                type="number"
                min={0}
                max={730}
                value={intervalDays}
                onChange={(e) => setIntervalDays(Number(e.target.value))}
                className="w-24 px-3 py-1.5 rounded-lg border border-[#DDD6CC] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Prochaine échéance
              </label>
              <input
                type="date"
                value={nextDueAt}
                onChange={(e) => setNextDueAt(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Durée estimée (min)
              </label>
              <input
                type="number"
                min={1}
                max={360}
                value={estimatedMinutes}
                onChange={(e) => setEstimatedMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">Priorité</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
              >
                <option value="low">Basse</option>
                <option value="normal">Normale</option>
                <option value="high">Haute</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Attribuée à
              </label>
              <select
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm bg-white"
              >
                <option value="">Partagée (à deux)</option>
                {users.map((u) => (
                  <option key={u.id} value={String(u.id)}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#4C554F] mb-1">
                Tolérance rappel email (j)
              </label>
              <input
                type="number"
                min={0}
                max={90}
                value={graceDays}
                onChange={(e) => setGraceDays(e.target.value)}
                placeholder="Défaut global"
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#4C554F] mb-1">
              Notes / astuces d’entretien
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex. Vinaigre blanc 14°, produit spécifique, conseil..."
              className="w-full px-3.5 py-2 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E]"
            />
          </div>

          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC] cursor-pointer">
            <input
              type="checkbox"
              checked={emailEnabled}
              onChange={(e) => setEmailEnabled(e.target.checked)}
              className="w-4 h-4 accent-[#3D7A5E] rounded"
            />
            <span className="text-xs font-medium text-[#2E3530]">
              Envoyer un rappel automatique par email si la deadline est dépassée
            </span>
          </label>
        </form>

        <div className="px-5 py-3.5 border-t border-[#F1ECE5] bg-[#FAF8F5]/80 shrink-0">
          {confirmDelete ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#B93838]">Supprimer cette tâche ?</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-3 py-2 rounded-xl text-xs font-medium text-[#5D6660] bg-white border border-[#DDD6CC] cursor-pointer"
                >
                  Non
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDelete}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#C84B4B] text-white hover:bg-[#A63838] cursor-pointer"
                >
                  Oui, supprimer
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              {task && onDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#B93838] hover:bg-[#FDECEC] transition cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  Supprimer
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-sm font-medium text-[#5D6660] hover:bg-[#EAE4DC] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  form="task-modal-form"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl text-sm font-semibold bg-[#3D7A5E] text-white hover:bg-[#2E5F48] transition cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Enregistrement…' : task ? 'Enregistrer' : 'Créer'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
