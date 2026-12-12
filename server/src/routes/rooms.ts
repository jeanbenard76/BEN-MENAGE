import { Router } from 'express';
import { db, type RoomRow } from '../db.js';
import { requireAuth } from '../auth.js';
import { diffDays, getTodayDateStr } from '../utils/dates.js';

const router = Router();
router.use(requireAuth);

router.get('/', (_req, res) => {
  const today = getTodayDateStr();
  const rooms = db
    .prepare('SELECT * FROM rooms ORDER BY sort_order ASC')
    .all() as RoomRow[];

  const tasks = db
    .prepare('SELECT id, room_id, title, next_due_at, interval_days, priority FROM tasks WHERE active = 1')
    .all() as Array<{
      id: number;
      room_id: string;
      title: string;
      next_due_at: string;
      interval_days: number;
      priority: string;
    }>;

  const enriched = rooms.map((room) => {
    const roomTasks = tasks.filter((t) => t.room_id === room.id);
    let overdueCount = 0;
    let dueSoonCount = 0;
    let okCount = 0;
    let worstDaysDelta = 9999;
    let nextTaskTitle: string | null = null;

    for (const t of roomTasks) {
      const delta = diffDays(t.next_due_at, today);
      if (delta < worstDaysDelta) {
        worstDaysDelta = delta;
        nextTaskTitle = t.title;
      }
      if (delta < 0) overdueCount += 1;
      else if (delta === 0) dueSoonCount += 1;
      else okCount += 1;
    }

    let status: 'ok' | 'due_soon' | 'overdue' = 'ok';
    if (overdueCount > 0) status = 'overdue';
    else if (dueSoonCount > 0) status = 'due_soon';

    // Cleanliness score 0..100 for this room (100% when nothing is overdue or due today)
    const total = roomTasks.length;
    const score =
      total === 0
        ? 100
        : Math.max(
            0,
            Math.round(((okCount * 1 + dueSoonCount * 0.5) / total) * 100)
          );

    return {
      ...room,
      show_on_plan: Boolean(room.show_on_plan),
      stats: {
        total,
        overdueCount,
        dueSoonCount,
        okCount,
        status,
        score,
        nextTaskTitle,
        worstDaysDelta: total > 0 ? worstDaysDelta : null,
      },
    };
  });

  res.json({ rooms: enriched });
});

export default router;
