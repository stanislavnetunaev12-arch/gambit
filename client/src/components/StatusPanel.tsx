import type { AttemptResult, Notice, Puzzle } from '../types';
import { SIDE_LABELS, formatClock, formatDelta, formatSolutionLine } from '../lib';

interface StatusPanelProps {
  puzzle: Puzzle;
  result: AttemptResult | null;
  notice: Notice | null;
  loading: boolean;
  pending: boolean;
  hintVisible: boolean;
}

type StatusKind = 'idle' | 'success' | 'danger' | 'info' | 'loading';

export function StatusPanel({
  puzzle,
  result,
  notice,
  loading,
  pending,
  hintVisible
}: StatusPanelProps) {
  let kind: StatusKind = 'idle';
  let icon = '♟';
  let title = `Ход ${SIDE_LABELS[puzzle.sideToMove]}`;
  let text = 'Найдите лучший ход. Ошибочный ход завершит попытку.';
  let line = '';
  let delta: number | null = null;
  let time: string | null = null;

  if (loading) {
    kind = 'loading';
    icon = '···';
    title = 'Загружаем задачу';
    text = 'Подбираем позицию под выбранные фильтры.';
  } else if (pending) {
    kind = 'loading';
    icon = '◇';
    title = 'Проверяем ход';
    text = 'Сверяем ваш ход с эталонной линией на сервере.';
  } else if (result?.type === 'solved') {
    kind = 'success';
    icon = '✓';
    title = 'Задача решена!';
    text = result.explanation;
    line = formatSolutionLine(result.solutionSan, puzzle.sideToMove);
    delta = result.ratingDelta;
    if (result.timeSpent !== undefined) time = formatClock(result.timeSpent);
  } else if (result?.type === 'wrong') {
    kind = 'danger';
    icon = '×';
    title = 'Неверный ход';
    text = `${result.expectedMove ? `Правильный ход — ${result.expectedMove.san}. ` : ''}${result.explanation}`;
    line = formatSolutionLine(result.solutionSan, puzzle.sideToMove);
    delta = result.ratingDelta;
    if (result.timeSpent !== undefined) time = formatClock(result.timeSpent);
  } else if (notice) {
    kind = notice.type === 'correct' ? 'success' : notice.type === 'error' ? 'danger' : 'info';
    icon = notice.type === 'error' ? '!' : '✓';
    title = notice.title;
    text = notice.text ?? '';
  }

  return (
    <div className={`status-box status-${kind}`} role="status" aria-live="polite">
      <div className="status-icon" aria-hidden="true">
        {kind === 'loading' ? <span className="spinner" /> : icon}
      </div>
      <div className="status-body">
        <div className="status-title-row">
          <strong>{title}</strong>
          {delta !== null && (
            <span className={`delta-badge ${delta >= 0 ? 'positive' : 'negative'}`}>
              {formatDelta(delta)}
            </span>
          )}
          {time && <span className="time-chip">{time}</span>}
        </div>
        {text && <p>{text}</p>}

        {line && (
          <div className="solution-line">
            <span>Линия</span>
            <code>{line}</code>
          </div>
        )}

        {hintVisible && (
          <div className="hint-block">
            <span>Подсказка</span>
            <p>{puzzle.hint}</p>
          </div>
        )}
      </div>
    </div>
  );
}
