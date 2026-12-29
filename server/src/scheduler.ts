import cron from 'node-cron';
import nodemailer from 'nodemailer';
import { db, getAllSettings, setSetting } from './db.js';
import { addDays, diffDays, formatFrenchDate, getLocalTimeParts, getTodayDateStr } from './utils/dates.js';
import { runScheduledEnergySync } from './services/energyService.js';

export interface ReminderCandidate {
  id: number;
  title: string;
  description: string;
  room_id: string;
  room_name: string;
  next_due_at: string;
  interval_days: number;
  estimated_minutes: number;
  priority: string;
  assigned_to: number | null;
  assigned_name: string | null;
  days_overdue: number;
  grace_days: number;
  last_reminded_at: string | null;
  in_cooldown: boolean;
}

interface StockAlert {
  id: number;
  name: string;
  category: string;
  status: string;
  current_quantity: number;
  unit: string;
}

interface ShoppingPreviewItem {
  name: string;
  quantity: string;
  category: string;
  list_name: string;
}

interface MenuPreviewItem {
  title: string;
  emoji: string;
  menu_servings: number;
  day_label: string;
  prep_minutes: number;
  cook_minutes: number;
}

interface TomorrowTaskItem {
  title: string;
  room_name: string;
  estimated_minutes: number;
}

interface EnergySnapshot {
  lastDate: string | null;
  lastDayKwh: number | null;
  avg7dKwh: number | null;
  tempoToday: 'BLUE' | 'WHITE' | 'RED' | null;
  tempoTomorrow: 'BLUE' | 'WHITE' | 'RED' | null;
}

interface GlobalHouseholdSnapshot {
  today: string;
  globalScore: number;
  tomorrowTasks: TomorrowTaskItem[];
  shoppingTotal: number;
  shoppingItems: ShoppingPreviewItem[];
  menuRecipes: MenuPreviewItem[];
  energy: EnergySnapshot | null;
}

interface RecipientUser {
  id: number;
  name: string;
  email: string;
}

export interface DeadlineReminderCandidate {
  id: number;
  title: string;
  category: string;
  due_date: string;
  provider: string;
  days_until_due: number;
  remind_days_before: number;
  in_cooldown: boolean;
}

export function getDeadlineReminderCandidates(
  ignoreCooldown = false
): DeadlineReminderCandidate[] {
  const today = getTodayDateStr();
  const rows = db
    .prepare(`
      SELECT id, title, category, due_date, provider, remind_days_before, last_reminded_at
      FROM home_deadlines
      WHERE completed = 0 AND email_reminder_enabled = 1
      ORDER BY due_date ASC
    `)
    .all() as Array<{
      id: number;
      title: string;
      category: string;
      due_date: string;
      provider: string;
      remind_days_before: number;
      last_reminded_at: string | null;
    }>;

  const list: DeadlineReminderCandidate[] = [];
  for (const r of rows) {
    const daysUntil = diffDays(r.due_date, today);
    if (daysUntil > r.remind_days_before) continue;

    let inCooldown = false;
    if (r.last_reminded_at) {
      const daysSince = -diffDays(r.last_reminded_at.slice(0, 10), today);
      const cooldown = daysUntil <= 3 ? 2 : 7;
      if (daysSince < cooldown) inCooldown = true;
    }
    if (inCooldown && !ignoreCooldown) continue;

    list.push({
      id: r.id,
      title: r.title,
      category: r.category,
      due_date: r.due_date,
      provider: r.provider,
      days_until_due: daysUntil,
      remind_days_before: r.remind_days_before,
      in_cooldown: inCooldown,
    });
  }
  return list;
}

export function getReminderCandidates(ignoreCooldown = false): ReminderCandidate[] {
  const settings = getAllSettings();
  const today = getTodayDateStr();
  const defaultGrace = Math.max(0, parseInt(settings.default_grace_days || '0', 10) || 0);
  const cooldownDays = Math.max(1, parseInt(settings.reminder_cooldown_days || '1', 10) || 1);

  const rows = db
    .prepare(`
      SELECT
        t.id, t.title, t.description, t.room_id, r.name AS room_name,
        t.next_due_at, t.interval_days, t.estimated_minutes, t.priority,
        t.assigned_to, u.name AS assigned_name,
        t.reminder_grace_days, t.last_reminded_at
      FROM tasks t
      JOIN rooms r ON r.id = t.room_id
      LEFT JOIN users u ON u.id = t.assigned_to
      WHERE t.active = 1 AND t.email_reminder_enabled = 1
      ORDER BY t.next_due_at ASC, r.sort_order ASC
    `)
    .all() as Array<{
      id: number;
      title: string;
      description: string;
      room_id: string;
      room_name: string;
      next_due_at: string;
      interval_days: number;
      estimated_minutes: number;
      priority: string;
      assigned_to: number | null;
      assigned_name: string | null;
      reminder_grace_days: number | null;
      last_reminded_at: string | null;
    }>;

  const candidates: ReminderCandidate[] = [];

  for (const row of rows) {
    const daysOverdue = -diffDays(row.next_due_at, today);
    const grace = row.reminder_grace_days !== null ? row.reminder_grace_days : defaultGrace;
    if (daysOverdue < grace) continue;

    let inCooldown = false;
    if (row.last_reminded_at) {
      const remindedDate = row.last_reminded_at.slice(0, 10);
      const daysSince = -diffDays(remindedDate, today);
      if (daysSince < cooldownDays) {
        inCooldown = true;
      }
    }

    if (inCooldown && !ignoreCooldown) continue;

    candidates.push({
      id: row.id,
      title: row.title,
      description: row.description,
      room_id: row.room_id,
      room_name: row.room_name,
      next_due_at: row.next_due_at,
      interval_days: row.interval_days,
      estimated_minutes: row.estimated_minutes,
      priority: row.priority,
      assigned_to: row.assigned_to,
      assigned_name: row.assigned_name,
      days_overdue: daysOverdue,
      grace_days: grace,
      last_reminded_at: row.last_reminded_at,
      in_cooldown: inCooldown,
    });
  }

  return candidates;
}

function collectGlobalSnapshot(): GlobalHouseholdSnapshot {
  const today = getTodayDateStr();
  const tomorrow = addDays(today, 1);

  // Global cleanliness score (100% when nothing overdue or due today)
  const activeTasks = db
    .prepare('SELECT next_due_at FROM tasks WHERE active = 1')
    .all() as Array<{ next_due_at: string }>;
  let overdue = 0;
  let dueToday = 0;
  let ok = 0;
  for (const t of activeTasks) {
    const d = diffDays(t.next_due_at, today);
    if (d < 0) overdue++;
    else if (d === 0) dueToday++;
    else ok++;
  }
  const total = activeTasks.length;
  const globalScore =
    total === 0 ? 100 : Math.max(0, Math.round(((ok + dueToday * 0.5) / total) * 100));

  // Tomorrow preview tasks
  const tomorrowTasks = db
    .prepare(`
      SELECT t.title, r.name AS room_name, t.estimated_minutes
      FROM tasks t
      JOIN rooms r ON r.id = t.room_id
      WHERE t.active = 1 AND t.next_due_at = ?
      ORDER BY r.sort_order ASC, t.title ASC
      LIMIT 8
    `)
    .all(tomorrow) as TomorrowTaskItem[];

  // Pending shopping items
  const shoppingTotal = (
    db.prepare('SELECT COUNT(*) as c FROM shopping_items WHERE checked = 0').get() as { c: number }
  ).c;
  const shoppingItems = db
    .prepare(`
      SELECT i.name, i.quantity, i.category, l.name AS list_name
      FROM shopping_items i
      JOIN shopping_lists l ON l.id = i.list_id
      WHERE i.checked = 0
      ORDER BY l.sort_order ASC, i.category ASC, i.name ASC
      LIMIT 12
    `)
    .all() as ShoppingPreviewItem[];

  // Recipes currently in weekly menu (supports multiple occurrences with different servings)
  const menuRecipes = db
    .prepare(`
      SELECT r.title, r.emoji, me.servings AS menu_servings, me.day_label, r.prep_minutes, r.cook_minutes
      FROM menu_entries me
      JOIN recipes r ON r.id = me.recipe_id
      ORDER BY me.id ASC
      LIMIT 12
    `)
    .all() as MenuPreviewItem[];

  // Optional Energy + Tempo snapshot
  let energy: EnergySnapshot | null = null;
  try {
    const lastDaily = db
      .prepare('SELECT date, kwh FROM energy_daily ORDER BY date DESC LIMIT 7')
      .all() as Array<{ date: string; kwh: number }>;
    const tempoTodayRow = db
      .prepare('SELECT color FROM energy_tempo_days WHERE date = ?')
      .get(today) as { color: 'BLUE' | 'WHITE' | 'RED' } | undefined;
    const tempoTomorrowRow = db
      .prepare('SELECT color FROM energy_tempo_days WHERE date = ?')
      .get(tomorrow) as { color: 'BLUE' | 'WHITE' | 'RED' } | undefined;

    if (lastDaily.length > 0 || tempoTodayRow || tempoTomorrowRow) {
      const avg7d =
        lastDaily.length > 0
          ? Number(
              (lastDaily.reduce((acc, r) => acc + r.kwh, 0) / lastDaily.length).toFixed(1)
            )
          : null;
      energy = {
        lastDate: lastDaily[0]?.date ?? null,
        lastDayKwh: lastDaily[0] ? Number(lastDaily[0].kwh.toFixed(1)) : null,
        avg7dKwh: avg7d,
        tempoToday: tempoTodayRow?.color ?? null,
        tempoTomorrow: tempoTomorrowRow?.color ?? null,
      };
    }
  } catch {
    energy = null;
  }

  return {
    today,
    globalScore,
    tomorrowTasks,
    shoppingTotal,
    shoppingItems,
    menuRecipes,
    energy,
  };
}

export function createTransporter(settings: Record<string, string>) {
  const host = (settings.smtp_host || '').trim();
  const port = parseInt(settings.smtp_port || '587', 10) || 587;
  const secure = settings.smtp_secure === 'true' || port === 465;
  const user = (settings.smtp_user || '').trim();
  const pass = settings.smtp_pass || '';

  if (!host) {
    throw new Error('Serveur SMTP non configuré (smtp_host manquant).');
  }

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: user ? { user, pass } : undefined,
    connectionTimeout: 12000,
    greetingTimeout: 12000,
  });
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatStockQty(qty: number, unit: string): string {
  const n = Number.isInteger(qty) ? String(qty) : String(Number(qty.toFixed(1))).replace('.', ',');
  return unit ? `${n} ${unit}` : n;
}

function tempoBadgeHtml(label: string, color: 'BLUE' | 'WHITE' | 'RED'): string {
  const styles =
    color === 'RED'
      ? 'background:#FDECEC;color:#B93838;border:1px solid #F5C2C2;'
      : color === 'WHITE'
        ? 'background:#F6F5F3;color:#4C554F;border:1px solid #DDD6CC;'
        : 'background:#EBF4FF;color:#1E5288;border:1px solid #C2DBF8;';
  const name = color === 'RED' ? 'ROUGE' : color === 'WHITE' ? 'BLANC' : 'BLEU';
  return `<span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;${styles}">${escapeHtml(label)} : ${name}</span>`;
}

function buildReminderHtml(params: {
  householdName: string;
  recipientGreeting: string;
  tasks: ReminderCandidate[];
  deadlines: DeadlineReminderCandidate[];
  lowStocks: StockAlert[];
  snapshot: GlobalHouseholdSnapshot;
  appUrl: string;
}): { subject: string; html: string; text: string } {
  const { householdName, recipientGreeting, tasks, deadlines, lowStocks, snapshot, appUrl } = params;
  const baseUrl = appUrl.replace(/\/$/, '');
  const overdueCount = tasks.filter((t) => t.days_overdue > 0).length;
  const todayCount = tasks.filter((t) => t.days_overdue === 0).length;
  const totalMinutes = tasks.reduce((acc, t) => acc + (t.estimated_minutes || 0), 0);

  // Build concise, informative subject line
  const subjectParts: string[] = [];
  if (overdueCount > 0) subjectParts.push(`${overdueCount} en retard`);
  if (todayCount > 0) subjectParts.push(`${todayCount} aujourd’hui`);
  if (subjectParts.length === 0) subjectParts.push(`Appart ${snapshot.globalScore}%`);
  if (snapshot.shoppingTotal > 0) subjectParts.push(`${snapshot.shoppingTotal} courses`);
  if (deadlines.length > 0)
    subjectParts.push(`${deadlines.length} échéance${deadlines.length > 1 ? 's' : ''}`);
  if (snapshot.energy?.tempoToday === 'RED') subjectParts.push('⚠️ Tempo ROUGE');

  const subject = `[${householdName}] Récap du jour — ${subjectParts.join(' · ')}`;

  const textLines: string[] = [
    `${recipientGreeting},`,
    `Récapitulatif global du ${formatFrenchDate(snapshot.today)} — État de l’appart : ${snapshot.globalScore}%`,
    '',
  ];

  // ---- 1. Tasks block ----
  let tasksBlockHtml = '';
  if (tasks.length === 0) {
    textLines.push('✓ Aucune tâche ménagère en retard ni prévue aujourd’hui !', '');
    tasksBlockHtml = `
      <div style="margin-bottom:20px;padding:16px 18px;background:#EEF5F1;border:1px solid #C6DFD1;border-radius:12px;color:#24533E;font-size:14px;">
        <strong>✨ Appartement nickel aujourd’hui !</strong> Aucune tâche ménagère en retard ni due ce jour.
      </div>`;
  } else {
    const byRoom = new Map<string, ReminderCandidate[]>();
    for (const t of tasks) {
      const list = byRoom.get(t.room_name) || [];
      list.push(t);
      byRoom.set(t.room_name, list);
    }

    textLines.push(`=== Tâches du jour & en retard (${tasks.length}, ~${totalMinutes} min) ===`);
    let roomsHtml = '';
    for (const [roomName, roomTasks] of byRoom.entries()) {
      textLines.push(`[${roomName}]`);
      const rowsHtml = roomTasks
        .map((t) => {
          const badgeBg = t.days_overdue > 0 ? '#FDECEC' : '#FEF5E7';
          const badgeColor = t.days_overdue > 0 ? '#B93838' : '#A66A15';
          const delayLabel =
            t.days_overdue > 0 ? `Retard ${t.days_overdue} j` : 'Aujourd’hui';
          const assigneeText = t.assigned_name ? ` · ${escapeHtml(t.assigned_name)}` : '';
          textLines.push(`- ${t.title} (${delayLabel}, ~${t.estimated_minutes} min)`);
          return `
            <tr>
              <td style="padding:11px 14px;border-bottom:1px solid #EFEAE3;">
                <div style="font-weight:600;color:#1F2421;font-size:14px;">${escapeHtml(t.title)}</div>
                ${
                  t.description
                    ? `<div style="color:#656D67;font-size:12px;line-height:1.4;margin-top:2px;">${escapeHtml(t.description)}</div>`
                    : ''
                }
                <div style="font-size:11px;color:#7A827C;margin-top:3px;">~${t.estimated_minutes} min${assigneeText}</div>
              </td>
              <td style="padding:11px 14px;border-bottom:1px solid #EFEAE3;text-align:right;vertical-align:top;white-space:nowrap;">
                <span style="display:inline-block;padding:4px 9px;border-radius:999px;background:${badgeBg};color:${badgeColor};font-size:11px;font-weight:700;">
                  ${delayLabel}
                </span>
              </td>
            </tr>`;
        })
        .join('');

      roomsHtml += `
        <div style="margin-bottom:12px;">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#3D7A5E;margin-bottom:6px;">
            ${escapeHtml(roomName)}
          </div>
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border:1px solid #EAE4DC;border-radius:12px;overflow:hidden;border-collapse:separate;">
            ${rowsHtml}
          </table>
        </div>`;
    }
    textLines.push('');

    tasksBlockHtml = `
      <div style="margin-bottom:20px;">
        <div style="font-size:14px;font-weight:700;color:#1F2421;margin-bottom:10px;">
          🧹 Tâches du jour &amp; en retard (${tasks.length} · ~${totalMinutes} min)
        </div>
        ${roomsHtml}
      </div>`;
  }

  // ---- Tomorrow preview ----
  let tomorrowHtml = '';
  if (snapshot.tomorrowTasks.length > 0) {
    textLines.push('=== À prévoir demain ===');
    const items = snapshot.tomorrowTasks
      .map((t) => {
        textLines.push(`- ${t.title} (${t.room_name})`);
        return `<li style="margin:3px 0;"><strong>${escapeHtml(t.title)}</strong> <span style="color:#7A827C;">(${escapeHtml(t.room_name)} · ~${t.estimated_minutes} min)</span></li>`;
      })
      .join('');
    textLines.push('');
    tomorrowHtml = `
      <div style="margin-bottom:20px;padding:13px 16px;background:#FFFFFF;border:1px solid #EAE4DC;border-radius:12px;">
        <div style="font-size:12px;font-weight:700;color:#5D6660;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:6px;">
          📅 À prévoir demain (${snapshot.tomorrowTasks.length})
        </div>
        <ul style="margin:0;padding-left:18px;font-size:13px;color:#2E3530;">${items}</ul>
      </div>`;
  }

  // ---- 2. Weekly Menu ----
  let menuHtml = '';
  if (snapshot.menuRecipes.length > 0) {
    textLines.push('=== Menu de la semaine ===');
    const rows = snapshot.menuRecipes
      .map((r) => {
        const dayPrefix = r.day_label ? `[${r.day_label}] ` : '';
        textLines.push(`- ${dayPrefix}${r.title} (${r.menu_servings} pers.)`);
        const dayBadge = r.day_label
          ? `<span style="display:inline-block;margin-right:6px;padding:1px 7px;border-radius:999px;background:#EEF5F1;color:#2C6B4F;font-size:11px;font-weight:700;">${escapeHtml(r.day_label)}</span>`
          : '';
        return `<div style="padding:6px 0;border-bottom:1px solid #F4F0EA;font-size:13px;color:#1F2421;">${dayBadge}${escapeHtml(r.emoji)} <strong>${escapeHtml(r.title)}</strong> <span style="color:#7A827C;font-size:12px;">· ${r.menu_servings} pers. · ${r.prep_minutes + r.cook_minutes} min</span></div>`;
      })
      .join('');
    textLines.push('');
    menuHtml = `
      <div style="margin-bottom:20px;padding:15px 16px;background:#FFFFFF;border:1px solid #EAE4DC;border-radius:12px;">
        <div style="font-size:13px;font-weight:700;color:#1F2421;margin-bottom:6px;">
          🍽️ Menu prévu (${snapshot.menuRecipes.length} repas)
        </div>
        ${rows}
      </div>`;
  }

  // ---- 3. Shopping List ----
  let shoppingHtml = '';
  if (snapshot.shoppingTotal > 0) {
    textLines.push(`=== Courses à faire (${snapshot.shoppingTotal} articles) ===`);
    const chips = snapshot.shoppingItems
      .map((it) => {
        const label = it.quantity ? `${it.name} (${it.quantity})` : it.name;
        textLines.push(`- ${label}`);
        return `<span style="display:inline-block;margin:0 6px 6px 0;padding:5px 10px;border-radius:999px;font-size:12px;background:#FAF8F5;border:1px solid #EAE4DC;color:#1F2421;">${escapeHtml(label)}</span>`;
      })
      .join('');
    const extra =
      snapshot.shoppingTotal > snapshot.shoppingItems.length
        ? `<span style="display:inline-block;padding:5px 8px;font-size:12px;color:#6B746E;">+${snapshot.shoppingTotal - snapshot.shoppingItems.length} autres…</span>`
        : '';
    textLines.push('');
    shoppingHtml = `
      <div style="margin-bottom:20px;padding:15px 16px;background:#FFFFFF;border:1px solid #EAE4DC;border-radius:12px;">
        <div style="font-size:13px;font-weight:700;color:#1F2421;margin-bottom:10px;">
          🛒 Courses à faire (${snapshot.shoppingTotal} article${snapshot.shoppingTotal > 1 ? 's' : ''})
        </div>
        <div>${chips}${extra}</div>
      </div>`;
  }

  // ---- 4. Low / Out Stocks (with real quantities!) ----
  let stockHtml = '';
  if (lowStocks.length > 0) {
    textLines.push('=== Stocks à surveiller ===');
    const chips = lowStocks
      .map((s) => {
        const isOut = s.status === 'out';
        const qtyTxt = formatStockQty(s.current_quantity ?? 0, s.unit || '');
        textLines.push(`- ${s.name} : ${qtyTxt} (${isOut ? 'Épuisé' : 'Bientôt vide'})`);
        return `<span style="display:inline-block;margin:0 6px 6px 0;padding:5px 10px;border-radius:999px;font-size:12px;font-weight:600;background:${
          isOut ? '#FDECEC' : '#FEF5E7'
        };color:${isOut ? '#B93838' : '#A66A15'};">${escapeHtml(s.name)} · ${escapeHtml(qtyTxt)}</span>`;
      })
      .join('');
    textLines.push('');
    stockHtml = `
      <div style="margin-bottom:20px;padding:15px 16px;background:#FFFFFF;border:1px solid #EAE4DC;border-radius:12px;">
        <div style="font-size:13px;font-weight:700;color:#1F2421;margin-bottom:10px;">
          📦 Stocks bas ou épuisés (${lowStocks.length})
        </div>
        <div>${chips}</div>
      </div>`;
  }

  // ---- 5. Home Deadlines & Warranties ----
  let deadlinesHtml = '';
  if (deadlines.length > 0) {
    textLines.push('=== Échéances importantes & Garanties ===');
    const rows = deadlines
      .map((d) => {
        const badgeBg = d.days_until_due < 0 ? '#FDECEC' : '#FEF5E7';
        const badgeColor = d.days_until_due < 0 ? '#B93838' : '#A66A15';
        const label =
          d.days_until_due < 0
            ? `Dépassée de ${Math.abs(d.days_until_due)} j`
            : d.days_until_due === 0
              ? 'Aujourd’hui'
              : `Dans ${d.days_until_due} j`;
        textLines.push(`- ${d.title} (${formatFrenchDate(d.due_date)} — ${label})`);
        return `
          <tr>
            <td style="padding:10px 14px;border-bottom:1px solid #EFEAE3;">
              <div style="font-weight:600;color:#1F2421;font-size:13px;">${escapeHtml(d.title)}</div>
              <div style="font-size:11px;color:#7A827C;margin-top:2px;">
                ${escapeHtml(formatFrenchDate(d.due_date))}${d.provider ? ` · ${escapeHtml(d.provider)}` : ''}
              </div>
            </td>
            <td style="padding:10px 14px;border-bottom:1px solid #EFEAE3;text-align:right;white-space:nowrap;">
              <span style="display:inline-block;padding:4px 9px;border-radius:999px;background:${badgeBg};color:${badgeColor};font-size:11px;font-weight:700;">
                ${label}
              </span>
            </td>
          </tr>`;
      })
      .join('');
    textLines.push('');
    deadlinesHtml = `
      <div style="margin-bottom:20px;">
        <div style="font-size:13px;font-weight:700;color:#A66A15;margin-bottom:8px;">
          📋 Échéances maison &amp; Garanties
        </div>
        <table width="100%" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border:1px solid #F2DCBA;border-radius:12px;overflow:hidden;border-collapse:separate;">
          ${rows}
        </table>
      </div>`;
  }

  // ---- 6. Energy / Tempo snapshot ----
  let energyHtml = '';
  if (snapshot.energy) {
    const e = snapshot.energy;
    const parts: string[] = [];
    if (e.tempoToday) parts.push(tempoBadgeHtml('Tempo aujourd’hui', e.tempoToday));
    if (e.tempoTomorrow) parts.push(tempoBadgeHtml('Demain', e.tempoTomorrow));
    const statsParts: string[] = [];
    if (e.lastDayKwh !== null && e.lastDate) statsParts.push(`Dernier relevé (${e.lastDate}) : <strong>${e.lastDayKwh} kWh</strong>`);
    if (e.avg7dKwh !== null) statsParts.push(`Moy. 7 j : <strong>${e.avg7dKwh} kWh/j</strong>`);

    if (parts.length > 0 || statsParts.length > 0) {
      textLines.push('=== Suivi Énergie ===');
      if (e.tempoToday) textLines.push(`Tempo aujourd’hui : ${e.tempoToday}`);
      if (e.lastDayKwh !== null) textLines.push(`Dernier relevé : ${e.lastDayKwh} kWh (moy. 7j : ${e.avg7dKwh ?? '-'} kWh/j)`);
      textLines.push('');

      energyHtml = `
        <div style="margin-bottom:20px;padding:15px 16px;background:#FFFFFF;border:1px solid #EAE4DC;border-radius:12px;">
          <div style="font-size:13px;font-weight:700;color:#1F2421;margin-bottom:8px;">⚡ Point Énergie</div>
          ${parts.length > 0 ? `<div style="margin-bottom:8px;">${parts.join(' ')}</div>` : ''}
          ${statsParts.length > 0 ? `<div style="font-size:12px;color:#5D6660;">${statsParts.join(' · ')}</div>` : ''}
        </div>`;
    }
  }

  textLines.push(`Ouvrir Ben'Ménage : ${baseUrl}`);

  const html = `<!doctype html>
<html lang="fr">
  <body style="margin:0;padding:0;background:#FAF8F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1F2421;">
    <div style="max-width:600px;margin:0 auto;padding:24px 14px;">
      <div style="background:#3D7A5E;color:#FAF8F5;padding:22px 24px;border-radius:16px 16px 0 0;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.1em;opacity:0.85;">${escapeHtml(householdName)} · ${escapeHtml(formatFrenchDate(snapshot.today))}</div>
        <h1 style="margin:6px 0 0;font-size:21px;font-weight:700;">Récap global du jour</h1>
      </div>

      <div style="background:#FAF8F5;padding:20px;border:1px solid #EAE4DC;border-top:none;border-radius:0 0 16px 16px;">
        <p style="margin:0 0 16px;font-size:14px;color:#2E3530;">
          ${escapeHtml(recipientGreeting)}, voici le point complet sur la maison ce matin :
        </p>

        <!-- 4 Global KPI mini-cards -->
        <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:20px;border-collapse:separate;border-spacing:6px 0;">
          <tr>
            <td width="25%" style="background:#FFFFFF;border:1px solid #EAE4DC;border-radius:10px;padding:10px 8px;text-align:center;">
              <div style="font-size:10px;color:#7A827C;font-weight:600;text-transform:uppercase;">Appart</div>
              <div style="font-size:18px;font-weight:700;color:#3D7A5E;margin-top:2px;">${snapshot.globalScore}%</div>
            </td>
            <td width="25%" style="background:#FFFFFF;border:1px solid #EAE4DC;border-radius:10px;padding:10px 8px;text-align:center;">
              <div style="font-size:10px;color:#7A827C;font-weight:600;text-transform:uppercase;">Tâches</div>
              <div style="font-size:18px;font-weight:700;color:${tasks.length > 0 ? '#B93838' : '#3D7A5E'};margin-top:2px;">${tasks.length}</div>
            </td>
            <td width="25%" style="background:#FFFFFF;border:1px solid #EAE4DC;border-radius:10px;padding:10px 8px;text-align:center;">
              <div style="font-size:10px;color:#7A827C;font-weight:600;text-transform:uppercase;">Courses</div>
              <div style="font-size:18px;font-weight:700;color:#1F2421;margin-top:2px;">${snapshot.shoppingTotal}</div>
            </td>
            <td width="25%" style="background:#FFFFFF;border:1px solid #EAE4DC;border-radius:10px;padding:10px 8px;text-align:center;">
              <div style="font-size:10px;color:#7A827C;font-weight:600;text-transform:uppercase;">Stocks bas</div>
              <div style="font-size:18px;font-weight:700;color:${lowStocks.length > 0 ? '#A66A15' : '#3D7A5E'};margin-top:2px;">${lowStocks.length}</div>
            </td>
          </tr>
        </table>

        ${tasksBlockHtml}
        ${tomorrowHtml}
        ${menuHtml}
        ${shoppingHtml}
        ${stockHtml}
        ${deadlinesHtml}
        ${energyHtml}

        <!-- Direct deep-link shortcuts -->
        <div style="text-align:center;margin-top:22px;">
          <a href="${escapeHtml(baseUrl)}/#dashboard" style="display:inline-block;background:#3D7A5E;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:11px 22px;border-radius:10px;margin:4px;">
            Ouvrir Ben’Ménage
          </a>
        </div>
        <div style="text-align:center;margin-top:10px;font-size:12px;">
          <a href="${escapeHtml(baseUrl)}/#tasks" style="color:#3D7A5E;text-decoration:none;margin:0 8px;">Tâches</a> ·
          <a href="${escapeHtml(baseUrl)}/#shopping" style="color:#3D7A5E;text-decoration:none;margin:0 8px;">Courses</a> ·
          <a href="${escapeHtml(baseUrl)}/#stocks" style="color:#3D7A5E;text-decoration:none;margin:0 8px;">Stocks</a> ·
          <a href="${escapeHtml(baseUrl)}/#energy" style="color:#3D7A5E;text-decoration:none;margin:0 8px;">Énergie</a>
        </div>
        <p style="margin:20px 0 0;font-size:11px;color:#8B938D;text-align:center;">
          Récap quotidien automatique (1×/jour) configurable dans Réglages.
        </p>
      </div>
    </div>
  </body>
</html>`;

  return { subject, html, text: textLines.join('\n') };
}

let dispatchInFlight = false;

export async function runReminderDispatch(options?: {
  manual?: boolean;
  ignoreCooldown?: boolean;
}): Promise<{
  sent: boolean;
  emailsSent: number;
  taskCount: number;
  message: string;
}> {
  if (dispatchInFlight) {
    return {
      sent: false,
      emailsSent: 0,
      taskCount: 0,
      message: 'Un envoi de rappels est déjà en cours.',
    };
  }
  dispatchInFlight = true;
  try {
    return await runReminderDispatchInner(options);
  } finally {
    dispatchInFlight = false;
  }
}

async function runReminderDispatchInner(options?: {
  manual?: boolean;
  ignoreCooldown?: boolean;
}): Promise<{
  sent: boolean;
  emailsSent: number;
  taskCount: number;
  message: string;
}> {
  const settings = getAllSettings();
  const isDailyGlobal = settings.email_daily_global !== 'false';
  // In global daily recap mode, always include today's & overdue tasks cleanly (1x/day recap)
  const ignoreTaskCooldown = Boolean(options?.ignoreCooldown) || isDailyGlobal;
  const candidates = getReminderCandidates(ignoreTaskCooldown);
  const deadlineCandidates = getDeadlineReminderCandidates(Boolean(options?.ignoreCooldown) || isDailyGlobal);

  if (!isDailyGlobal && candidates.length === 0 && deadlineCandidates.length === 0) {
    return {
      sent: false,
      emailsSent: 0,
      taskCount: 0,
      message: 'Aucune tâche en retard ni échéance maison proche pour le moment.',
    };
  }

  const recipients = db
    .prepare('SELECT id, name, email FROM users WHERE receive_emails = 1')
    .all() as RecipientUser[];

  if (recipients.length === 0) {
    return {
      sent: false,
      emailsSent: 0,
      taskCount: candidates.length,
      message: 'Aucun utilisateur n’a activé la réception des emails.',
    };
  }

  const lowStocks: StockAlert[] =
    settings.email_include_low_stock !== 'false'
      ? (db
          .prepare(
            "SELECT id, name, category, status, current_quantity, unit FROM stock_items WHERE status IN ('low', 'out') ORDER BY status DESC, name ASC"
          )
          .all() as StockAlert[])
      : [];

  const snapshot = collectGlobalSnapshot();
  const transporter = createTransporter(settings);
  const from = settings.smtp_from || "Ben'Ménage <noreply@benmenage.local>";
  const householdName = settings.household_name || 'Chez Ben';
  const appUrl = settings.app_url || 'http://localhost:3000';
  const mode = settings.email_mode || 'shared_digest';

  const insertLog = db.prepare(`
    INSERT INTO email_logs (sent_at, recipients, subject, task_count, status, error)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const markReminded = db.prepare('UPDATE tasks SET last_reminded_at = ? WHERE id = ?');
  const markDeadlineReminded = db.prepare(
    'UPDATE home_deadlines SET last_reminded_at = ? WHERE id = ?'
  );

  const nowIso = new Date().toISOString();
  let emailsSent = 0;
  const remindedTaskIds = new Set<number>();
  const failedRecipients: string[] = [];
  let lastError: unknown = null;

  try {
    if (mode === 'per_user') {
      for (const user of recipients) {
        const userTasks = candidates.filter(
          (t) => t.assigned_to === null || t.assigned_to === user.id
        );
        if (!isDailyGlobal && userTasks.length === 0 && deadlineCandidates.length === 0) continue;

        const emailContent = buildReminderHtml({
          householdName,
          recipientGreeting: `Bonjour ${user.name}`,
          tasks: userTasks,
          deadlines: deadlineCandidates,
          lowStocks,
          snapshot,
          appUrl,
        });

        try {
          await transporter.sendMail({
            from,
            to: user.email,
            subject: emailContent.subject,
            html: emailContent.html,
            text: emailContent.text,
          });

          insertLog.run(
            nowIso,
            user.email,
            emailContent.subject,
            userTasks.length + deadlineCandidates.length,
            'sent',
            null
          );
          emailsSent += 1;
          for (const t of userTasks) remindedTaskIds.add(t.id);
        } catch (sendErr) {
          lastError = sendErr;
          failedRecipients.push(user.email);
          insertLog.run(
            nowIso,
            user.email,
            emailContent.subject,
            userTasks.length + deadlineCandidates.length,
            'failed',
            sendErr instanceof Error ? sendErr.message : String(sendErr)
          );
        }
      }
      if (emailsSent === 0 && lastError) {
        throw lastError;
      }
    } else {
      const toList = recipients.map((u) => u.email).join(', ');
      const names = recipients.map((u) => u.name).join(' & ');
      const emailContent = buildReminderHtml({
        householdName,
        recipientGreeting: `Bonjour ${names}`,
        tasks: candidates,
        deadlines: deadlineCandidates,
        lowStocks,
        snapshot,
        appUrl,
      });

      await transporter.sendMail({
        from,
        to: toList,
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
      });

      insertLog.run(
        nowIso,
        toList,
        emailContent.subject,
        candidates.length + deadlineCandidates.length,
        'sent',
        null
      );
      emailsSent = 1;
      for (const t of candidates) remindedTaskIds.add(t.id);
    }

    if (emailsSent > 0) {
      const updateTx = db.transaction(() => {
        for (const id of remindedTaskIds) {
          markReminded.run(nowIso, id);
        }
        for (const d of deadlineCandidates) {
          markDeadlineReminded.run(nowIso, d.id);
        }
      });
      updateTx();
    }

    const partialSuffix =
      failedRecipients.length > 0 ? ` (échec pour : ${failedRecipients.join(', ')})` : '';

    return {
      sent: emailsSent > 0,
      emailsSent,
      taskCount: remindedTaskIds.size + deadlineCandidates.length,
      message: `Récap global envoyé (${emailsSent} email${emailsSent > 1 ? 's' : ''} · ${
        remindedTaskIds.size
      } tâche${remindedTaskIds.size > 1 ? 's' : ''} · ${snapshot.shoppingTotal} courses · ${
        lowStocks.length
      } stocks bas)${partialSuffix}.`,
    };
  } catch (err) {
    if (failedRecipients.length === 0) {
      const errMsg = err instanceof Error ? err.message : String(err);
      insertLog.run(
        nowIso,
        recipients.map((r) => r.email).join(', '),
        `[Ben'Ménage] Récap du jour`,
        candidates.length,
        'failed',
        errMsg
      );
    }
    throw err;
  }
}

export async function sendTestEmail(targetEmail: string): Promise<void> {
  const settings = getAllSettings();
  const transporter = createTransporter(settings);
  const from = settings.smtp_from || "Ben'Ménage <noreply@benmenage.local>";
  const householdName = settings.household_name || 'Chez Ben';
  const appUrl = settings.app_url || 'http://localhost:3000';
  const subject = `[Ben'Ménage] Email de test — ${householdName}`;

  try {
    await transporter.sendMail({
      from,
      to: targetEmail,
      subject,
      text: `Bonjour,\n\nLa configuration SMTP de Ben'Ménage fonctionne parfaitement !\nVous recevrez votre récap global quotidien (1x/jour) ici.\n\nAccéder à l'application : ${appUrl}`,
      html: `
        <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:520px;margin:24px auto;background:#FFFFFF;border:1px solid #EAE4DC;border-radius:16px;overflow:hidden;">
          <div style="background:#3D7A5E;color:#FAF8F5;padding:20px 24px;">
            <h2 style="margin:0;font-size:20px;">Configuration SMTP validée</h2>
          </div>
          <div style="padding:24px;color:#1F2421;line-height:1.6;">
            <p style="margin-top:0;">Bonjour,</p>
            <p>Votre serveur d'envoi d'emails pour <strong>${escapeHtml(householdName)}</strong> est bien opérationnel.</p>
            <p>Vous recevrez votre <strong>récapitulatif global quotidien (1×/jour)</strong> avec les tâches du jour, les courses, le menu, les stocks et les échéances maison.</p>
            <p style="margin-bottom:0;"><a href="${escapeHtml(appUrl)}" style="display:inline-block;background:#3D7A5E;color:#FFFFFF;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;">Ouvrir Ben'Ménage</a></p>
          </div>
        </div>
      `,
    });

    db.prepare(
      'INSERT INTO email_logs (sent_at, recipients, subject, task_count, status, error) VALUES (?, ?, ?, 0, ?, NULL)'
    ).run(new Date().toISOString(), targetEmail, subject, 'sent');
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    db.prepare(
      'INSERT INTO email_logs (sent_at, recipients, subject, task_count, status, error) VALUES (?, ?, ?, 0, ?, ?)'
    ).run(new Date().toISOString(), targetEmail, subject, 'failed', errMsg);
    throw err;
  }
}

export function startEmailScheduler(): cron.ScheduledTask {
  // Check every 10 minutes:
  // 1) Automatic daily Linky sync (from 08:00 once Enedis publishes J-1, with 2h retry if Enedis is late)
  // 2) Single daily global email recap (1x/day at configured time, e.g. 08:30)
  const task = cron.schedule('*/10 * * * *', async () => {
    const { dateStr, hour, minute } = getLocalTimeParts();
    const currentTotalMin = hour * 60 + minute;

    // 1. Automatic daily Linky sync (runs starting 08:00 local time, before 08:30 email digest)
    try {
      const settings = getAllSettings();
      const autoSyncOn = settings.energy_auto_sync !== 'false';
      const hasLinkyCreds = Boolean(
        (settings.energy_prm || '').trim() && (settings.energy_api_token || '').trim()
      );
      if (autoSyncOn && hasLinkyCreds && settings.energy_last_auto_sync_date !== dateStr && currentTotalMin >= 8 * 60) {
        const lastAttemptMs = Number(settings.energy_last_auto_sync_attempt_ms || 0);
        const twoHoursMs = 2 * 60 * 60 * 1000;
        if (Date.now() - lastAttemptMs >= twoHoursMs) {
          setSetting('energy_last_auto_sync_attempt_ms', String(Date.now()));
          const syncRes = await runScheduledEnergySync();
          if (syncRes.synced) {
            setSetting('energy_last_auto_sync_date', dateStr);
            console.log(`[Scheduler/Energy] ${dateStr} — ${syncRes.message}`);
          }
        }
      }
    } catch (err) {
      console.error('[Scheduler/Energy] Erreur synchro auto Linky (nouvel essai dans 2h):', err);
    }

    // 2. Daily global email recap
    try {
      const settings = getAllSettings();
      if (settings.email_enabled !== 'true') return;
      if (!(settings.smtp_host || '').trim()) return;
      if (settings.last_scheduler_run_date === dateStr) return;

      const [targetHStr, targetMStr] = (settings.email_check_time || '08:30').split(':');
      const parsedH = Number.parseInt(targetHStr ?? '', 10);
      const parsedM = Number.parseInt(targetMStr ?? '', 10);
      const targetH = Number.isFinite(parsedH) && parsedH >= 0 && parsedH <= 23 ? parsedH : 8;
      const targetM = Number.isFinite(parsedM) && parsedM >= 0 && parsedM <= 59 ? parsedM : 30;
      const targetTotalMin = targetH * 60 + targetM;

      if (currentTotalMin < targetTotalMin) return;

      const result = await runReminderDispatch({ manual: false, ignoreCooldown: false });
      setSetting('last_scheduler_run_date', dateStr);
      const cutoffIso = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
      db.prepare('DELETE FROM email_logs WHERE sent_at < ?').run(cutoffIso);
      console.log(`[Scheduler] ${dateStr} — ${result.message}`);
    } catch (err) {
      console.error('[Scheduler] Erreur lors de l’envoi automatique:', err);
    }
  });
  console.log('[Scheduler] Planificateur quotidien démarré (Linky auto + récap email 1×/jour).');
  return task;
}
