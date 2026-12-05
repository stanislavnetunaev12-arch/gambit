import type { Difficulty, Side, Theme } from './types';

export const THEME_LABELS: Record<Theme, string> = {
  tactics: 'Тактика',
  pawn_endgame: 'Пешечный эндшпиль',
  rook_endgame: 'Ладейный эндшпиль'
};

export const THEME_SHORT: Record<Theme, string> = {
  tactics: 'Тактика',
  pawn_endgame: 'Пешки',
  rook_endgame: 'Ладьи'
};

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  1: 'Лёгкая',
  2: 'Средняя',
  3: 'Сложная'
};

export const SIDE_LABELS: Record<Side, string> = {
  w: 'белые',
  b: 'чёрные'
};

export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
}

export function formatDelta(delta: number): string {
  if (delta > 0) return `+${delta}`;
  return String(delta);
}

export function formatSolutionLine(san: string[], firstSide: Side): string {
  if (!san.length) return '';
  const parts: string[] = [];
  let index = 0;
  let moveNumber = 1;

  if (firstSide === 'b') {
    parts.push(`${moveNumber}... ${san[0]}`);
    index = 1;
    moveNumber = 2;
  }

  while (index < san.length) {
    const white = san[index];
    const black = san[index + 1];
    parts.push(`${moveNumber}. ${white}${black ? ` ${black}` : ''}`);
    index += 2;
    moveNumber += 1;
  }

  return parts.join(' ');
}
