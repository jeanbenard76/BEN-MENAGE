import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import { addDays, diffDays, getTodayDateStr } from '../utils/dates.js';

const router = Router();
router.use(requireAuth);

interface MemberBrief {
  id: number;
  name: string;
  avatar_color: string;
}

interface MemberLoad extends MemberBrief {
  count: number;
  minutes: number;
}

interface TaskJoinRow {
  id: number;
  room_id: string;
  room_name: string;
  room_icon: string;
  title: string;
  description: string;
  category: string;
  interval_days: number;
  last_done_at: string | null;
  last_done_by: number | null;
  last_done_by_name: string | null;
  next_due_at: string;
  assigned_to: number | null;
  assigned_name: string | null;
  assigned_color: string | null;
  estimated_minutes: number;
  priority: string;
  email_reminder_enabled: number;
  reminder_grace_days: number | null;
  last_reminded_at: string | null;
  active: number;
  created_at: string;
  updated_at: string;
}

function getMemberLoads(sinceIso: string | null): MemberLoad[] {
  const query = sinceIso
    ? `
      SELECT u.id, u.name, u.avatar_color,
             COUNT(l.id) AS count,
             COALESCE(SUM(CASE WHEN l.id IS NOT NULL THEN COALESCE(t.estimated_minutes, 10) ELSE 0 END), 0) AS minutes
      FROM users u
      LEFT JOIN task_logs l ON l.user_id = u.id AND l.completed_at >= ?
      LEFT JOIN tasks t ON t.id = l.task_id
      GROUP BY u.id
      ORDER BY u.id ASC
    `
    : `
      SELECT u.id, u.name, u.avatar_color,
             COUNT(l.id) AS count,
             COALESCE(SUM(CASE WHEN l.id IS NOT NULL THEN COALESCE(t.estimated_minutes, 10) ELSE 0 END), 0) AS minutes
      FROM users u
      LEFT JOIN task_logs l ON l.user_id = u.id
      LEFT JOIN tasks t ON t.id = l.task_id
      GROUP BY u.id
      ORDER BY u.id ASC
    `;

  const rows = (sinceIso ? db.prepare(query).all(sinceIso) : db.prepare(query).all()) as Array<{
    id: number;
    name: string;
    avatar_color: string;
    count: number;
    minutes: number;
  }>;

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    avatar_color: r.avatar_color,
    count: Number(r.count) || 0,
    minutes: Number(r.minutes) || 0,
  }));
}

function computeFairnessSummary(loads: MemberLoad[]) {
  const totalCount = loads.reduce((s, m) => s + m.count, 0);
  const totalMinutes = loads.reduce((s, m) => s + m.minutes, 0);

  const memberStats = loads.map((m) => ({
    ...m,
    shareCountPct: totalCount > 0 ? Math.round((m.count / totalCount) * 100) : 0,
    shareMinutesPct: totalMinutes > 0 ? Math.round((m.minutes / totalMinutes) * 100) : 0,
  }));

  if (loads.length < 2) {
    return {
      memberStats,
      totalCount,
      totalMinutes,
      isBalanced: true,
      recommendedUser: loads[0] || null,
      diffMinutes: 0,
      diffCount: 0,
      message:
        loads.length === 1
          ? 'Ajoute un second compte dans Réglages pour activer le suivi d’équilibre à deux.'
          : '',
    };
  }

  // Sort ascending by minutes then count -> index 0 has done the least recently
  const sorted = [...loads].sort((a, b) => a.minutes - b.minutes || a.count - b.count);
  const least = sorted[0];
  const most = sorted[sorted.length - 1];
  const diffMinutes = most.minutes - least.minutes;
  const diffCount = most.count - least.count;

  // Considered balanced if no activity yet OR within 15 min AND within 1 task difference
  const isBalanced = totalCount === 0 || (diffMinutes <= 15 && Math.abs(diffCount) <= 1);

  let message: string;
  if (totalCount === 0) {
    message = 'Aucune tâche enregistrée sur cette période — à vous de jouer !';
  } else if (isBalanced) {
    message = `Super équilibre entre ${loads.map((l) => l.name).join(' et ')} sur cette période !`;
  } else {
    message = `Plutôt au tour de ${least.name} (${most.name} a ${diffMinutes} min et ${Math.abs(
      diffCount
    )} tâche${Math.abs(diffCount) > 1 ? 's' : ''} d’avance).`;
  }

  return {
    memberStats,
    totalCount,
    totalMinutes,
    isBalanced,
    recommendedUser: {
      id: least.id,
      name: least.name,
      avatar_color: least.avatar_color,
    },
    diffMinutes,
    diffCount,
    message,
  };
}

function getNextTurnSuggestion(
  task: Pick<TaskJoinRow, 'assigned_to' | 'assigned_name' | 'assigned_color' | 'last_done_by'>,
  loads30d: MemberLoad[]
): {
  suggested_next_user_id: number | null;
  suggested_next_user_name: string | null;
  suggested_next_user_color: string | null;
  suggested_reason: 'assigne' | 'alternance' | 'equilibre' | null;
} {
  if (task.assigned_to && task.assigned_name) {
    return {
      suggested_next_user_id: task.assigned_to,
      suggested_next_user_name: task.assigned_name,
      suggested_next_user_color: task.assigned_color || '#3D7A5E',
      suggested_reason: 'assigne',
    };
  }

  if (loads30d.length < 2) {
    return {
      suggested_next_user_id: null,
      suggested_next_user_name: null,
      suggested_next_user_color: null,
      suggested_reason: null,
    };
  }

  // If someone did this exact task last, prefer alternating to the other partner!
  if (task.last_done_by) {
    const others = loads30d
      .filter((m) => m.id !== task.last_done_by)
      .sort((a, b) => a.minutes - b.minutes || a.count - b.count);
    if (others.length > 0) {
      return {
        suggested_next_user_id: others[0].id,
        suggested_next_user_name: others[0].name,
        suggested_next_user_color: others[0].avatar_color,
        suggested_reason: 'alternance',
      };
    }
  }

  // Otherwise suggest whoever has done less over the past 30 days
  const sorted = [...loads30d].sort((a, b) => a.minutes - b.minutes || a.count - b.count);
  const total30d = loads30d.reduce((s, m) => s + m.count, 0);
  if (total30d === 0) {
    return {
      suggested_next_user_id: null,
      suggested_next_user_name: null,
      suggested_next_user_color: null,
      suggested_reason: null,
    };
  }

  return {
    suggested_next_user_id: sorted[0].id,
    suggested_next_user_name: sorted[0].name,
    suggested_next_user_color: sorted[0].avatar_color,
    suggested_reason: 'equilibre',
  };
}

function hydrateTask(row: TaskJoinRow, today: string, loads30d: MemberLoad[]) {
  const daysUntilDue = diffDays(row.next_due_at, today);
  let status: 'overdue' | 'due_soon' | 'ok' = 'ok';
  if (daysUntilDue < 0) status = 'overdue';
  else if (daysUntilDue <= 2) status = 'due_soon';

  const suggestion = getNextTurnSuggestion(row, loads30d);

  return {
    ...row,
    email_reminder_enabled: Boolean(row.email_reminder_enabled),
    active: Boolean(row.active),
    days_until_due: daysUntilDue,
    status,
    ...suggestion,
  };
}

const BASE_TASK_SELECT = `
  SELECT
    t.*,
    r.name AS room_name,
    r.icon AS room_icon,
    au.name AS assigned_name,
    au.avatar_color AS assigned_color,
    du.name AS last_done_by_name
  FROM tasks t
  JOIN rooms r ON r.id = t.room_id
  LEFT JOIN users au ON au.id = t.assigned_to
  LEFT JOIN users du ON du.id = t.last_done_by
`;

router.get('/', (req, res) => {
  const today = getTodayDateStr();
  const monthAgo = `${addDays(today, -29)}T00:00:00.000Z`;
  const loads30d = getMemberLoads(monthAgo);

  const roomId = typeof req.query.room_id === 'string' ? req.query.room_id : null;
  const includeArchived = req.query.include_archived === 'true';

  const clauses: string[] = [];
  const params: unknown[] = [];

  if (!includeArchived) {
    clauses.push('t.active = 1');
  }
  if (roomId && roomId !== 'all') {
    clauses.push('t.room_id = ?');
    params.push(roomId);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(`${BASE_TASK_SELECT} ${where} ORDER BY t.next_due_at ASC, r.sort_order ASC, t.id ASC`)
    .all(...params) as TaskJoinRow[];

  res.json({ tasks: rows.map((r) => hydrateTask(r, today, loads30d)) });
});

router.get('/summary', (_req, res) => {
  const today = getTodayDateStr();
  const weekAgo = `${addDays(today, -6)}T00:00:00.000Z`;
  const monthAgo = `${addDays(today, -29)}T00:00:00.000Z`;

  const activeTasks = db
    .prepare('SELECT id, next_due_at, estimated_minutes FROM tasks WHERE active = 1')
    .all() as Array<{ id: number; next_due_at: string; estimated_minutes: number }>;

  let overdueCount = 0;
  let dueTodayCount = 0;
  let dueSoonCount = 0;
  let okCount = 0;
  let overdueMinutes = 0;

  for (const t of activeTasks) {
    const d = diffDays(t.next_due_at, today);
    if (d < 0) {
      overdueCount += 1;
      overdueMinutes += t.estimated_minutes;
    } else if (d === 0) {
      dueTodayCount += 1;
      dueSoonCount += 1;
      overdueMinutes += t.estimated_minutes;
    } else {
      okCount += 1;
    }
  }

  const total = activeTasks.length;
  // 100% up-to-date when nothing is overdue or due today (tasks in future days don't penalize today's score)
  const globalScore =
    total === 0
      ? 100
      : Math.max(0, Math.round(((okCount + dueTodayCount * 0.5) / total) * 100));

  const recentLogs = db
    .prepare(`
      SELECT l.id, l.task_id, t.title AS task_title, t.estimated_minutes, r.name AS room_name,
             l.user_id, l.user_name, u.avatar_color, l.completed_at, l.note
      FROM task_logs l
      JOIN tasks t ON t.id = l.task_id
      JOIN rooms r ON r.id = t.room_id
      LEFT JOIN users u ON u.id = l.user_id
      ORDER BY l.completed_at DESC
      LIMIT 15
    `)
    .all();

  const weekLoads = getMemberLoads(weekAgo);
  const monthLoads = getMemberLoads(monthAgo);
  const fairness = computeFairnessSummary(monthLoads);

  const weekByUser = weekLoads.map((m) => ({
    id: m.id,
    name: m.name,
    avatar_color: m.avatar_color,
    completed_week: m.count,
    minutes_week: m.minutes,
  }));

  const monthByUser = monthLoads.map((m) => ({
    id: m.id,
    name: m.name,
    avatar_color: m.avatar_color,
    completed_month: m.count,
    minutes_month: m.minutes,
  }));

  const uncheckedShopping = (
    db.prepare('SELECT COUNT(*) as c FROM shopping_items WHERE checked = 0').get() as { c: number }
  ).c;

  const lowStockCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM stock_items WHERE status IN ('low', 'out')")
      .get() as { c: number }
  ).c;

  const activeDeadlines = db
    .prepare(
      'SELECT id, title, category, due_date, remind_days_before, provider FROM home_deadlines WHERE completed = 0 ORDER BY due_date ASC'
    )
    .all() as Array<{
      id: number;
      title: string;
      category: string;
      due_date: string;
      remind_days_before: number;
      provider: string;
    }>;

  const upcomingDeadlines = activeDeadlines
    .map((d) => ({ ...d, days_until_due: diffDays(d.due_date, today) }))
    .filter((d) => d.days_until_due <= d.remind_days_before);

  res.json({
    today,
    globalScore,
    totalTasks: total,
    overdueCount,
    dueTodayCount,
    dueSoonCount,
    okCount,
    overdueMinutes,
    uncheckedShopping,
    lowStockCount,
    upcomingDeadlinesCount: upcomingDeadlines.length,
    upcomingDeadlines: upcomingDeadlines.slice(0, 4),
    recentLogs,
    weekByUser,
    monthByUser,
    fairness,
  });
});

// Full history, fairness balance & per-task turn table
router.get('/history', (req, res) => {
  const today = getTodayDateStr();
  const daysParam = typeof req.query.days === 'string' ? req.query.days : '30';
  const userIdFilter =
    typeof req.query.user_id === 'string' && req.query.user_id !== 'all'
      ? Number(req.query.user_id)
      : null;
  const roomIdFilter =
    typeof req.query.room_id === 'string' && req.query.room_id !== 'all'
      ? req.query.room_id
      : null;

  let sinceIso: string | null = null;
  if (daysParam !== 'all') {
    const d = Math.max(1, parseInt(daysParam, 10) || 30);
    sinceIso = `${addDays(today, -(d - 1))}T00:00:00.000Z`;
  }

  // Overall fairness stats for the selected period (unfiltered by member so comparison stays accurate)
  const periodLoads = getMemberLoads(sinceIso);
  const fairness = computeFairnessSummary(periodLoads);

  // Filtered chronological logs
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (sinceIso) {
    clauses.push('l.completed_at >= ?');
    params.push(sinceIso);
  }
  if (userIdFilter) {
    clauses.push('l.user_id = ?');
    params.push(userIdFilter);
  }
  if (roomIdFilter) {
    clauses.push('t.room_id = ?');
    params.push(roomIdFilter);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

  const logs = db
    .prepare(`
      SELECT
        l.id, l.task_id, t.title AS task_title, t.room_id, r.name AS room_name,
        t.estimated_minutes, l.user_id, l.user_name, u.avatar_color, l.completed_at, l.note
      FROM task_logs l
      JOIN tasks t ON t.id = l.task_id
      JOIN rooms r ON r.id = t.room_id
      LEFT JOIN users u ON u.id = l.user_id
      ${where}
      ORDER BY l.completed_at DESC
      LIMIT 300
    `)
    .all(...params);

  // Per-task alternating turn breakdown across all active tasks
  const monthAgo = `${addDays(today, -29)}T00:00:00.000Z`;
  const loads30d = getMemberLoads(monthAgo);

  const allTaskRows = db
    .prepare(`${BASE_TASK_SELECT} WHERE t.active = 1 ORDER BY r.sort_order ASC, t.next_due_at ASC`)
    .all() as TaskJoinRow[];

  const logCountsRaw = db
    .prepare(`
      SELECT task_id, user_id, COUNT(*) as cnt
      FROM task_logs
      WHERE user_id IS NOT NULL
      GROUP BY task_id, user_id
    `)
    .all() as Array<{ task_id: number; user_id: number; cnt: number }>;

  const countMap = new Map<number, Record<number, number>>();
  for (const row of logCountsRaw) {
    const entry = countMap.get(row.task_id) || {};
    entry[row.user_id] = row.cnt;
    countMap.set(row.task_id, entry);
  }

  const taskTurns = allTaskRows.map((t) => {
    const suggestion = getNextTurnSuggestion(t, loads30d);
    const countsByUser = countMap.get(t.id) || {};
    const totalCompletions = Object.values(countsByUser).reduce((a, b) => a + b, 0);
    return {
      task_id: t.id,
      title: t.title,
      room_id: t.room_id,
      room_name: t.room_name,
      room_icon: t.room_icon,
      estimated_minutes: t.estimated_minutes,
      next_due_at: t.next_due_at,
      days_until_due: diffDays(t.next_due_at, today),
      last_done_at: t.last_done_at,
      last_done_by: t.last_done_by,
      last_done_by_name: t.last_done_by_name,
      assigned_to: t.assigned_to,
      assigned_name: t.assigned_name,
      total_completions: totalCompletions,
      counts_by_user: countsByUser,
      ...suggestion,
    };
  });

  res.json({
    period: daysParam,
    fairness,
    logs,
    taskTurns,
  });
});

// Edit a history log (e.g., fix who actually did it or add/edit note)
const updateLogSchema = z.object({
  user_id: z.number().int().positive().optional(),
  note: z.string().trim().max(300).optional(),
});

router.patch('/logs/:logId', (req, res) => {
  const logId = Number(req.params.logId);
  const existing = db.prepare('SELECT * FROM task_logs WHERE id = ?').get(logId) as
    | { id: number; task_id: number; user_id: number | null; user_name: string; note: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Entrée d’historique introuvable' });
    return;
  }

  const parsed = updateLogSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides' });
    return;
  }

  let nextUserId = existing.user_id;
  let nextUserName = existing.user_name;
  if (parsed.data.user_id !== undefined) {
    const u = db
      .prepare('SELECT id, name FROM users WHERE id = ?')
      .get(parsed.data.user_id) as { id: number; name: string } | undefined;
    if (!u) {
      res.status(404).json({ error: 'Membre introuvable' });
      return;
    }
    nextUserId = u.id;
    nextUserName = u.name;
  }

  const nextNote = parsed.data.note !== undefined ? parsed.data.note : existing.note;

  const tx = db.transaction(() => {
    db.prepare('UPDATE task_logs SET user_id = ?, user_name = ?, note = ? WHERE id = ?').run(
      nextUserId,
      nextUserName,
      nextNote,
      logId
    );

    // Sync task.last_done_by if this log is the latest one for the task
    const latest = db
      .prepare(
        'SELECT id, user_id, completed_at FROM task_logs WHERE task_id = ? ORDER BY completed_at DESC LIMIT 1'
      )
      .get(existing.task_id) as { id: number; user_id: number | null; completed_at: string } | undefined;
    if (latest && latest.id === logId) {
      db.prepare('UPDATE tasks SET last_done_by = ?, last_done_at = ? WHERE id = ?').run(
        latest.user_id,
        latest.completed_at,
        existing.task_id
      );
    }
  });
  tx();

  res.json({ ok: true });
});

// Delete a mistaken log entry and safely restore task state
router.delete('/logs/:logId', (req, res) => {
  const logId = Number(req.params.logId);
  const existing = db.prepare('SELECT id, task_id FROM task_logs WHERE id = ?').get(logId) as
    | { id: number; task_id: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Entrée d’historique introuvable' });
    return;
  }

  const tx = db.transaction(() => {
    const latestBefore = db
      .prepare('SELECT id FROM task_logs WHERE task_id = ? ORDER BY completed_at DESC, id DESC LIMIT 1')
      .get(existing.task_id) as { id: number } | undefined;
    const wasLatest = latestBefore?.id === logId;

    db.prepare('DELETE FROM task_logs WHERE id = ?').run(logId);
    if (!wasLatest) return; // Deleting a historical older log should not clobber current due date/snooze

    const taskRow = db
      .prepare('SELECT interval_days FROM tasks WHERE id = ?')
      .get(existing.task_id) as { interval_days: number } | undefined;
    const prev = db
      .prepare(
        'SELECT user_id, completed_at FROM task_logs WHERE task_id = ? ORDER BY completed_at DESC, id DESC LIMIT 1'
      )
      .get(existing.task_id) as { user_id: number | null; completed_at: string } | undefined;

    const today = getTodayDateStr();
    const restoreActiveSql = taskRow && taskRow.interval_days === 0 ? ', active = 1' : '';

    if (prev) {
      const prevLocalDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(
        new Date(prev.completed_at)
      );
      if (taskRow && taskRow.interval_days > 0) {
        const nextDue = addDays(prevLocalDate, taskRow.interval_days);
        db.prepare(
          `UPDATE tasks SET last_done_by = ?, last_done_at = ?, next_due_at = ?${restoreActiveSql} WHERE id = ?`
        ).run(prev.user_id, prev.completed_at, nextDue, existing.task_id);
      } else {
        db.prepare(
          `UPDATE tasks SET last_done_by = ?, last_done_at = ?, next_due_at = ?${restoreActiveSql} WHERE id = ?`
        ).run(prev.user_id, prev.completed_at, today, existing.task_id);
      }
    } else {
      db.prepare(
        `UPDATE tasks SET last_done_by = NULL, last_done_at = NULL, next_due_at = ?${restoreActiveSql} WHERE id = ?`
      ).run(today, existing.task_id);
    }
  });
  tx();

  res.json({ ok: true });
});

const taskBodySchema = z.object({
  room_id: z.string().min(1),
  title: z.string().trim().min(1, 'Le titre est requis').max(140),
  description: z.string().trim().max(500).optional().default(''),
  category: z.enum(['menage', 'entretien', 'plantes', 'linge', 'poubelles']).optional().default('menage'),
  interval_days: z.number().int().min(0).max(730),
  next_due_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  assigned_to: z.number().int().positive().nullable().optional(),
  estimated_minutes: z.number().int().min(1).max(360).optional().default(10),
  priority: z.enum(['low', 'normal', 'high']).optional().default('normal'),
  email_reminder_enabled: z.boolean().optional().default(true),
  reminder_grace_days: z.number().int().min(0).max(90).nullable().optional(),
});

router.post('/', (req, res) => {
  const parsed = taskBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
    return;
  }

  const d = parsed.data;
  const roomExists = db.prepare('SELECT id FROM rooms WHERE id = ?').get(d.room_id);
  if (!roomExists) {
    res.status(400).json({ error: 'Pièce introuvable' });
    return;
  }
  if (d.assigned_to) {
    const userExists = db.prepare('SELECT id FROM users WHERE id = ?').get(d.assigned_to);
    if (!userExists) {
      res.status(400).json({ error: 'Membre assigné introuvable' });
      return;
    }
  }

  const today = getTodayDateStr();
  const nextDue = d.next_due_at || (d.interval_days > 0 ? addDays(today, d.interval_days) : today);
  const nowIso = new Date().toISOString();

  const info = db
    .prepare(`
      INSERT INTO tasks (
        room_id, title, description, category, interval_days,
        next_due_at, assigned_to, estimated_minutes, priority,
        email_reminder_enabled, reminder_grace_days, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `)
    .run(
      d.room_id,
      d.title,
      d.description,
      d.category,
      d.interval_days,
      nextDue,
      d.assigned_to ?? null,
      d.estimated_minutes,
      d.priority,
      d.email_reminder_enabled ? 1 : 0,
      d.reminder_grace_days ?? null,
      nowIso,
      nowIso
    );

  const loads30d = getMemberLoads(`${addDays(today, -29)}T00:00:00.000Z`);
  const created = db
    .prepare(`${BASE_TASK_SELECT} WHERE t.id = ?`)
    .get(info.lastInsertRowid) as TaskJoinRow;
  res.status(201).json({ task: hydrateTask(created, today, loads30d) });
});

router.patch('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Tâche introuvable' });
    return;
  }

  const parsed = taskBodySchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides' });
    return;
  }

  const d = parsed.data;
  if (d.room_id) {
    const roomExists = db.prepare('SELECT id FROM rooms WHERE id = ?').get(d.room_id);
    if (!roomExists) {
      res.status(400).json({ error: 'Pièce introuvable' });
      return;
    }
  }
  if (d.assigned_to) {
    const userExists = db.prepare('SELECT id FROM users WHERE id = ?').get(d.assigned_to);
    if (!userExists) {
      res.status(400).json({ error: 'Membre assigné introuvable' });
      return;
    }
  }
  const nowIso = new Date().toISOString();

  db.prepare(`
    UPDATE tasks SET
      room_id = ?,
      title = ?,
      description = ?,
      category = ?,
      interval_days = ?,
      next_due_at = ?,
      assigned_to = ?,
      estimated_minutes = ?,
      priority = ?,
      email_reminder_enabled = ?,
      reminder_grace_days = ?,
      updated_at = ?
    WHERE id = ?
  `).run(
    d.room_id ?? existing.room_id,
    d.title ?? existing.title,
    d.description !== undefined ? d.description : existing.description,
    d.category ?? existing.category,
    d.interval_days !== undefined ? d.interval_days : existing.interval_days,
    d.next_due_at ?? existing.next_due_at,
    d.assigned_to !== undefined ? d.assigned_to : existing.assigned_to,
    d.estimated_minutes !== undefined ? d.estimated_minutes : existing.estimated_minutes,
    d.priority ?? existing.priority,
    d.email_reminder_enabled !== undefined
      ? d.email_reminder_enabled
        ? 1
        : 0
      : existing.email_reminder_enabled,
    d.reminder_grace_days !== undefined ? d.reminder_grace_days : existing.reminder_grace_days,
    nowIso,
    id
  );

  const today = getTodayDateStr();
  const loads30d = getMemberLoads(`${addDays(today, -29)}T00:00:00.000Z`);
  const updated = db.prepare(`${BASE_TASK_SELECT} WHERE t.id = ?`).get(id) as TaskJoinRow;
  res.json({ task: hydrateTask(updated, today, loads30d) });
});

const completeSchema = z.object({
  done_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  note: z.string().trim().max(300).optional().default(''),
  user_id: z.number().int().positive().optional(),
});

router.post('/:id/complete', (req, res) => {
  const id = Number(req.params.id);
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as
    | { id: number; interval_days: number }
    | undefined;
  if (!task) {
    res.status(404).json({ error: 'Tâche introuvable' });
    return;
  }

  const parsed = completeSchema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Données invalides' });
    return;
  }

  const today = getTodayDateStr();
  const doneDate = parsed.data.done_date || today;
  const nowIso = new Date().toISOString();
  const completedAtIso = doneDate === today ? nowIso : `${doneDate}T12:00:00.000Z`;

  // Allow crediting either logged-in user or partner
  let actorId = req.user!.id;
  let actorName = req.user!.name;
  if (parsed.data.user_id && parsed.data.user_id !== actorId) {
    const other = db
      .prepare('SELECT id, name FROM users WHERE id = ?')
      .get(parsed.data.user_id) as { id: number; name: string } | undefined;
    if (other) {
      actorId = other.id;
      actorName = other.name;
    }
  }

  let logId = 0;
  const tx = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO task_logs (task_id, user_id, user_name, completed_at, note)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, actorId, actorName, completedAtIso, parsed.data.note);
    logId = Number(info.lastInsertRowid);

    if (task.interval_days > 0) {
      const nextDue = addDays(doneDate, task.interval_days);
      db.prepare(`
        UPDATE tasks
        SET last_done_at = ?, last_done_by = ?, next_due_at = ?, last_reminded_at = NULL, updated_at = ?
        WHERE id = ?
      `).run(completedAtIso, actorId, nextDue, nowIso, id);
    } else {
      db.prepare(`
        UPDATE tasks
        SET last_done_at = ?, last_done_by = ?, active = 0, last_reminded_at = NULL, updated_at = ?
        WHERE id = ?
      `).run(completedAtIso, actorId, nowIso, id);
    }
  });
  tx();

  const loads30d = getMemberLoads(`${addDays(today, -29)}T00:00:00.000Z`);
  const updated = db.prepare(`${BASE_TASK_SELECT} WHERE t.id = ?`).get(id) as TaskJoinRow;
  res.json({ task: hydrateTask(updated, today, loads30d), logId });
});

router.post('/:id/snooze', (req, res) => {
  const id = Number(req.params.id);
  const days = Math.min(60, Math.max(1, Number(req.body?.days) || 2));
  const task = db.prepare('SELECT id, next_due_at FROM tasks WHERE id = ?').get(id) as
    | { id: number; next_due_at: string }
    | undefined;
  if (!task) {
    res.status(404).json({ error: 'Tâche introuvable' });
    return;
  }

  const today = getTodayDateStr();
  const baseDate = diffDays(task.next_due_at, today) < 0 ? today : task.next_due_at;
  const newDue = addDays(baseDate, days);

  db.prepare('UPDATE tasks SET next_due_at = ?, updated_at = ? WHERE id = ?').run(
    newDue,
    new Date().toISOString(),
    id
  );

  const loads30d = getMemberLoads(`${addDays(today, -29)}T00:00:00.000Z`);
  const updated = db.prepare(`${BASE_TASK_SELECT} WHERE t.id = ?`).get(id) as TaskJoinRow;
  res.json({ task: hydrateTask(updated, today, loads30d) });
});

router.get('/:id/logs', (req, res) => {
  const id = Number(req.params.id);
  const logs = db
    .prepare(`
      SELECT l.id, l.task_id, l.user_id, l.user_name, u.avatar_color, l.completed_at, l.note
      FROM task_logs l
      LEFT JOIN users u ON u.id = l.user_id
      WHERE l.task_id = ?
      ORDER BY l.completed_at DESC
      LIMIT 30
    `)
    .all(id);
  res.json({ logs });
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Tâche introuvable' });
    return;
  }
  res.json({ ok: true });
});

export default router;
