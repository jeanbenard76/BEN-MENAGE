import {
  AlertCircle,
  ArrowRight,
  BookMarked,
  CalendarClock,
  CheckCircle2,
  ChefHat,
  Clock,
  History,
  Package,
  Plus,
  ShoppingCart,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { NavTab, Room, Summary, Task, User } from '../types';
import { FloorPlanInteractive } from '../components/FloorPlanInteractive';
import { TaskRow } from '../components/TaskRow';
import { formatDueLabel, formatRelativeTime, getInitials } from '../utils/format';

interface DashboardPageProps {
  user: User;
  users: User[];
  rooms: Room[];
  tasks: Task[];
  summary: Summary;
  onNavigate: (tab: NavTab, roomId?: string) => void;
  onCompleteTask: (task: Task, doneByUserId?: number) => Promise<void>;
  onSnoozeTask: (task: Task, days: number) => Promise<void>;
  onEditTask: (task: Task) => void;
  onCreateTask: (roomId?: string) => void;
}

export function DashboardPage({
  user,
  users,
  rooms,
  tasks,
  summary,
  onNavigate,
  onCompleteTask,
  onSnoozeTask,
  onEditTask,
  onCreateTask,
}: DashboardPageProps) {
  const urgentTasks = tasks
    .filter((t) => t.days_until_due <= 1)
    .sort((a, b) => a.days_until_due - b.days_until_due)
    .slice(0, 6);

  const todayFormatted = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());

  return (
    <div className="space-y-6">
      {/* Greeting header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#3D7A5E] capitalize">
            {todayFormatted}
          </p>
          <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-[#1F2421] mt-0.5">
            Bonjour {user.name}
          </h1>
          <p className="text-sm text-[#5D6660] mt-1">
            {summary.overdueCount === 0 && summary.dueTodayCount === 0
              ? 'L’appartement est nickel aujourd’hui ! Profitez-en.'
              : `${summary.overdueCount + summary.dueTodayCount} tâche${
                  summary.overdueCount + summary.dueTodayCount > 1 ? 's' : ''
                } à prévoir (~${summary.overdueMinutes} min au total).`}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onCreateTask()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] active:scale-[0.98] text-white text-sm font-semibold shadow-sm transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Nouvelle tâche
        </button>
      </div>

      {/* Mobile 1-tap quick shortcuts strip */}
      <div className="lg:hidden flex items-center gap-2 overflow-x-auto no-scrollbar -mx-3.5 px-3.5 pb-0.5">
        <button
          type="button"
          onClick={() => onNavigate('shopping')}
          className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#EAE4DC] active:scale-95 text-xs font-semibold text-[#1F2421] shadow-2xs"
        >
          <ShoppingCart className="w-3.5 h-3.5 text-[#3D7A5E]" />
          Courses {summary.uncheckedShopping > 0 ? `(${summary.uncheckedShopping})` : ''}
        </button>
        <button
          type="button"
          onClick={() => onNavigate('recipes')}
          className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#EAE4DC] active:scale-95 text-xs font-semibold text-[#1F2421] shadow-2xs"
        >
          <ChefHat className="w-3.5 h-3.5 text-[#D97742]" />
          Recettes
        </button>
        <button
          type="button"
          onClick={() => onNavigate('energy')}
          className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#EAE4DC] active:scale-95 text-xs font-semibold text-[#1F2421] shadow-2xs"
        >
          <Zap className="w-3.5 h-3.5 text-[#D4942A]" />
          Énergie
        </button>
        <button
          type="button"
          onClick={() => onNavigate('homebook')}
          className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#EAE4DC] active:scale-95 text-xs font-semibold text-[#1F2421] shadow-2xs"
        >
          <BookMarked className="w-3.5 h-3.5 text-[#3B6E9C]" />
          Carnet
        </button>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Cleanliness score */}
        <div className="bg-white rounded-2xl border border-[#EAE4DC] p-4 shadow-[0_1px_2px_rgba(31,36,33,0.03)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#6B746E]">État de l’appart</span>
            <Sparkles className="w-4 h-4 text-[#3D7A5E]" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="font-serif-display text-2xl sm:text-3xl font-bold text-[#1F2421]">
              {summary.globalScore}%
            </span>
            <span className="text-xs text-[#6B746E]">à jour</span>
          </div>
          <div className="mt-2.5 h-1.5 rounded-full bg-[#EFEAE2] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#3D7A5E] transition-all duration-500"
              style={{ width: `${summary.globalScore}%` }}
            />
          </div>
        </div>

        {/* Overdue & Today */}
        <button
          type="button"
          onClick={() => onNavigate('tasks')}
          className="text-left bg-white rounded-2xl border border-[#EAE4DC] hover:border-[#D97742] p-4 shadow-[0_1px_2px_rgba(31,36,33,0.03)] transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#6B746E]">En retard / Jour J</span>
            <AlertCircle
              className={`w-4 h-4 ${
                summary.overdueCount > 0 ? 'text-[#C84B4B]' : 'text-[#3D7A5E]'
              }`}
            />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`font-serif-display text-2xl sm:text-3xl font-bold ${
                summary.overdueCount > 0 ? 'text-[#B93838]' : 'text-[#1F2421]'
              }`}
            >
              {summary.overdueCount + summary.dueTodayCount}
            </span>
            <span className="text-xs text-[#6B746E]">
              {summary.overdueCount > 0
                ? `dont ${summary.overdueCount} en retard`
                : 'tout sous contrôle'}
            </span>
          </div>
          <div className="mt-2 text-[11px] text-[#7A837D] flex items-center gap-1">
            <Clock className="w-3 h-3" />
            {summary.overdueMinutes > 0 ? `~${summary.overdueMinutes} min estimées` : 'Rien d’urgent'}
          </div>
        </button>

        {/* Shopping list */}
        <button
          type="button"
          onClick={() => onNavigate('shopping')}
          className="text-left bg-white rounded-2xl border border-[#EAE4DC] hover:border-[#3D7A5E] p-4 shadow-[0_1px_2px_rgba(31,36,33,0.03)] transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#6B746E]">Courses à faire</span>
            <ShoppingCart className="w-4 h-4 text-[#3D7A5E]" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-serif-display text-2xl sm:text-3xl font-bold text-[#1F2421]">
              {summary.uncheckedShopping}
            </span>
            <span className="text-xs text-[#6B746E]">
              article{summary.uncheckedShopping > 1 ? 's' : ''}
            </span>
          </div>
          <div className="mt-2 text-[11px] font-medium text-[#3D7A5E] inline-flex items-center gap-1">
            Ouvrir la liste <ArrowRight className="w-3 h-3" />
          </div>
        </button>

        {/* Low Stocks */}
        <button
          type="button"
          onClick={() => onNavigate('stocks')}
          className="text-left bg-white rounded-2xl border border-[#EAE4DC] hover:border-[#D4942A] p-4 shadow-[0_1px_2px_rgba(31,36,33,0.03)] transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#6B746E]">Stocks à surveiller</span>
            <Package
              className={`w-4 h-4 ${
                summary.lowStockCount > 0 ? 'text-[#D4942A]' : 'text-[#3D7A5E]'
              }`}
            />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-serif-display text-2xl sm:text-3xl font-bold text-[#1F2421]">
              {summary.lowStockCount}
            </span>
            <span className="text-xs text-[#6B746E]">
              produit{summary.lowStockCount > 1 ? 's' : ''} bas
            </span>
          </div>
          <div className="mt-2 text-[11px] font-medium text-[#A66A15] inline-flex items-center gap-1">
            Voir les essentiels <ArrowRight className="w-3 h-3" />
          </div>
        </button>
      </div>

      {/* Upcoming important home deadlines alert (warranties, insurance, etc.) */}
      {summary.upcomingDeadlines && summary.upcomingDeadlines.length > 0 && (
        <div className="bg-[#FEF8EC] border border-[#F2DCBA] rounded-2xl px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#D4942A] text-white flex items-center justify-center shrink-0">
              <CalendarClock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#8E5B13]">
                Échéance{summary.upcomingDeadlines.length > 1 ? 's' : ''} maison à venir
              </div>
              <div className="text-xs sm:text-sm text-[#1F2421] truncate">
                {summary.upcomingDeadlines
                  .map((d) => `${d.title} (${formatDueLabel(d.days_until_due)})`)
                  .join(' · ')}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('homebook')}
            className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-[#E7CCA0] text-xs font-semibold text-[#8E5B13] hover:border-[#D4942A] cursor-pointer"
          >
            Ouvrir le carnet <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main grid: Interactive floorplan + Urgent tasks */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-7">
          <FloorPlanInteractive
            rooms={rooms}
            selectedRoomId={null}
            onSelectRoom={(roomId) => onNavigate('plan', roomId)}
            compact
          />
        </div>

        <div className="xl:col-span-5 bg-white rounded-2xl border border-[#EAE4DC] p-4 sm:p-5 shadow-[0_1px_3px_rgba(31,36,33,0.04)]">
          <div className="flex items-center justify-between mb-3.5">
            <div>
              <h3 className="text-sm font-semibold text-[#1F2421]">Priorités du moment</h3>
              <p className="text-xs text-[#6B746E]">En retard, aujourd’hui ou demain</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('tasks')}
              className="text-xs font-semibold text-[#3D7A5E] hover:underline cursor-pointer"
            >
              Tout voir
            </button>
          </div>

          {urgentTasks.length === 0 ? (
            <div className="py-10 text-center">
              <CheckCircle2 className="w-10 h-10 text-[#3D7A5E] mx-auto mb-2 opacity-80" />
              <p className="text-sm font-semibold text-[#1F2421]">Aucune urgence !</p>
              <p className="text-xs text-[#6B746E] mt-1">
                Toutes vos tâches proches sont déjà à jour.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {urgentTasks.map((t) => (
                <TaskRow
                  key={t.id}
                  task={t}
                  users={users}
                  onComplete={onCompleteTask}
                  onSnooze={onSnoozeTask}
                  onEdit={onEditTask}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent history (factual who did what) */}
      <div className="bg-white rounded-2xl border border-[#EAE4DC] p-5">
        <div className="flex items-center justify-between mb-3.5">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#3D7A5E]" />
            <h3 className="text-sm font-semibold text-[#1F2421]">
              Historique récent
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="text-xs font-semibold text-[#3D7A5E] hover:underline cursor-pointer"
          >
            Voir tout l’historique →
          </button>
        </div>
        {summary.recentLogs.length === 0 ? (
          <p className="text-xs text-[#6B746E] py-6 text-center">
            Cochez votre première tâche pour voir l’historique partagé du foyer apparaître ici.
          </p>
        ) : (
          <div className="divide-y divide-[#F4F0EA]">
            {summary.recentLogs.slice(0, 8).map((log) => (
              <div key={log.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-7 h-7 rounded-full text-[10px] font-bold text-white flex items-center justify-center shrink-0"
                    style={{ backgroundColor: log.avatar_color || '#3D7A5E' }}
                  >
                    {getInitials(log.user_name)}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm text-[#1F2421] truncate">
                      <strong className="font-semibold">{log.user_name}</strong> a fait{' '}
                      <span className="font-medium">{log.task_title}</span>
                    </p>
                    <p className="text-[11px] text-[#7A837D]">
                      {log.room_name}
                      {log.note ? ` — ${log.note}` : ''}
                    </p>
                  </div>
                </div>
                <span className="text-[11px] text-[#7A837D] shrink-0">
                  {formatRelativeTime(log.completed_at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
