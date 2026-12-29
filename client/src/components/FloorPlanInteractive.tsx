import { useState } from 'react';
import { Check, Home } from 'lucide-react';
import type { Room } from '../types';
import { formatDueLabel } from '../utils/format';

interface FloorPlanInteractiveProps {
  rooms: Room[];
  selectedRoomId: string | null;
  onSelectRoom: (roomId: string) => void;
  compact?: boolean;
  hideMobileChips?: boolean;
}

const SHORT_LABELS: Record<string, string> = {
  cuisine: 'Cuisine',
  salon: 'Salon',
  balcon: 'Balcon',
  entree: 'Entrée',
  couloir: 'Couloir',
  bureau: 'Bureau',
  chambre: 'Chambre',
  salle_de_bain: 'SdB',
  wc: 'WC',
};

function getRoomStyle(status: 'ok' | 'due_soon' | 'overdue', isSelected: boolean, isHovered: boolean) {
  const activeBoost = isSelected ? 0.14 : isHovered ? 0.1 : 0;
  if (status === 'overdue') {
    return {
      fill: '#C84B4B',
      fillOpacity: 0.25 + activeBoost,
      stroke: isSelected ? '#991B1B' : '#B93838',
      badgeBg: '#C84B4B',
      badgeText: '#FFFFFF',
    };
  }
  if (status === 'due_soon') {
    return {
      fill: '#D4942A',
      fillOpacity: 0.22 + activeBoost,
      stroke: isSelected ? '#92400E' : '#B7791F',
      badgeBg: '#D4942A',
      badgeText: '#FFFFFF',
    };
  }
  return {
    fill: '#3D7A5E',
    fillOpacity: 0.14 + activeBoost,
    stroke: isSelected ? '#1E4D37' : '#3D7A5E',
    badgeBg: '#3D7A5E',
    badgeText: '#FFFFFF',
  };
}

export function FloorPlanInteractive({
  rooms,
  selectedRoomId,
  onSelectRoom,
  compact = false,
  hideMobileChips = false,
}: FloorPlanInteractiveProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const planRooms = rooms.filter((r) => r.show_on_plan && r.polygon);
  const generalRoom = rooms.find((r) => r.id === 'general');
  const inspectedRoom =
    rooms.find((r) => r.id === hoveredId) ||
    rooms.find((r) => r.id === selectedRoomId) ||
    null;

  return (
    <div className="bg-white rounded-2xl border border-[#EAE4DC] shadow-[0_1px_3px_rgba(31,36,33,0.04)] overflow-hidden">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-[#F1ECE5]">
        <div>
          <h3 className="text-sm font-semibold text-[#1F2421]">
            Plan interactif de l’appartement
          </h3>
          <p className="text-xs text-[#6B746E]">
            Touche ou clique sur une pièce pour afficher et valider ses tâches
          </p>
        </div>

        {/* Status legend */}
        <div className="flex items-center gap-3 text-[11px] font-medium text-[#5D6660]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#3D7A5E]" />
            À jour
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#D4942A]" />
            Aujourd’hui
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#C84B4B]" />
            En retard
          </span>
        </div>
      </div>

      {/* Floorplan canvas */}
      <div className={`relative bg-[#F4F1EC] ${compact ? 'p-2.5 sm:p-4' : 'p-3 sm:p-5'}`}>
        <div className="relative w-full max-w-3xl mx-auto rounded-xl overflow-hidden shadow-sm border border-[#E5DFD6] bg-[#EFECE6]">
          <img
            src="/floorplan.png"
            alt="Plan de l'appartement"
            width={576}
            height={353}
            className="w-full h-auto block select-none"
            draggable={false}
          />

          <svg
            viewBox="0 0 576 353"
            className="absolute inset-0 w-full h-full"
            role="img"
            aria-label="Zones interactives de l'appartement"
          >
            {/* Room polygons */}
            {planRooms.map((room) => {
              const isSelected = selectedRoomId === room.id;
              const isHovered = hoveredId === room.id;
              const st = getRoomStyle(room.stats.status, isSelected, isHovered);

              return (
                <g
                  key={room.id}
                  onClick={() => onSelectRoom(room.id)}
                  onPointerEnter={(e) => {
                    if (e.pointerType === 'mouse') setHoveredId(room.id);
                  }}
                  onPointerLeave={(e) => {
                    if (e.pointerType === 'mouse') setHoveredId(null);
                  }}
                  className="cursor-pointer"
                >
                  <polygon
                    points={room.polygon || ''}
                    fill={st.fill}
                    fillOpacity={st.fillOpacity}
                    stroke={isSelected ? '#FFFFFF' : st.stroke}
                    strokeWidth={isSelected ? 3.2 : isHovered ? 2.4 : 1.4}
                    strokeLinejoin="round"
                    className="room-polygon"
                  />
                  {isSelected && (
                    <polygon
                      points={room.polygon || ''}
                      fill="none"
                      stroke={st.stroke}
                      strokeWidth={2}
                      strokeDasharray="5 3"
                      strokeLinejoin="round"
                      pointerEvents="none"
                    />
                  )}
                </g>
              );
            })}

            {/* Room floating labels rendered on top of all polygons */}
            {planRooms.map((room) => {
              if (room.label_x === null || room.label_y === null) return null;
              const isSelected = selectedRoomId === room.id;
              const isHovered = hoveredId === room.id;
              const st = getRoomStyle(room.stats.status, isSelected, isHovered);
              const label = SHORT_LABELS[room.id] || room.name;
              const hasAlert = room.stats.overdueCount > 0 || room.stats.dueSoonCount > 0;
              const alertCount =
                room.stats.overdueCount > 0
                  ? room.stats.overdueCount
                  : room.stats.dueSoonCount;

              const pillWidth = Math.max(50, label.length * 7 + (hasAlert ? 28 : 24));
              const pillHeight = 22;
              const x = room.label_x - pillWidth / 2;
              const y = room.label_y - pillHeight / 2;

              return (
                <g
                  key={`label-${room.id}`}
                  onClick={() => onSelectRoom(room.id)}
                  onPointerEnter={(e) => {
                    if (e.pointerType === 'mouse') setHoveredId(room.id);
                  }}
                  onPointerLeave={(e) => {
                    if (e.pointerType === 'mouse') setHoveredId(null);
                  }}
                  className="cursor-pointer select-none"
                >
                  {/* Desktop/tablet: full readable room pill */}
                  <g className="hidden sm:inline">
                    <rect
                      x={x}
                      y={y}
                      width={pillWidth}
                      height={pillHeight}
                      rx={11}
                      fill={isSelected ? '#1F2421' : 'rgba(255,255,255,0.95)'}
                      stroke={isSelected ? '#1F2421' : st.stroke}
                      strokeWidth={isSelected ? 1.5 : 1}
                    />
                    <text
                      x={x + 8}
                      y={room.label_y + 3.8}
                      fontSize="10.2"
                      fontWeight="700"
                      fill={isSelected ? '#FFFFFF' : '#1F2421'}
                      fontFamily="DM Sans, sans-serif"
                    >
                      {label}
                    </text>

                    <circle
                      cx={x + pillWidth - 11}
                      cy={room.label_y}
                      r={7}
                      fill={st.badgeBg}
                      className={room.stats.status === 'overdue' ? 'pulse-soft' : ''}
                    />
                    {hasAlert ? (
                      <text
                        x={x + pillWidth - 11}
                        y={room.label_y + 3.4}
                        textAnchor="middle"
                        fontSize="9"
                        fontWeight="700"
                        fill="#FFFFFF"
                        fontFamily="DM Sans, sans-serif"
                      >
                        {alertCount}
                      </text>
                    ) : (
                      <path
                        d={`M ${x + pillWidth - 14} ${room.label_y} l 2 2.2 l 4.2 -4.2`}
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="1.7"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                  </g>

                  {/* Mobile (<sm): crisp large status badge instead of tiny unreadable 5px text */}
                  <g className="sm:hidden">
                    <circle
                      cx={room.label_x}
                      cy={room.label_y}
                      r={isSelected ? 15 : 12.5}
                      fill={isSelected ? '#1F2421' : st.badgeBg}
                      stroke="#FFFFFF"
                      strokeWidth={2.5}
                      className={room.stats.status === 'overdue' ? 'pulse-soft' : ''}
                    />
                    {hasAlert ? (
                      <text
                        x={room.label_x}
                        y={room.label_y + 4.5}
                        textAnchor="middle"
                        fontSize="13"
                        fontWeight="800"
                        fill="#FFFFFF"
                        fontFamily="DM Sans, sans-serif"
                      >
                        {alertCount}
                      </text>
                    ) : (
                      <path
                        d={`M ${room.label_x - 4.5} ${room.label_y} l 3 3.2 l 6 -6`}
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                  </g>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Mobile 1-tap room chips (hidden when parent page already renders its own room strip) */}
        {!hideMobileChips && (
          <div className="sm:hidden mt-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {planRooms.map((room) => {
            const active = selectedRoomId === room.id;
            const alertCnt =
              room.stats.overdueCount > 0 ? room.stats.overdueCount : room.stats.dueSoonCount;
            const dotCls =
              room.stats.status === 'overdue'
                ? 'bg-[#C84B4B]'
                : room.stats.status === 'due_soon'
                  ? 'bg-[#D4942A]'
                  : 'bg-[#3D7A5E]';
            return (
              <button
                key={`chip-${room.id}`}
                type="button"
                onClick={() => onSelectRoom(room.id)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border active:scale-95 transition ${
                  active
                    ? 'bg-[#1F2421] text-white border-[#1F2421]'
                    : 'bg-white text-[#1F2421] border-[#E5DFD6]'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${dotCls}`} />
                <span>{SHORT_LABELS[room.id] || room.name}</span>
                {alertCnt > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold text-white ${dotCls}`}
                  >
                    {alertCnt}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        )}
      </div>

      {/* Footer info strip + Maison & Général button */}
      <div className="px-4 sm:px-5 py-3 bg-white border-t border-[#F1ECE5] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          {inspectedRoom ? (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
              <span className="font-semibold text-[#1F2421]">{inspectedRoom.name}</span>
              <span className="text-[#8A938D]">•</span>
              <span
                className={`font-semibold ${
                  inspectedRoom.stats.status === 'overdue'
                    ? 'text-[#B93838]'
                    : inspectedRoom.stats.status === 'due_soon'
                      ? 'text-[#A66A15]'
                      : 'text-[#2E5F48]'
                }`}
              >
                {inspectedRoom.stats.score}% propre
              </span>
              {inspectedRoom.stats.nextTaskTitle && inspectedRoom.stats.worstDaysDelta !== null && (
                <>
                  <span className="text-[#8A938D] hidden sm:inline">•</span>
                  <span className="text-[#5D6660] truncate max-w-xs sm:max-w-sm">
                    Prochaine : <strong className="font-medium text-[#1F2421]">{inspectedRoom.stats.nextTaskTitle}</strong>{' '}
                    ({formatDueLabel(inspectedRoom.stats.worstDaysDelta)})
                  </span>
                </>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#6B746E]">
              Touche ou clique sur une pièce pour inspecter son état en détail.
            </p>
          )}
        </div>

        {generalRoom && (
          <button
            type="button"
            onClick={() => onSelectRoom(generalRoom.id)}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold transition border ${
              selectedRoomId === generalRoom.id
                ? 'bg-[#1F2421] text-white border-[#1F2421]'
                : 'bg-[#FAF8F5] text-[#1F2421] border-[#E5DFD6] hover:border-[#3D7A5E]'
            }`}
          >
            <Home className="w-3.5 h-3.5" />
            <span>Maison & Général</span>
            {generalRoom.stats.overdueCount > 0 ? (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-[#C84B4B] text-white">
                {generalRoom.stats.overdueCount}
              </span>
            ) : generalRoom.stats.dueSoonCount > 0 ? (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-[#D4942A] text-white">
                {generalRoom.stats.dueSoonCount}
              </span>
            ) : (
              <Check className="w-3.5 h-3.5 text-[#3D7A5E]" />
            )}
          </button>
        )}
      </div>
    </div>
  );
}
