import type { TaskCategory } from '../types';

export function formatDueLabel(daysUntilDue: number): string {
  if (daysUntilDue < -1) return `En retard de ${Math.abs(daysUntilDue)} j`;
  if (daysUntilDue === -1) return 'En retard (hier)';
  if (daysUntilDue === 0) return 'Aujourd’hui';
  if (daysUntilDue === 1) return 'Demain';
  if (daysUntilDue <= 14) return `Dans ${daysUntilDue} j`;
  const weeks = Math.round(daysUntilDue / 7);
  if (daysUntilDue < 45) return `Dans ${weeks} sem.`;
  const months = Math.round(daysUntilDue / 30);
  return `Dans ${months} mois`;
}

export function formatInterval(days: number): string {
  if (days === 0) return 'Ponctuelle';
  if (days === 1) return 'Tous les jours';
  if (days === 7) return 'Chaque semaine';
  if (days === 14) return 'Toutes les 2 sem.';
  if (days === 21) return 'Toutes les 3 sem.';
  if (days === 30) return 'Chaque mois';
  if (days === 60) return 'Tous les 2 mois';
  if (days === 90) return 'Tous les 3 mois';
  if (days === 180) return 'Tous les 6 mois';
  if (days === 365) return 'Chaque année';
  return `Tous les ${days} j`;
}

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Jamais';
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'À l’instant';
  if (mins < 60) return `Il y a ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Hier';
  if (days < 30) return `Il y a ${days} j`;
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(new Date(iso));
}

export function formatShortDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'short',
  }).format(new Date(y, m - 1, d));
}

export const CATEGORY_LABELS: Record<TaskCategory, { label: string; color: string }> = {
  menage: { label: 'Ménage', color: 'bg-[#EEF5F1] text-[#2E5F48]' },
  entretien: { label: 'Entretien', color: 'bg-[#EEF2F7] text-[#35547A]' },
  plantes: { label: 'Plantes', color: 'bg-[#EDF6EB] text-[#3B6D34]' },
  linge: { label: 'Linge', color: 'bg-[#F5EFF8] text-[#6B467C]' },
  poubelles: { label: 'Poubelles', color: 'bg-[#FDF1EA] text-[#9A4F25]' },
};

export function formatMinutesHuman(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h} h ${String(rem).padStart(2, '0')}` : `${h} h`;
}

export function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((p) => p[0]?.toUpperCase() || '')
    .slice(0, 2)
    .join('');
}
