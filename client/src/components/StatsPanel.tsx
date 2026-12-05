import type { Stats, Theme } from '../types';
import {
  DIFFICULTY_LABELS,
  THEME_LABELS,
  THEME_SHORT,
  formatClock,
  formatDate,
  formatDelta
} from '../lib';

const THEME_ORDER: Theme[] = ['tactics', 'pawn_endgame', 'rook_endgame'];

interface StatsPanelProps {
  stats: Stats | null;
  loading: boolean;
}

export function StatsPanel({ stats, loading }: StatsPanelProps) {
  const totals = stats?.totals;
  const successRate = totals?.successRate ?? 0;

  return (
    <section className={`stats-area${loading && !stats ? ' is-loading' : ''}`}>
      <div className="card overview-card">
        <div className="section-heading">
          <div>
            <span className="eyebrow">Профиль игрока</span>
            <h2>Статистика</h2>
          </div>
          <span className="rating-pill">
            <span aria-hidden="true">⚡</span>
            <strong>{stats?.user.rating ?? '—'}</strong>
          </span>
        </div>

        <div className="stat-grid">
          <div className="stat-cell">
            <span>Попытки</span>
            <strong>{totals?.attempts ?? '—'}</strong>
          </div>
          <div className="stat-cell">
            <span>Решено</span>
            <strong>{totals?.solved ?? '—'}</strong>
          </div>
          <div className="stat-cell">
            <span>Успех</span>
            <strong>{totals ? `${totals.successRate}%` : '—'}</strong>
          </div>
          <div className="stat-cell">
            <span>Среднее время</span>
            <strong>{totals?.avgTimeSeconds != null ? formatClock(totals.avgTimeSeconds) : '—'}</strong>
          </div>
        </div>

        <div className="meter-block">
          <div className="meter-label">
            <span>Доля решённых задач</span>
            <strong>{totals ? `${totals.successRate}%` : '—'}</strong>
          </div>
          <div className="meter" aria-hidden="true">
            <span style={{ width: `${Math.min(100, successRate)}%` }} />
          </div>
        </div>

        <div className="theme-breakdown">
          <span className="eyebrow">По темам</span>
          <div className="theme-list">
            {THEME_ORDER.map((theme) => {
              const item = stats?.byTheme?.[theme];
              return (
                <div className="theme-stat" key={theme}>
                  <div>
                    <span>{THEME_LABELS[theme]}</span>
                    <small>{item ? `${item.successRate}% успеха` : 'нет попыток'}</small>
                  </div>
                  <strong>{item ? `${item.solved}/${item.attempts}` : '0/0'}</strong>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="card history-card">
        <div className="section-heading history-heading">
          <div>
            <span className="eyebrow">Журнал тренировок</span>
            <h2>Последние попытки</h2>
          </div>
          <span className="history-count">{stats?.recent.length ?? 0} из 10</span>
        </div>

        {stats?.recent.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Задача</th>
                  <th className="hide-sm">Тема</th>
                  <th>Время</th>
                  <th>Рейтинг</th>
                  <th className="hide-sm">Дата</th>
                </tr>
              </thead>
              <tbody>
                {stats.recent.map((attempt) => (
                  <tr key={attempt.id}>
                    <td>
                      <div className="history-title">
                        <span
                          className={`result-mark ${attempt.success ? 'success' : 'fail'}`}
                          aria-label={attempt.success ? 'Решено' : 'Ошибка'}
                        >
                          {attempt.success ? '✓' : '×'}
                        </span>
                        <div>
                          <strong>{attempt.puzzle.title}</strong>
                          <small>
                            {THEME_SHORT[attempt.puzzle.theme]} ·{' '}
                            {DIFFICULTY_LABELS[attempt.puzzle.difficulty]}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td className="hide-sm">
                      <span className="theme-tag">{THEME_SHORT[attempt.puzzle.theme]}</span>
                    </td>
                    <td className="mono">{formatClock(attempt.timeSpent)}</td>
                    <td>
                      <span
                        className={`history-delta ${
                          attempt.ratingDelta >= 0 ? 'positive' : 'negative'
                        }`}
                      >
                        {formatDelta(attempt.ratingDelta)}
                      </span>
                    </td>
                    <td className="hide-sm history-date">{formatDate(attempt.finishedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <span className="empty-icon" aria-hidden="true">
              ♙
            </span>
            <strong>{loading ? 'Загружаем историю…' : 'История пока пуста'}</strong>
            <p>Завершённые попытки появятся здесь вместе с изменением рейтинга.</p>
          </div>
        )}
      </div>
    </section>
  );
}
