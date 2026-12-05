import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Move, type Square } from 'chess.js';
import { api, ApiError, clearStoredToken, getStoredToken, storeToken } from './api';
import { Board } from './components/Board';
import { StatsPanel } from './components/StatsPanel';
import { StatusPanel } from './components/StatusPanel';
import { WelcomeScreen } from './components/WelcomeScreen';
import {
  DIFFICULTY_LABELS,
  SIDE_LABELS,
  THEME_LABELS,
  formatClock
} from './lib';
import type {
  Attempt,
  AttemptResult,
  DifficultyFilter,
  MoveInfo,
  Notice,
  Puzzle,
  Session,
  Side,
  StartResponse,
  Stats,
  ThemeFilter
} from './types';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const PROMOTION_GLYPHS = { q: '♛', r: '♜', b: '♝', n: '♞' } as const;
const PROMOTION_NAMES = { q: 'Ферзь', r: 'Ладья', b: 'Слон', n: 'Конь' } as const;
const THEME_KEY = 'gambit.theme';

type ThemeMode = 'dark' | 'light';

function readThemeMode(): ThemeMode {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // localStorage может быть недоступен.
  }
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function movesWord(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'ход';
  if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) return 'хода';
  return 'ходов';
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [fen, setFen] = useState(START_FEN);
  const [selected, setSelected] = useState<string | null>(null);
  const [lastMoves, setLastMoves] = useState<MoveInfo[]>([]);
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [hintVisible, setHintVisible] = useState(false);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [loadingPuzzle, setLoadingPuzzle] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [theme, setTheme] = useState<ThemeFilter>('all');
  const [difficulty, setDifficulty] = useState<DifficultyFilter>('all');
  const [appError, setAppError] = useState<string | null>(null);
  const [orientation, setOrientation] = useState<Side>('w');
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [themeMode, setThemeMode] = useState<ThemeMode>(readThemeMode);

  const initializedRef = useRef(false);
  const requestSeqRef = useRef(0);
  const statsSeqRef = useRef(0);

  const game = useMemo(() => new Chess(fen), [fen]);
  const playerSide = puzzle?.sideToMove ?? 'w';
  const rating = stats?.user.rating ?? session?.user.rating ?? 1200;

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setBooting(false);
      return;
    }

    let active = true;
    api
      .me(token)
      .then(({ user }) => {
        if (active) setSession({ token, user });
      })
      .catch(() => {
        clearStoredToken();
      })
      .finally(() => {
        if (active) setBooting(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = themeMode;
    try {
      window.localStorage.setItem(THEME_KEY, themeMode);
    } catch {
      // Настройка темы просто не сохранится между перезагрузками.
    }
  }, [themeMode]);

  useEffect(() => {
    if (!session || initializedRef.current) return;
    initializedRef.current = true;
    void refreshStats(session.token);
    void loadNewPuzzle({
      token: session.token,
      theme: 'all',
      difficulty: 'all'
    });
    // Загружаем стартовую задачу ровно один раз для новой сессии.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  useEffect(() => {
    if (!attempt) {
      setElapsed(0);
      return;
    }

    const started = Date.parse(attempt.startedAt);
    const tick = () => {
      if (!Number.isFinite(started)) return;
      setElapsed(Math.max(0, Math.floor((Date.now() - started) / 1000)));
    };

    tick();
    if (result) return;

    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [attempt, result]);

  const legalMoves = useMemo<Move[]>(() => {
    if (!selected || !puzzle || !attempt || result || pending || loadingPuzzle) return [];
    try {
      return game.moves({ square: selected as Square, verbose: true });
    } catch {
      return [];
    }
  }, [game, selected, puzzle, attempt, result, pending, loadingPuzzle]);

  const legalTargets = useMemo(
    () => [...new Set(legalMoves.map((move) => move.to))],
    [legalMoves]
  );

  const checkSquare = useMemo(() => {
    if (!game.isCheck()) return null;
    const turn = game.turn();
    for (const row of game.board()) {
      for (const cell of row) {
        if (cell && cell.type === 'k' && cell.color === turn) return cell.square;
      }
    }
    return null;
  }, [game]);

  const interactive = Boolean(
    puzzle &&
      attempt &&
      !result &&
      !pending &&
      !loadingPuzzle &&
      !promotion &&
      game.turn() === puzzle.sideToMove
  );

  const totalMoves = progress.total || puzzle?.playerMoves || 0;
  const shownMove = totalMoves
    ? Math.min(totalMoves, result ? progress.current : progress.current + 1)
    : 0;
  const progressPercent = totalMoves ? (progress.current / totalMoves) * 100 : 0;

  function logout() {
    clearStoredToken();
    requestSeqRef.current += 1;
    statsSeqRef.current += 1;
    initializedRef.current = false;
    setSession(null);
    setStats(null);
    setPuzzle(null);
    setAttempt(null);
    setFen(START_FEN);
    setSelected(null);
    setLastMoves([]);
    setResult(null);
    setNotice(null);
    setHintVisible(false);
    setPromotion(null);
    setPending(false);
    setLoadingPuzzle(false);
    setStatsLoading(false);
    setAppError(null);
    setProgress({ current: 0, total: 0 });
    setTheme('all');
    setDifficulty('all');
    setBooting(false);
  }

  function handleError(error: unknown) {
    if (error instanceof ApiError && error.status === 401) {
      logout();
      return;
    }
    setAppError(error instanceof Error ? error.message : 'Неизвестная ошибка');
  }

  function applyPuzzle(started: StartResponse) {
    setPuzzle(started.puzzle);
    setAttempt(started.attempt);
    setFen(started.attempt.fen);
    setOrientation(started.puzzle.sideToMove);
    setProgress({ current: 0, total: started.puzzle.playerMoves });
    setSelected(null);
    setLastMoves([]);
    setResult(null);
    setNotice(null);
    setHintVisible(false);
    setPromotion(null);
    setElapsed(0);
    setAppError(null);
  }

  async function loadNewPuzzle(options: {
    token: string;
    theme: ThemeFilter;
    difficulty: DifficultyFilter;
    excludeId?: number;
  }) {
    const seq = ++requestSeqRef.current;
    setLoadingPuzzle(true);
    setAppError(null);
    setPending(false);

    try {
      const list = await api.listPuzzles(
        { theme: options.theme, difficulty: options.difficulty },
        options.token
      );
      if (seq !== requestSeqRef.current) return;

      if (!list.puzzles.length) {
        throw new ApiError('По выбранным фильтрам задач нет. Попробуйте другую тему или сложность.', 404);
      }

      const pool =
        options.excludeId && list.puzzles.length > 1
          ? list.puzzles.filter((item) => item.id !== options.excludeId)
          : list.puzzles;
      const chosen = pool[Math.floor(Math.random() * pool.length)];
      const started = await api.startPuzzle(chosen.id, options.token);
      if (seq !== requestSeqRef.current) return;
      applyPuzzle(started);
    } catch (error) {
      if (seq !== requestSeqRef.current) return;
      handleError(error);
    } finally {
      if (seq === requestSeqRef.current) setLoadingPuzzle(false);
    }
  }

  async function refreshStats(token: string) {
    const seq = ++statsSeqRef.current;
    setStatsLoading(true);
    try {
      const data = await api.stats(token);
      if (seq === statsSeqRef.current) setStats(data);
    } catch (error) {
      if (seq === statsSeqRef.current) handleError(error);
    } finally {
      if (seq === statsSeqRef.current) setStatsLoading(false);
    }
  }

  async function handleCreate(nickname: string) {
    const created = await api.createGuest(nickname);
    storeToken(created.token);
    initializedRef.current = false;
    setSession(created);
    setBooting(false);
  }

  function handleNewPuzzle() {
    if (!session) return;
    void loadNewPuzzle({
      token: session.token,
      theme,
      difficulty,
      excludeId: puzzle?.id
    });
  }

  function handleThemeChange(value: ThemeFilter) {
    setTheme(value);
    if (!session) return;
    void loadNewPuzzle({
      token: session.token,
      theme: value,
      difficulty,
      excludeId: puzzle?.id
    });
  }

  function handleDifficultyChange(value: DifficultyFilter) {
    setDifficulty(value);
    if (!session) return;
    void loadNewPuzzle({
      token: session.token,
      theme,
      difficulty: value,
      excludeId: puzzle?.id
    });
  }

  async function resetAttempt() {
    if (!session || !puzzle) return;
    const seq = ++requestSeqRef.current;
    setPending(false);
    setLoadingPuzzle(true);
    setAppError(null);

    try {
      const started = await api.startPuzzle(puzzle.id, session.token);
      if (seq !== requestSeqRef.current) return;
      applyPuzzle(started);
    } catch (error) {
      if (seq === requestSeqRef.current) handleError(error);
    } finally {
      if (seq === requestSeqRef.current) setLoadingPuzzle(false);
    }
  }

  async function submitMove(uci: string) {
    if (!session || !puzzle || !attempt || result || pending || loadingPuzzle) return;
    if (game.turn() !== puzzle.sideToMove) return;

    const seq = requestSeqRef.current;
    setPending(true);
    setAppError(null);
    setSelected(null);
    setPromotion(null);

    try {
      const response = await api.move(puzzle.id, attempt.id, uci, session.token);
      if (seq !== requestSeqRef.current) return;

      setFen(response.fen);
      const moves: MoveInfo[] = [];
      if (response.playerMove) moves.push(response.playerMove);
      if (response.opponentMove) moves.push(response.opponentMove);
      setLastMoves(moves);
      setProgress(response.progress);

      if (response.status === 'correct') {
        setNotice({
          type: 'correct',
          title: 'Верно!',
          text: response.opponentMove
            ? `Соперник ответил ${response.opponentMove.san}. Продолжайте.`
            : 'Продолжайте.'
        });
        setResult(null);
      } else if (response.status === 'solved') {
        setNotice(null);
        setHintVisible(false);
        setElapsed(response.timeSpent ?? elapsed);
        setResult({
          type: 'solved',
          explanation: response.explanation ?? '',
          solutionSan: response.solutionSan ?? [],
          ratingDelta: response.ratingDelta ?? 0,
          rating: response.rating ?? rating,
          timeSpent: response.timeSpent
        });
        if (response.rating) {
          setStats((current) =>
            current ? { ...current, user: { ...current.user, rating: response.rating! } } : current
          );
        }
        void refreshStats(session.token);
      } else {
        setNotice(null);
        setHintVisible(false);
        setElapsed(response.timeSpent ?? elapsed);
        setResult({
          type: 'wrong',
          explanation: response.explanation ?? '',
          solutionSan: response.solutionSan ?? [],
          ratingDelta: response.ratingDelta ?? 0,
          rating: response.rating ?? rating,
          expectedMove: response.expectedMove,
          timeSpent: response.timeSpent
        });
        if (response.rating) {
          setStats((current) =>
            current ? { ...current, user: { ...current.user, rating: response.rating! } } : current
          );
        }
        void refreshStats(session.token);
      }
    } catch (error) {
      if (seq !== requestSeqRef.current) return;
      handleError(error);
      setNotice({
        type: 'error',
        title: 'Не удалось сделать ход',
        text: error instanceof Error ? error.message : undefined
      });
    } finally {
      if (seq === requestSeqRef.current) setPending(false);
    }
  }

  function tryMove(from: string, to: string, candidates?: Move[]) {
    const matching =
      candidates ?? legalMoves.filter((move) => move.from === from && move.to === to);
    if (!matching.length) {
      setSelected(null);
      return;
    }

    if (matching.some((move) => move.promotion)) {
      setSelected(null);
      setPromotion({ from, to });
      return;
    }

    setSelected(null);
    void submitMove(`${from}${to}`);
  }

  function handleSquareClick(square: string) {
    if (!interactive) return;

    if (selected) {
      const candidates = legalMoves.filter((move) => move.to === square);
      if (candidates.length) {
        tryMove(selected, square, candidates);
        return;
      }
      if (square === selected) {
        setSelected(null);
        return;
      }
    }

    const piece = game.get(square as Square);
    if (piece && piece.color === game.turn()) {
      setSelected(square);
    } else {
      setSelected(null);
    }
  }

  function handleDropMove(from: string, to: string) {
    if (!interactive) return;
    const piece = game.get(from as Square);
    if (!piece || piece.color !== game.turn()) return;
    const candidates = game.moves({ square: from as Square, verbose: true }).filter((move) => move.to === to);
    tryMove(from, to, candidates);
  }

  function choosePromotion(piece: 'q' | 'r' | 'b' | 'n') {
    if (!promotion) return;
    const { from, to } = promotion;
    setPromotion(null);
    void submitMove(`${from}${to}${piece}`);
  }

  if (booting) {
    return (
      <div className="boot-screen">
        <span className="brand-icon large" aria-hidden="true">
          ♞
        </span>
        <span className="spinner" aria-hidden="true" />
        <p>Загружаем профиль…</p>
      </div>
    );
  }

  if (!session) {
    return <WelcomeScreen onCreate={handleCreate} />;
  }

  const nicknameInitial = [...session.user.nickname][0]?.toUpperCase() ?? 'Г';

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon" aria-hidden="true">
            ♞
          </span>
          <span className="brand-text">
            <strong>Гамбит</strong>
            <small>тренажёр задач и эндшпилей</small>
          </span>
        </div>

        <div className="topbar-right">
          <div className="rating-pill compact">
            <span aria-hidden="true">⚡</span>
            <strong>{rating}</strong>
          </div>
          <div className="user-chip">
            <span className="avatar" aria-hidden="true">
              {nicknameInitial}
            </span>
            <span className="user-meta">
              <strong>{session.user.nickname}</strong>
              <small>гостевой профиль</small>
            </span>
          </div>
          <button
            className="icon-button"
            type="button"
            onClick={() => setThemeMode((current) => (current === 'dark' ? 'light' : 'dark'))}
            title={themeMode === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
            aria-label={themeMode === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
          >
            {themeMode === 'dark' ? '☀' : '☾'}
          </button>
          <button
            className="icon-button"
            type="button"
            onClick={logout}
            title="Сменить игрока"
            aria-label="Сменить игрока"
          >
            ↪
          </button>
        </div>
      </header>

      {appError && (
        <div className="alert" role="alert">
          <span>{appError}</span>
          <button type="button" onClick={() => setAppError(null)} aria-label="Закрыть сообщение">
            ×
          </button>
        </div>
      )}

      <main className="layout">
        <section className="card board-card">
          <div className="board-toolbar">
            <div className="turn-indicator">
              <span className={`turn-dot ${playerSide}`} aria-hidden="true" />
              <span>
                {!puzzle
                  ? 'Позиция'
                  : result
                    ? 'Попытка завершена'
                    : pending
                      ? 'Проверяем ход'
                      : `Ход ${SIDE_LABELS[playerSide]}`}
              </span>
            </div>
            <button
              className="btn btn-ghost small"
              type="button"
              onClick={() => setOrientation((current) => (current === 'w' ? 'b' : 'w'))}
              disabled={!puzzle}
            >
              <span aria-hidden="true">⇅</span> Перевернуть
            </button>
          </div>

          <div className="board-area">
            {puzzle ? (
              <Board
                game={game}
                orientation={orientation}
                interactive={interactive}
                selected={selected}
                legalTargets={legalTargets}
                lastMoves={lastMoves}
                checkSquare={checkSquare}
                onSquareClick={handleSquareClick}
                onDropMove={handleDropMove}
              />
            ) : (
              <div className="board-placeholder">
                <span aria-hidden="true">♞</span>
                <strong>{loadingPuzzle ? 'Ищем позицию…' : 'Нет активной задачи'}</strong>
                <p>
                  {loadingPuzzle
                    ? 'Подбираем задачу под выбранные фильтры.'
                    : 'Выберите тему и сложность, затем нажмите «Новая задача».'}
                </p>
              </div>
            )}

            {loadingPuzzle && puzzle && (
              <div className="board-loading">
                <span className="spinner" aria-hidden="true" />
                <span>Загрузка…</span>
              </div>
            )}

            {promotion && (
              <div className="promotion-overlay">
                <div className="promotion-dialog">
                  <span className="eyebrow">Превращение пешки</span>
                  <div className="promotion-options">
                    {(['q', 'r', 'b', 'n'] as const).map((piece) => (
                      <button
                        key={piece}
                        type="button"
                        className="promotion-option"
                        onClick={() => choosePromotion(piece)}
                      >
                        <span className={`piece piece-${game.turn()}`} aria-hidden="true">
                          {PROMOTION_GLYPHS[piece]}
                        </span>
                        <small>{PROMOTION_NAMES[piece]}</small>
                      </button>
                    ))}
                  </div>
                  <button className="btn btn-ghost small" type="button" onClick={() => setPromotion(null)}>
                    Отмена
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="board-footer">
            <div className="clock">
              <span>Время</span>
              <strong>{formatClock(elapsed)}</strong>
            </div>
            <div className="progress-block">
              <div className="progress-label">
                <span>Прогресс</span>
                <strong>
                  {totalMoves ? `Ход ${shownMove} из ${totalMoves}` : '—'}
                </strong>
              </div>
              <div className="meter small" aria-hidden="true">
                <span style={{ width: `${Math.min(100, progressPercent)}%` }} />
              </div>
            </div>
            <button
              className="btn btn-ghost small"
              type="button"
              onClick={() => void resetAttempt()}
              disabled={!puzzle || loadingPuzzle || pending}
            >
              <span aria-hidden="true">↺</span> Сбросить
            </button>
          </div>
        </section>

        <aside className="side-column">
          <section className="card puzzle-card">
            {puzzle ? (
              <>
                <div className="puzzle-badges">
                  <span className={`badge theme-${puzzle.theme}`}>{THEME_LABELS[puzzle.theme]}</span>
                  <span className={`badge difficulty-${puzzle.difficulty}`}>
                    {DIFFICULTY_LABELS[puzzle.difficulty]}
                  </span>
                  <span className="badge ghost">рейтинг {puzzle.rating}</span>
                </div>
                <h2>{puzzle.title}</h2>
                <p className="puzzle-subtitle">
                  Ход {SIDE_LABELS[puzzle.sideToMove]} · {puzzle.playerMoves}{' '}
                  {movesWord(puzzle.playerMoves)} до решения
                </p>

                <StatusPanel
                  puzzle={puzzle}
                  result={result}
                  notice={notice}
                  loading={loadingPuzzle}
                  pending={pending}
                  hintVisible={hintVisible && !result}
                />
              </>
            ) : (
              <>
                <div className="puzzle-badges">
                  <span className="badge ghost">подбор позиции</span>
                </div>
                <h2>{loadingPuzzle ? 'Загружаем задачу…' : 'Выберите задачу'}</h2>
                <p className="puzzle-subtitle">
                  {loadingPuzzle
                    ? 'Сервер ищет подходящую позицию.'
                    : 'Используйте фильтры ниже или нажмите «Новая задача».'}
                </p>
                <div className="status-box status-idle">
                  <div className="status-icon" aria-hidden="true">
                    ♟
                  </div>
                  <div className="status-body">
                    <strong>Готовы тренироваться?</strong>
                    <p>В базе есть тактика, пешечные и ладейные эндшпили.</p>
                  </div>
                </div>
              </>
            )}

            <div className="puzzle-actions">
              <button
                className="btn btn-primary"
                type="button"
                onClick={handleNewPuzzle}
                disabled={loadingPuzzle || pending}
              >
                Новая задача
              </button>
              <button
                className="btn btn-secondary"
                type="button"
                onClick={() => setHintVisible((current) => !current)}
                disabled={!puzzle || Boolean(result) || loadingPuzzle || pending}
              >
                {hintVisible ? 'Скрыть подсказку' : 'Подсказка'}
              </button>
            </div>
          </section>

          <section className="card filters-card">
            <div className="section-heading">
              <div>
                <span className="eyebrow">Настройки</span>
                <h2>Подбор задач</h2>
              </div>
            </div>

            <label className="field">
              <span>Тема</span>
              <select
                value={theme}
                onChange={(event) => handleThemeChange(event.target.value as ThemeFilter)}
                disabled={pending || loadingPuzzle}
              >
                <option value="all">Все темы</option>
                <option value="tactics">Тактика</option>
                <option value="pawn_endgame">Пешечные эндшпили</option>
                <option value="rook_endgame">Ладейные эндшпили</option>
              </select>
            </label>

            <label className="field">
              <span>Сложность</span>
              <select
                value={difficulty}
                onChange={(event) => {
                  const value = event.target.value;
                  handleDifficultyChange(
                    value === 'all' ? 'all' : (Number(value) as 1 | 2 | 3)
                  );
                }}
                disabled={pending || loadingPuzzle}
              >
                <option value="all">Любая</option>
                <option value="1">Лёгкая</option>
                <option value="2">Средняя</option>
                <option value="3">Сложная</option>
              </select>
            </label>

            <p className="filter-note">
              Фильтры применяются сразу. Задачи проверяются на сервере, поэтому счётчик попыток
              и рейтинг обновляются только после завершения позиции.
            </p>
          </section>
        </aside>
      </main>

      <StatsPanel stats={stats} loading={statsLoading} />

      <footer className="app-footer">
        <span>Гамбит · учебный проект</span>
        <span>Node.js · Express · SQLite · chess.js · React</span>
      </footer>
    </div>
  );
}
