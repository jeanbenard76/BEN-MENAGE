import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  History,
  ListChecks,
  Search,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
import type { HistoryResponse, Room, TaskLog, User } from '../types';
import { RoomIcon } from '../components/RoomIcon';
import { formatDueLabel, formatRelativeTime, getInitials } from '../utils/format';

interface HistoryPageProps {
  users: User[];
  rooms: Room[];
  onDataChanged: () => Promise<void>;
  onToast: (msg: string) => void;
}

type PeriodKey = '7' | '30' | '90' | 'all';
type SubView = 'journal' | 'by_task';

function formatDayHeading(iso: string): string {
  const dt = new Date(iso);
  const now = new Date();
  const dtKey = dt.toDateString();
  if (dtKey === now.toDateString()) return 'Aujourd’hui';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (dtKey === yesterday.toDateString()) return 'Hier';
  return new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(dt);
}

function formatTimeHm(iso: string): string {
  return new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function HistoryPage({ users, rooms, onDataChanged, onToast }: HistoryPageProps) {
  const [period, setPeriod] = useState<PeriodKey>('30');
  const [subView, setSubView] = useState<SubView>('journal');
  const [userFilter, setUserFilter] = useState<string>('all');
  const [roomFilter, setRoomFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const [data, setData] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getHistory({
        days: period,
        user_id: userFilter,
        room_id: roomFilter,
      });
      setData(res);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur chargement historique');
    } finally {
      setLoading(false);
    }
  }, [period, userFilter, roomFilter, onToast]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const filteredLogs = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    if (!q) return data.logs;
    return data.logs.filter((l) =>
      `${l.task_title || ''} ${l.room_name || ''} ${l.user_name} ${l.note || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [data, search]);

  const groupedLogs = useMemo(() => {
    const groups: Array<{ label: string; items: TaskLog[] }> = [];
    const map = new Map<string, TaskLog[]>();
    for (const log of filteredLogs) {
      const label = formatDayHeading(log.completed_at);
      const arr = map.get(label) || [];
      arr.push(log);
      map.set(label, arr);
    }
    for (const [label, items] of map.entries()) {
      groups.push({ label, items });
    }
    return groups;
  }, [filteredLogs]);

  const filteredByTask = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.taskTurns.filter((t) => {
      if (roomFilter !== 'all' && t.room_id !== roomFilter) return false;
      if (userFilter !== 'all' && String(t.last_done_by) !== userFilter) return false;
      if (q) {
        const hay = `${t.title} ${t.room_name} ${t.last_done_by_name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, roomFilter, userFilter, search]);

  async function handleSwapLogAuthor(log: TaskLog, newUserId: number) {
    try {
      await api.updateTaskLog(log.id, { user_id: newUserId });
      await Promise.all([loadHistory(), onDataChanged()]);
      onToast('Auteur mis à jour dans l’historique.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleDeleteLog(log: TaskLog) {
    if (!window.confirm(`Supprimer cette entrée (« ${log.task_title} ») de l’historique ?`)) return;
    try {
      await api.deleteTaskLog(log.id);
      await Promise.all([loadHistory(), onDataChanged()]);
      onToast('Entrée supprimée.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erreur');
    }
  }

  return (
    <div className="space-y-5">
      {/* Header + Period selector */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-[#1F2421]">
            Historique
          </h1>
          <p className="text-sm text-[#5D6660] mt-0.5">
            Suivi chronologique des tâches réalisées et dernier passage par tâche.
          </p>
        </div>

        {subView === 'journal' && (
          <div className="inline-flex rounded-xl bg-white border border-[#EAE4DC] p-1">
            {(
              [
                { id: '7', label: '7 jours' },
                { id: '30', label: '30 jours' },
                { id: '90', label: '3 mois' },
                { id: 'all', label: 'Tout' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  period === p.id
                    ? 'bg-[#1F2421] text-white'
                    : 'text-[#5D6660] hover:text-[#1F2421]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Sub-view switcher + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-white border border-[#EAE4DC] p-1">
          <button
            type="button"
            onClick={() => setSubView('journal')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
              subView === 'journal'
                ? 'bg-[#3D7A5E] text-white'
                : 'text-[#4C554F] hover:text-[#1F2421]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Journal ({filteredLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('by_task')}
            className={`inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
              subView === 'by_task'
                ? 'bg-[#3D7A5E] text-white'
                : 'text-[#4C554F] hover:text-[#1F2421]'
            }`}
          >
            <ListChecks className="w-3.5 h-3.5" />
            <span className="sm:hidden">Par tâche ({filteredByTask.length})</span>
            <span className="hidden sm:inline">Dernier passage par tâche ({filteredByTask.length})</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:flex-initial min-w-[140px]">
            <Search className="w-3.5 h-3.5 text-[#8A938D] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher..."
              className="w-full pl-8 pr-3 py-2 rounded-xl bg-white border border-[#EAE4DC] text-xs sm:w-48 focus:outline-none focus:border-[#3D7A5E]"
            />
          </div>

          <select
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            className="flex-1 sm:flex-initial px-3 py-2 rounded-xl bg-white border border-[#EAE4DC] text-xs"
          >
            <option value="all">Tous les membres</option>
            {users.map((u) => (
              <option key={u.id} value={String(u.id)}>
                {u.name}
              </option>
            ))}
          </select>

          <select
            value={roomFilter}
            onChange={(e) => setRoomFilter(e.target.value)}
            className="flex-1 sm:flex-initial px-3 py-2 rounded-xl bg-white border border-[#EAE4DC] text-xs"
          >
            <option value="all">Toutes les pièces</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main content */}
      {loading && !data ? (
        <div className="py-16 text-center text-sm text-[#6B746E]">Chargement de l’historique...</div>
      ) : subView === 'journal' ? (
        groupedLogs.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#EAE4DC] py-14 px-6 text-center">
            <History className="w-10 h-10 text-[#9DA6A0] mx-auto mb-2.5" />
            <p className="font-semibold text-[#1F2421]">Aucune tâche enregistrée sur cette période</p>
            <p className="text-xs text-[#6B746E] mt-1">
              Chaque tâche validée (« Fait ! ») apparaît ici avec la date, l’heure et qui l’a
              réalisée.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {groupedLogs.map((group) => (
              <div
                key={group.label}
                className="bg-white rounded-2xl border border-[#EAE4DC] overflow-hidden"
              >
                <div className="px-4 sm:px-5 py-2.5 bg-[#FAF8F5] border-b border-[#F1ECE5] flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#3D7A5E] capitalize">
                    {group.label}
                  </span>
                  <span className="text-[11px] font-medium text-[#7A837D]">
                    {group.items.length} tâche{group.items.length > 1 ? 's' : ''}
                  </span>
                </div>

                <div className="divide-y divide-[#F4F0EA]">
                  {group.items.map((log) => (
                    <div
                      key={log.id}
                      className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[#FCFAF7]"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span
                          className="w-8 h-8 rounded-full text-xs font-bold text-white flex items-center justify-center shrink-0"
                          style={{ backgroundColor: log.avatar_color || '#3D7A5E' }}
                        >
                          {getInitials(log.user_name)}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm text-[#1F2421] leading-snug">
                            <strong className="font-semibold">{log.user_name}</strong> a fait{' '}
                            <span className="font-semibold text-[#2E5F48]">{log.task_title}</span>
                          </p>
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#7A837D] mt-0.5">
                            <span>{log.room_name}</span>
                            {log.estimated_minutes && (
                              <span className="inline-flex items-center gap-0.5">
                                <Clock className="w-3 h-3" />~{log.estimated_minutes} min
                              </span>
                            )}
                            <span>à {formatTimeHm(log.completed_at)}</span>
                            {log.note && <span className="italic text-[#5D6660]">« {log.note} »</span>}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {users.length > 1 && (
                          <select
                            aria-label="Corriger qui a fait cette tâche"
                            value={log.user_id ?? ''}
                            onChange={(e) => {
                              const nextUid = Number(e.target.value);
                              if (nextUid && nextUid !== log.user_id) {
                                handleSwapLogAuthor(log, nextUid);
                              }
                            }}
                            className="select-compact px-2 py-1.5 rounded-lg border border-[#E5DFD6] bg-white text-[11px] text-[#4C554F] cursor-pointer"
                            title="Corriger qui a réalisé cette tâche"
                          >
                            {users.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteLog(log)}
                          title="Annuler / supprimer cette entrée"
                          className="w-9 h-9 rounded-xl flex items-center justify-center text-[#9DA6A0] hover:text-[#B93838] hover:bg-[#FDECEC] transition cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        /* Purely factual last-done view: mobile cards + desktop table */
        <>
          <div className="md:hidden space-y-2.5">
            {filteredByTask.map((t) => {
              const lastUser = users.find((u) => u.id === t.last_done_by);
              return (
                <div
                  key={t.task_id}
                  className="bg-white rounded-2xl border border-[#EAE4DC] p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[#1F2421] leading-snug">
                        {t.title}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-[#7A837D] mt-0.5">
                        <RoomIcon icon={t.room_icon} className="w-3 h-3 text-[#3D7A5E]" />
                        <span>{t.room_name}</span>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        t.days_until_due < 0
                          ? 'bg-[#FDECEC] text-[#B93838]'
                          : t.days_until_due <= 2
                            ? 'bg-[#FEF5E7] text-[#A66A15]'
                            : 'bg-[#EEF5F1] text-[#2E5F48]'
                      }`}
                    >
                      {formatDueLabel(t.days_until_due)}
                    </span>
                  </div>

                  <div className="pt-2 border-t border-[#F4F0EA] flex items-center justify-between text-xs text-[#5D6660]">
                    {t.last_done_by_name ? (
                      <>
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#1F2421]">
                          <span
                            className="w-5 h-5 rounded-full text-[9px] font-bold text-white inline-flex items-center justify-center"
                            style={{ backgroundColor: lastUser?.avatar_color || '#3D7A5E' }}
                          >
                            {getInitials(t.last_done_by_name)}
                          </span>
                          {t.last_done_by_name}
                        </span>
                        <span className="text-[11px] text-[#7A837D]">
                          {formatRelativeTime(t.last_done_at)}
                        </span>
                      </>
                    ) : (
                      <span className="text-[11px] text-[#8A938D]">Pas encore enregistrée</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="hidden md:block bg-white rounded-2xl border border-[#EAE4DC] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#FAF8F5] border-b border-[#F1ECE5] text-[11px] font-bold uppercase tracking-wider text-[#6B746E]">
                    <th className="py-3 px-4">Tâche &amp; Pièce</th>
                    <th className="py-3 px-4">Fait en dernier par</th>
                    <th className="py-3 px-4">Quand</th>
                    <th className="py-3 px-4 text-right">Prochaine échéance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4F0EA] text-xs">
                  {filteredByTask.map((t) => {
                    const lastUser = users.find((u) => u.id === t.last_done_by);
                    return (
                      <tr key={t.task_id} className="hover:bg-[#FCFAF7]">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#1F2421] text-sm">{t.title}</div>
                          <div className="flex items-center gap-1.5 text-[11px] text-[#7A837D] mt-0.5">
                            <RoomIcon icon={t.room_icon} className="w-3 h-3 text-[#3D7A5E]" />
                            <span>{t.room_name}</span>
                          </div>
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap">
                          {t.last_done_by_name ? (
                            <span className="inline-flex items-center gap-2 font-semibold text-[#1F2421]">
                              <span
                                className="w-5 h-5 rounded-full text-[9px] font-bold text-white inline-flex items-center justify-center"
                                style={{ backgroundColor: lastUser?.avatar_color || '#3D7A5E' }}
                              >
                                {getInitials(t.last_done_by_name)}
                              </span>
                              {t.last_done_by_name}
                            </span>
                          ) : (
                            <span className="text-[#8A938D]">—</span>
                          )}
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap text-[#5D6660]">
                          {t.last_done_by_name ? (
                            formatRelativeTime(t.last_done_at)
                          ) : (
                            <span className="text-[#8A938D]">Pas encore enregistrée</span>
                          )}
                        </td>

                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold ${
                              t.days_until_due < 0
                                ? 'bg-[#FDECEC] text-[#B93838]'
                                : t.days_until_due <= 2
                                  ? 'bg-[#FEF5E7] text-[#A66A15]'
                                  : 'bg-[#EEF5F1] text-[#2E5F48]'
                            }`}
                          >
                            {t.days_until_due > 2 && <CheckCircle2 className="w-3 h-3" />}
                            {formatDueLabel(t.days_until_due)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
