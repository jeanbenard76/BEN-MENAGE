import { useMemo, useState } from 'react';
import { CheckCircle2, Clock, Filter, Plus, Search, SlidersHorizontal } from 'lucide-react';
import type { Room, Task, TaskCategory, User } from '../types';
import { TaskRow } from '../components/TaskRow';

interface TasksPageProps {
  rooms: Room[];
  tasks: Task[];
  users: User[];
  onCompleteTask: (task: Task, doneByUserId?: number) => Promise<void>;
  onSnoozeTask: (task: Task, days: number) => Promise<void>;
  onEditTask: (task: Task) => void;
  onCreateTask: (roomId?: string) => void;
}

type StatusFilter = 'all' | 'overdue' | 'due_soon' | 'express' | 'ok';

export function TasksPage({
  rooms,
  tasks,
  users,
  onCompleteTask,
  onSnoozeTask,
  onEditTask,
  onCreateTask,
}: TasksPageProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [roomFilter, setRoomFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const activeExtraFilters =
    (roomFilter !== 'all' ? 1 : 0) +
    (categoryFilter !== 'all' ? 1 : 0) +
    (assigneeFilter !== 'all' ? 1 : 0);

  const counts = useMemo(() => {
    return {
      all: tasks.length,
      overdue: tasks.filter((t) => t.status === 'overdue').length,
      due_soon: tasks.filter((t) => t.status === 'overdue' || t.status === 'due_soon').length,
      express: tasks.filter((t) => t.estimated_minutes <= 10 && t.days_until_due <= 3).length,
      ok: tasks.filter((t) => t.status === 'ok').length,
    };
  }, [tasks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks
      .filter((t) => {
        if (q) {
          const hay = `${t.title} ${t.description} ${t.room_name}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (statusFilter === 'overdue' && t.status !== 'overdue') return false;
        if (statusFilter === 'due_soon' && t.status === 'ok') return false;
        if (statusFilter === 'express' && !(t.estimated_minutes <= 10 && t.days_until_due <= 3))
          return false;
        if (statusFilter === 'ok' && t.status !== 'ok') return false;

        if (roomFilter !== 'all' && t.room_id !== roomFilter) return false;
        if (categoryFilter !== 'all' && t.category !== (categoryFilter as TaskCategory))
          return false;
        if (assigneeFilter === 'shared' && t.assigned_to !== null) return false;
        if (
          assigneeFilter !== 'all' &&
          assigneeFilter !== 'shared' &&
          String(t.assigned_to) !== assigneeFilter
        )
          return false;

        return true;
      })
      .sort((a, b) => a.days_until_due - b.days_until_due);
  }, [tasks, search, statusFilter, roomFilter, categoryFilter, assigneeFilter]);

  const statusTabs: Array<{ id: StatusFilter; label: string; count: number; tone?: string }> = [
    { id: 'all', label: 'Toutes', count: counts.all },
    { id: 'overdue', label: 'En retard', count: counts.overdue, tone: 'red' },
    { id: 'due_soon', label: 'À faire bientôt', count: counts.due_soon, tone: 'amber' },
    { id: 'express', label: 'Express ≤ 10 min', count: counts.express, tone: 'sage' },
    { id: 'ok', label: 'À jour', count: counts.ok },
  ];

  const totalFilteredMinutes = filtered.reduce((acc, t) => acc + t.estimated_minutes, 0);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header — compact single row on mobile */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="hidden lg:block font-serif-display text-3xl font-bold text-[#1F2421]">
            Tâches ménagères
          </h1>
          <p className="text-xs sm:text-sm text-[#5D6660] lg:mt-0.5">
            <strong>{filtered.length}</strong> tâche{filtered.length > 1 ? 's' : ''} · ~
            {totalFilteredMinutes} min
          </p>
        </div>

        <button
          type="button"
          onClick={() => onCreateTask(roomFilter !== 'all' ? roomFilter : undefined)}
          className="shrink-0 inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs sm:text-sm font-semibold shadow-sm transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span className="sm:hidden">Nouvelle</span>
          <span className="hidden sm:inline">Nouvelle tâche</span>
        </button>
      </div>

      {/* Status filter pills */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        {statusTabs.map((tab) => {
          const active = statusFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                active
                  ? 'bg-[#1F2421] text-white border-[#1F2421]'
                  : 'bg-white text-[#4C554F] border-[#EAE4DC] hover:border-[#3D7A5E]'
              }`}
            >
              {tab.id === 'express' && <Clock className="w-3.5 h-3.5" />}
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                  active
                    ? 'bg-white/20 text-white'
                    : tab.tone === 'red' && tab.count > 0
                      ? 'bg-[#FDECEC] text-[#B93838]'
                      : tab.tone === 'amber' && tab.count > 0
                        ? 'bg-[#FEF5E7] text-[#A66A15]'
                        : 'bg-[#F5F2EC] text-[#5D6660]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search + collapsible dropdown filters on mobile */}
      <div className="bg-white rounded-2xl border border-[#EAE4DC] p-3 sm:p-3.5 space-y-2.5 sm:space-y-0 sm:grid sm:grid-cols-2 lg:grid-cols-4 sm:gap-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#8A938D] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher une tâche..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#E5DFD6] text-sm focus:outline-none focus:border-[#3D7A5E]"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowMobileFilters((v) => !v)}
            className={`sm:hidden shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
              showMobileFilters || activeExtraFilters > 0
                ? 'bg-[#EEF5F1] border-[#3D7A5E] text-[#24533E]'
                : 'bg-[#FAF8F5] border-[#E5DFD6] text-[#4C554F]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Filtres{activeExtraFilters > 0 ? ` (${activeExtraFilters})` : ''}
          </button>
        </div>

        <select
          value={roomFilter}
          onChange={(e) => setRoomFilter(e.target.value)}
          className={`${showMobileFilters ? 'block' : 'hidden'} sm:block w-full px-3 py-2 rounded-xl border border-[#E5DFD6] text-sm bg-white focus:outline-none focus:border-[#3D7A5E]`}
        >
          <option value="all">Toutes les pièces</option>
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className={`${showMobileFilters ? 'block' : 'hidden'} sm:block w-full px-3 py-2 rounded-xl border border-[#E5DFD6] text-sm bg-white focus:outline-none focus:border-[#3D7A5E]`}
        >
          <option value="all">Toutes les catégories</option>
          <option value="menage">Ménage</option>
          <option value="entretien">Entretien & Appareils</option>
          <option value="plantes">Plantes</option>
          <option value="linge">Linge & Literie</option>
          <option value="poubelles">Poubelles & Tri</option>
        </select>

        <select
          value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}
          className={`${showMobileFilters ? 'block' : 'hidden'} sm:block w-full px-3 py-2 rounded-xl border border-[#E5DFD6] text-sm bg-white focus:outline-none focus:border-[#3D7A5E]`}
        >
          <option value="all">Tout le foyer</option>
          <option value="shared">Tâches partagées (à deux)</option>
          {users.map((u) => (
            <option key={u.id} value={String(u.id)}>
              Assignées à {u.name}
            </option>
          ))}
        </select>
      </div>

      {/* Task list */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#EAE4DC] py-14 px-6 text-center">
          {statusFilter === 'overdue' || statusFilter === 'due_soon' ? (
            <>
              <CheckCircle2 className="w-11 h-11 text-[#3D7A5E] mx-auto mb-2.5 opacity-85" />
              <p className="font-semibold text-[#1F2421]">Tout est propre sur ce filtre !</p>
              <p className="text-xs text-[#6B746E] mt-1">
                Aucune tâche en attente ne correspond à ces critères.
              </p>
            </>
          ) : (
            <>
              <Filter className="w-10 h-10 text-[#9DA6A0] mx-auto mb-2.5" />
              <p className="font-semibold text-[#1F2421]">Aucun résultat</p>
              <p className="text-xs text-[#6B746E] mt-1">
                Essaie de réinitialiser les filtres ou crée une nouvelle tâche.
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              users={users}
              onComplete={onCompleteTask}
              onSnooze={onSnoozeTask}
              onEdit={onEditTask}
            />
          ))}
        </div>
      )}
    </div>
  );
}
