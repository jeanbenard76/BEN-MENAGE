import cron from 'node-cron';
import nodemailer from 'nodemailer';
import { db, getAllSettings, setSetting } from './db.js';
import { diffDays, formatFrenchDate, getLocalTimeParts, getTodayDateStr } from './utils/dates.js';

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
      // Remind at most once per 7 days (or every 2 days once overdue/<=3 days)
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
  const cooldownDays = Math.max(1, parseInt(settings.reminder_cooldown_days || '2', 10) || 2);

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

function buildReminderHtml(params: {
  householdName: string;
  recipientGreeting: string;
  tasks: ReminderCandidate[];
  deadlines: DeadlineReminderCandidate[];
  lowStocks: StockAlert[];
  appUrl: string;
}): { subject: string; html: string; text: string } {
  const { householdName, recipientGreeting, tasks, deadlines, lowStocks, appUrl } = params;
  const overdueCount = tasks.filter((t) => t.days_overdue > 0).length;
  const todayCount = tasks.filter((t) => t.days_overdue === 0).length;

  const subjectParts: string[] = [];
  if (overdueCount > 0) subjectParts.push(`${overdueCount} tâche${overdueCount > 1 ? 's' : ''} en retard`);
  if (todayCount > 0) subjectParts.push(`${todayCount} à faire aujourd’hui`);
  if (deadlines.length > 0)
    subjectParts.push(`${deadlines.length} échéance${deadlines.length > 1 ? 's' : ''} maison`);
  const subject = `[Ben'Ménage] ${subjectParts.join(' · ')} — ${householdName}`;

  // Group tasks by room
  const byRoom = new Map<string, ReminderCandidate[]>();
  for (const t of tasks) {
    const list = byRoom.get(t.room_name) || [];
    list.push(t);
    byRoom.set(t.room_name, list);
  }

  const totalMinutes = tasks.reduce((acc, t) => acc + (t.estimated_minutes || 0), 0);

  let roomsHtml = '';
  const textLines: string[] = [
    `${recipientGreeting},`,
    '',
    `Voici les tâches ménagères qui demandent votre attention (${tasks.length} tâche${tasks.length > 1 ? 's' : ''}, ~${totalMinutes} min au total) :`,
    '',
  ];

  for (const [roomName, roomTasks] of byRoom.entries()) {
    textLines.push(`=== ${roomName} ===`);
    const rowsHtml = roomTasks
      .map((t) => {
        const badgeBg = t.days_overdue > 0 ? '#FDECEC' : '#FEF5E7';
        const badgeColor = t.days_overdue > 0 ? '#B93838' : '#A66A15';
        const delayLabel =
          t.days_overdue > 0
            ? `En retard de ${t.days_overdue} j`
            : 'À faire aujourd’hui';
        const assigneeText = t.assigned_name ? ` · ${escapeHtml(t.assigned_name)}` : '';
        textLines.push(`- ${t.title} (${delayLabel}, ~${t.estimated_minutes} min)`);
        return `
          <tr>
            <td style="padding:12px 14px;border-bottom:1px solid #EFEAE3;">
              <div style="font-weight:600;color:#1F2421;font-size:15px;margin-bottom:3px;">
                ${escapeHtml(t.title)}
              </div>
              ${
                t.description
                  ? `<div style="color:#656D67;font-size:13px;line-height:1.4;margin-bottom:6px;">${escapeHtml(t.description)}</div>`
                  : ''
              }
              <div style="font-size:12px;color:#7A827C;">
                Échéance : ${escapeHtml(formatFrenchDate(t.next_due_at))} · ~${t.estimated_minutes} min${assigneeText}
              </div>
            </td>
            <td style="padding:12px 14px;border-bottom:1px solid #EFEAE3;text-align:right;vertical-align:top;white-space:nowrap;">
              <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${badgeBg};color:${badgeColor};font-size:12px;font-weight:600;">
                ${delayLabel}
              </span>
            </td>
          </tr>`;
      })
      .join('');

    roomsHtml += `
      <div style="margin-bottom:20px;">
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#3D7A5E;margin-bottom:8px;">
          ${escapeHtml(roomName)}
        </div>
        <table width="100%" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border:1px solid #EAE4DC;border-radius:12px;overflow:hidden;border-collapse:separate;">
          ${rowsHtml}
        </table>
      </div>`;
    textLines.push('');
  }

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
            <td style="padding:11px 14px;border-bottom:1px solid #EFEAE3;">
              <div style="font-weight:600;color:#1F2421;font-size:14px;">${escapeHtml(d.title)}</div>
              <div style="font-size:12px;color:#7A827C;margin-top:2px;">
                Date : ${escapeHtml(formatFrenchDate(d.due_date))}${
                  d.provider ? ` · ${escapeHtml(d.provider)}` : ''
                }
              </div>
            </td>
            <td style="padding:11px 14px;border-bottom:1px solid #EFEAE3;text-align:right;white-space:nowrap;">
              <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${badgeBg};color:${badgeColor};font-size:12px;font-weight:600;">
                ${label}
              </span>
            </td>
          </tr>`;
      })
      .join('');
    deadlinesHtml = `
      <div style="margin-top:22px;margin-bottom:20px;">
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#A66A15;margin-bottom:8px;">
          Échéances importantes &amp; Garanties
        </div>
        <table width="100%" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border:1px solid #F2DCBA;border-radius:12px;overflow:hidden;border-collapse:separate;">
          ${rows}
        </table>
      </div>`;
    textLines.push('');
  }

  let stockHtml = '';
  if (lowStocks.length > 0) {
    textLines.push('=== Produits à racheter bientôt ===');
    const chips = lowStocks
      .map((s) => {
        const isOut = s.status === 'out';
        textLines.push(`- ${s.name} (${isOut ? 'Épuisé' : 'Bientôt vide'})`);
        return `<span style="display:inline-block;margin:0 6px 6px 0;padding:5px 10px;border-radius:999px;font-size:12px;font-weight:600;background:${
          isOut ? '#FDECEC' : '#FEF5E7'
        };color:${isOut ? '#B93838' : '#A66A15'};">${escapeHtml(s.name)} (${
          isOut ? 'Épuisé' : 'Bientôt vide'
        })</span>`;
      })
      .join('');
    stockHtml = `
      <div style="margin-top:24px;padding:16px;background:#FFFFFF;border:1px solid #EAE4DC;border-radius:12px;">
        <div style="font-size:13px;font-weight:700;color:#1F2421;margin-bottom:10px;">
          Produits ménagers & essentiels à surveiller
        </div>
        <div>${chips}</div>
      </div>`;
  }

  textLines.push('', `Ouvrir Ben'Ménage : ${appUrl}`);

  const html = `<!doctype html>
<html lang="fr">
  <body style="margin:0;padding:0;background:#FAF8F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1F2421;">
    <div style="max-width:600px;margin:0 auto;padding:28px 16px;">
      <div style="background:#3D7A5E;color:#FAF8F5;padding:22px 24px;border-radius:16px 16px 0 0;">
        <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.1em;opacity:0.85;">${escapeHtml(householdName)}</div>
        <h1 style="margin:6px 0 0;font-size:22px;font-weight:700;">Rappel tâches ménagères</h1>
      </div>
      <div style="background:#FAF8F5;padding:24px;border:1px solid #EAE4DC;border-top:none;border-radius:0 0 16px 16px;">
        <p style="margin:0 0 18px;font-size:15px;line-height:1.5;color:#2E3530;">
          ${escapeHtml(recipientGreeting)},<br/>
          <strong>${tasks.length} tâche${tasks.length > 1 ? 's' : ''}</strong> ${
            tasks.length > 1 ? 'arrivent' : 'arrive'
          } à échéance ou dépassent leur délai habituel (environ <strong>${totalMinutes} min</strong> au total).
        </p>

        ${roomsHtml}
        ${deadlinesHtml}
        ${stockHtml}

        <div style="text-align:center;margin-top:26px;">
          <a href="${escapeHtml(appUrl)}" style="display:inline-block;background:#3D7A5E;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:10px;">
            Ouvrir Ben'Ménage
          </a>
        </div>
        <p style="margin:22px 0 0;font-size:12px;color:#8B938D;text-align:center;">
          Rappel automatique configurable dans Paramètres &gt; Rappels email.
        </p>
      </div>
    </div>
  </body>
</html>`;

  return { subject, html, text: textLines.join('\n') };
}

export async function runReminderDispatch(options?: {
  manual?: boolean;
  ignoreCooldown?: boolean;
}): Promise<{
  sent: boolean;
  emailsSent: number;
  taskCount: number;
  message: string;
}> {
  const settings = getAllSettings();
  const candidates = getReminderCandidates(Boolean(options?.ignoreCooldown));
  const deadlineCandidates = getDeadlineReminderCandidates(Boolean(options?.ignoreCooldown));

  if (candidates.length === 0 && deadlineCandidates.length === 0) {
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
    settings.email_include_low_stock === 'true'
      ? (db
          .prepare("SELECT id, name, category, status FROM stock_items WHERE status IN ('low', 'out') ORDER BY status DESC, name ASC")
          .all() as StockAlert[])
      : [];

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

  try {
    if (mode === 'per_user') {
      for (const user of recipients) {
        const userTasks = candidates.filter(
          (t) => t.assigned_to === null || t.assigned_to === user.id
        );
        if (userTasks.length === 0 && deadlineCandidates.length === 0) continue;

        const emailContent = buildReminderHtml({
          householdName,
          recipientGreeting: `Bonjour ${user.name}`,
          tasks: userTasks,
          deadlines: deadlineCandidates,
          lowStocks,
          appUrl,
        });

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

    const updateTx = db.transaction(() => {
      for (const id of remindedTaskIds) {
        markReminded.run(nowIso, id);
      }
      for (const d of deadlineCandidates) {
        markDeadlineReminded.run(nowIso, d.id);
      }
    });
    updateTx();

    return {
      sent: emailsSent > 0,
      emailsSent,
      taskCount: remindedTaskIds.size + deadlineCandidates.length,
      message: `${emailsSent} email${emailsSent > 1 ? 's' : ''} envoyé${emailsSent > 1 ? 's' : ''} (${
        remindedTaskIds.size
      } tâche${remindedTaskIds.size > 1 ? 's' : ''}${
        deadlineCandidates.length > 0
          ? ` + ${deadlineCandidates.length} échéance${deadlineCandidates.length > 1 ? 's' : ''}`
          : ''
      }).`,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    insertLog.run(
      nowIso,
      recipients.map((r) => r.email).join(', '),
      `[Ben'Ménage] Rappel tâches`,
      candidates.length,
      'failed',
      errMsg
    );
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
      text: `Bonjour,\n\nLa configuration SMTP de Ben'Ménage fonctionne parfaitement !\nVous recevrez vos rappels automatiques ici lorsque des tâches ménagères dépasseront leur délai.\n\nAccéder à l'application : ${appUrl}`,
      html: `
        <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:520px;margin:24px auto;background:#FFFFFF;border:1px solid #EAE4DC;border-radius:16px;overflow:hidden;">
          <div style="background:#3D7A5E;color:#FAF8F5;padding:20px 24px;">
            <h2 style="margin:0;font-size:20px;">Configuration SMTP validée</h2>
          </div>
          <div style="padding:24px;color:#1F2421;line-height:1.6;">
            <p style="margin-top:0;">Bonjour,</p>
            <p>Votre serveur d'envoi d'emails pour <strong>${escapeHtml(householdName)}</strong> est bien opérationnel.</p>
            <p>Les rappels automatiques seront envoyés selon vos préférences dès qu'une tâche ménagère atteint ou dépasse son échéance.</p>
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
  // Check every 10 minutes if it's time to run today's automatic digest
  const task = cron.schedule('*/10 * * * *', async () => {
    try {
      const settings = getAllSettings();
      if (settings.email_enabled !== 'true') return;
      if (!(settings.smtp_host || '').trim()) return;

      const { dateStr, hour, minute } = getLocalTimeParts();
      if (settings.last_scheduler_run_date === dateStr) return;

      const [targetHStr, targetMStr] = (settings.email_check_time || '08:30').split(':');
      const parsedH = Number.parseInt(targetHStr ?? '', 10);
      const parsedM = Number.parseInt(targetMStr ?? '', 10);
      const targetH = Number.isFinite(parsedH) && parsedH >= 0 && parsedH <= 23 ? parsedH : 8;
      const targetM = Number.isFinite(parsedM) && parsedM >= 0 && parsedM <= 59 ? parsedM : 30;

      const currentTotalMin = hour * 60 + minute;
      const targetTotalMin = targetH * 60 + targetM;

      if (currentTotalMin < targetTotalMin) return;

      const result = await runReminderDispatch({ manual: false, ignoreCooldown: false });
      // Only mark today as done once dispatch succeeded (allows retry on transient SMTP outage)
      setSetting('last_scheduler_run_date', dateStr);
      // Prune old email logs (> 90 days)
      const cutoffIso = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
      db.prepare('DELETE FROM email_logs WHERE sent_at < ?').run(cutoffIso);
      console.log(`[Scheduler] ${dateStr} — ${result.message}`);
    } catch (err) {
      console.error('[Scheduler] Erreur lors de l’envoi automatique:', err);
    }
  });
  console.log('[Scheduler] Planificateur de rappels email démarré (vérification toutes les 10 min).');
  return task;
}
