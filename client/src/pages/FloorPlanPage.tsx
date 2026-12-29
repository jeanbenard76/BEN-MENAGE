import { useRef } from 'react';
import { CheckCircle2, Plus } from 'lucide-react';
import type { Room, Task, User } from '../types';
import { FloorPlanInteractive } from '../components/FloorPlanInteractive';
import { RoomIcon } from '../components/RoomIcon';
import { TaskRow } from '../components/TaskRow';

interface FloorPlanPageProps {
  rooms: Room[];
  tasks: Task[];
  users: User[];
  selectedRoomId: string;
  onSelectRoom: (roomId: string) => void;
  onCompleteTask: (task: Task, doneByUserId?: number) => Promise<void>;
  onSnoozeTask: (task: Task, days: number) => Promise<void>;
  onEditTask: (task: Task) => void;
  onCreateTask: (roomId?: string) => void;
}

export function FloorPlanPage({
  rooms,
  tasks,
  users,
  selectedRoomId,
  onSelectRoom,
  onCompleteTask,
  onSnoozeTask,
  onEditTask,
  onCreateTask,
}: FloorPlanPageProps) {
  const inspectorRef = useRef<HTMLDivElement | null>(null);
  const selectedRoom = rooms.find((r) => r.id === selectedRoomId) || rooms[0];
  const roomTasks = tasks
    .filter((t) => t.room_id === selectedRoom?.id)
    .sort((a, b) => a.days_until_due - b.days_until_due);

  function handleRoomSelect(roomId: string, scrollOnMobile = false) {
    onSelectRoom(roomId);
    if (scrollOnMobile && window.innerWidth < 1280) {
      window.setTimeout(() => {
        inspectorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Page header */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="hidden lg:block font-serif-display text-3xl font-bold text-[#1F2421]">
            Plan de l’appartement
          </h1>
          <p className="text-xs sm:text-sm text-[#5D6660] lg:mt-0.5 truncate">
            Touche une pièce pour voir et valider ses tâches.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onCreateTask(selectedRoom?.id)}
          className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white text-xs sm:text-sm font-semibold transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span className="sm:hidden">{selectedRoom?.name || 'Tâche'}</span>
          <span className="hidden sm:inline">Ajouter dans {selectedRoom?.name || 'une pièce'}</span>
        </button>
      </div>

      {/* Single unified room selector strip */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        {rooms.map((r) => {
          const active = r.id === selectedRoom?.id;
          const dotColor =
            r.stats.status === 'overdue'
              ? 'bg-[#C84B4B]'
              : r.stats.status === 'due_soon'
                ? 'bg-[#D4942A]'
                : 'bg-[#3D7A5E]';
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => handleRoomSelect(r.id, false)}
              className={`shrink-0 inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                active
                  ? 'bg-[#1F2421] text-white border-[#1F2421]'
                  : 'bg-white text-[#3F4842] border-[#E5DFD6] hover:border-[#3D7A5E]'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${dotColor}`} />
              <span>{r.name}</span>
              <span className={`text-[10px] ${active ? 'text-white/75' : 'text-[#8A938D]'}`}>
                {r.stats.total}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main 2-column split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-5 items-start">
        <div className="xl:col-span-7">
          <FloorPlanInteractive
            rooms={rooms}
            selectedRoomId={selectedRoom?.id || null}
            onSelectRoom={(id) => handleRoomSelect(id, true)}
            hideMobileChips
          />
        </div>

        {/* Selected Room Inspector */}
        {selectedRoom && (
          <div
            ref={inspectorRef}
            className="scroll-mt-20 xl:col-span-5 bg-white rounded-2xl border border-[#EAE4DC] shadow-[0_1px_3px_rgba(31,36,33,0.04)] overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#F1ECE5] bg-[#FAF8F5]/70 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white border border-[#EAE4DC] flex items-center justify-center text-[#3D7A5E]">
                  <RoomIcon icon={selectedRoom.icon} className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-serif-display text-lg font-bold text-[#1F2421] leading-tight">
                    {selectedRoom.name}
                  </h2>
                  <p className="text-xs text-[#6B746E] mt-0.5">
                    {selectedRoom.stats.total} tâche{selectedRoom.stats.total > 1 ? 's' : ''} ·{' '}
                    <span
                      className={`font-semibold ${
                        selectedRoom.stats.status === 'overdue'
                          ? 'text-[#B93838]'
                          : selectedRoom.stats.status === 'due_soon'
                            ? 'text-[#A66A15]'
                            : 'text-[#2E5F48]'
                      }`}
                    >
                      {selectedRoom.stats.score}% à jour
                    </span>
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onCreateTask(selectedRoom.id)}
                className="p-2 rounded-xl bg-[#EEF5F1] text-[#2E5F48] hover:bg-[#3D7A5E] hover:text-white transition cursor-pointer"
                title="Ajouter une tâche dans cette pièce"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 sm:p-4 space-y-2.5 sm:space-y-3 xl:max-h-[600px] xl:overflow-y-auto">
              {roomTasks.length === 0 ? (
                <div className="py-10 text-center">
                  <CheckCircle2 className="w-9 h-9 text-[#3D7A5E] mx-auto mb-2 opacity-75" />
                  <p className="text-sm font-medium text-[#1F2421]">
                    Aucune tâche dans cette pièce
                  </p>
                  <button
                    type="button"
                    onClick={() => onCreateTask(selectedRoom.id)}
                    className="mt-3 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#3D7A5E] text-white cursor-pointer"
                  >
                    + Créer une tâche
                  </button>
                </div>
              ) : (
                roomTasks.map((t) => (
                  <TaskRow
                    key={t.id}
                    task={t}
                    users={users}
                    showRoom={false}
                    onComplete={onCompleteTask}
                    onSnooze={onSnoozeTask}
                    onEdit={onEditTask}
                  />
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
