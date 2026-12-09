import { useState } from 'react';
import {
  Bell,
  BellOff,
  Check,
  Clock,
  FastForward,
  Pencil,
  Repeat,
} from 'lucide-react';
import type { Task, User } from '../types';
import {
  CATEGORY_LABELS,
  formatDueLabel,
  formatInterval,
  formatRelativeTime,
  getInitials,
} from '../utils/format';
import { RoomIcon } from './RoomIcon';

interface TaskRowProps {
  task: Task;
  users: User[];
  showRoom?: boolean;
  onComplete: (task: Task, doneByUserId?: number) => Promise<void>;
  onSnooze: (task: Task, days: number) => Promise<void>;
  onEdit: (task: Task) => void;
}

export function TaskRow({
  task,
  users,
  showRoom = true,
  onComplete,
  onSnooze,
  onEdit,
}: TaskRowProps) {
  const [busy, setBusy] = useState(false);
  const [showPicker, setShowPicker] = useState(false);

  const cat = CATEGORY_LABELS[task.category] || CATEGORY_LABELS.menage;

  const statusBadgeClass =
    task.status === 'overdue'
      ? 'bg-[#FDECEC] text-[#B93838] border-[#F8D0D0]'
      : task.status === 'due_soon'
        ? 'bg-[#FEF5E7] text-[#A66A15] border-[#F6DFB7]'
        : 'bg-[#EEF5F1] text-[#2E5F48] border-[#D3E6DC]';

  async function handleQuickComplete(userId?: number) {
    setBusy(true);
    setShowPicker(false);
    try {
      await onComplete(task, userId);
    } finally {
      setBusy(false);
    }
  }

  async function handleSnooze() {
    setBusy(true);
    try {
      await onSnooze(task, 2);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={`group relative bg-white rounded-xl border transition-all p-3.5 sm:p-4 ${
        task.status === 'overdue'
          ? 'border-[#F2CECE] hover:border-[#E2A9A9]'
          : 'border-[#EAE4DC] hover:border-[#D4CCC1]'
      }`}
    >
      <div className="flex items-start gap-3">
        {/* 1-click Complete button */}
        <button
          type="button"
          disabled={busy}
          onClick={() => handleQuickComplete()}
          title="Marquer comme fait aujourd’hui"
          className={`mt-0.5 shrink-0 w-7 h-7 rounded-full border-2 flex items-center justify-center transition-all cursor-pointer ${
            busy
              ? 'bg-[#3D7A5E] border-[#3D7A5E] text-white scale-95'
              : task.status === 'overdue'
                ? 'border-[#C84B4B]/60 text-transparent hover:bg-[#3D7A5E] hover:border-[#3D7A5E] hover:text-white'
                : 'border-[#C8C0B4] text-transparent hover:bg-[#3D7A5E] hover:border-[#3D7A5E] hover:text-white'
          }`}
        >
          <Check className="w-4 h-4 stroke-[2.5]" />
        </button>

        {/* Task content */}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="font-semibold text-[15px] text-[#1F2421] leading-snug">
                  {task.title}
                </h4>
                {task.priority === 'high' && (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide rounded bg-[#FDF1EA] text-[#B85724]">
                    Prioritaire
                  </span>
                )}
              </div>
              {task.description && (
                <p className="text-xs text-[#646D67] mt-1 leading-relaxed">{task.description}</p>
              )}
            </div>

            {/* Due badge */}
            <span
              className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold border ${statusBadgeClass}`}
            >
              {formatDueLabel(task.days_until_due)}
            </span>
          </div>

          {/* Meta row */}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-[#6B746E]">
            {showRoom && (
              <span className="inline-flex items-center gap-1 font-medium text-[#3F4842]">
                <RoomIcon icon={task.room_icon} className="w-3.5 h-3.5 text-[#3D7A5E]" />
                {task.room_name}
              </span>
            )}
            <span className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${cat.color}`}>
              {cat.label}
            </span>
            <span className="inline-flex items-center gap-1">
              <Repeat className="w-3.5 h-3.5 opacity-70" />
              {formatInterval(task.interval_days)}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 opacity-70" />
              {task.estimated_minutes} min
            </span>
            {task.assigned_name ? (
              <span className="inline-flex items-center gap-1 font-medium text-[#1F2421]">
                <span
                  className="w-4 h-4 rounded-full text-[9px] font-bold text-white inline-flex items-center justify-center"
                  style={{ backgroundColor: task.assigned_color || '#3D7A5E' }}
                >
                  {getInitials(task.assigned_name)}
                </span>
                {task.assigned_name}
              </span>
            ) : (
              <span className="text-[#88908A]">À deux</span>
            )}
            {task.email_reminder_enabled ? (
              <span title="Rappel email actif" className="inline-flex items-center text-[#3D7A5E]">
                <Bell className="w-3.5 h-3.5" />
              </span>
            ) : (
              <span title="Rappel email désactivé" className="inline-flex items-center text-[#A8B0AA]">
                <BellOff className="w-3.5 h-3.5" />
              </span>
            )}
            {task.last_done_at && (
              <span className="text-[11px] text-[#8A938D]">
                Fait {formatRelativeTime(task.last_done_at).toLowerCase()}
                {task.last_done_by_name ? ` par ${task.last_done_by_name}` : ''}
              </span>
            )}
          </div>

          {/* Action strip */}
          <div className="mt-3 pt-2.5 border-t border-[#F4F0EA] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleQuickComplete()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#3D7A5E] text-white hover:bg-[#2E5F48] transition cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                Fait !
              </button>

              {users.length > 1 && (
                <div className="relative">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowPicker((v) => !v)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#F6F3EE] text-[#4C554F] hover:bg-[#ECE6DD] transition cursor-pointer"
                  >
                    Fait par…
                  </button>
                  {showPicker && (
                    <div className="absolute left-0 top-full mt-1 z-20 bg-white border border-[#E5DFD6] rounded-xl shadow-lg p-1.5 min-w-[150px]">
                      {users.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => handleQuickComplete(u.id)}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#1F2421] hover:bg-[#F5F2EC] text-left cursor-pointer"
                        >
                          <span
                            className="w-5 h-5 rounded-full text-[10px] font-bold text-white flex items-center justify-center"
                            style={{ backgroundColor: u.avatar_color }}
                          >
                            {getInitials(u.name)}
                          </span>
                          {u.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={handleSnooze}
                title="Reporter de 2 jours"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#F6F3EE] text-[#4C554F] hover:bg-[#ECE6DD] transition cursor-pointer disabled:opacity-50"
              >
                <FastForward className="w-3.5 h-3.5" />
                +2j
              </button>
            </div>

            <button
              type="button"
              onClick={() => onEdit(task)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#646D67] hover:text-[#1F2421] hover:bg-[#F6F3EE] transition cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              Modifier
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
