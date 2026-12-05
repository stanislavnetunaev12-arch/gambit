import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import { db, dbPath, transaction } from './db.js';
import { seedPuzzles } from './seed.js';
import {
  THEMES,
  moveSummary,
  moveToUci,
  parseSolution,
  parseUci,
  publicPuzzle,
  solutionToSan,
  uciToMove
} from './chess-utils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const app = express();
app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '16kb' }));

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function publicUser(row) {
  return {
    id: Number(row.id),
    nickname: row.nickname,
    rating: Number(row.rating),
    createdAt: row.created_at ?? row.createdAt
  };
}

function auth(req, res, next) {
  const header = req.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ error: 'Требуется авторизация' });
  }

  const user = db
    .prepare('SELECT id, nickname, rating, created_at FROM users WHERE token = ?')
    .get(token);

  if (!user) {
    return res.status(401).json({ error: 'Сессия не найдена. Создайте новый профиль.' });
  }

  req.user = user;
  req.token = token;
  next();
}

function serializeAttempt(row) {
  return {
    id: Number(row.id),
    fen: row.current_fen,
    turn: row.current_fen.split(' ')[1],
    moveIndex: Number(row.move_index),
    startedAt: row.started_at,
    status: row.status
  };
}

function secondsSince(startedAt) {
  const started = Date.parse(startedAt);
  if (!Number.isFinite(started)) return 0;
  return Math.max(1, Math.round((Date.now() - started) / 1000));
}

function calculateRating(userRating, puzzleRating, success, finishedCount) {
  const k = finishedCount < 30 ? 32 : 24;
  const expected = 1 / (1 + 10 ** ((puzzleRating - userRating) / 400));
  const raw = Math.round(k * ((success ? 1 : 0) - expected));
  const delta = success ? Math.max(5, raw) : Math.min(-5, raw);
  const rating = Math.max(100, Math.min(3000, userRating + delta));
  return { rating, delta: rating - userRating };
}

function finishedAttemptCount(userId) {
  return Number(
    db
      .prepare(
        "SELECT COUNT(*) AS count FROM attempts WHERE user_id = ? AND status IN ('solved', 'failed')"
      )
      .get(userId).count
  );
}

function getPuzzleRow(id) {
  return db.prepare('SELECT * FROM puzzles WHERE id = ?').get(id);
}

function getAttemptWithPuzzle(attemptId, userId) {
  return db
    .prepare(
      `SELECT a.*, p.title, p.theme, p.difficulty, p.side_to_move, p.fen AS puzzle_fen,
              p.solution, p.hint, p.explanation, p.rating AS puzzle_rating
         FROM attempts a
         JOIN puzzles p ON p.id = a.puzzle_id
        WHERE a.id = ? AND a.user_id = ?`
    )
    .get(attemptId, userId);
}

function updateRatingAndFinish({
  attemptId,
  userId,
  status,
  success,
  timeSpent,
  ratingDelta,
  fen,
  moves,
  newRating
}) {
  const now = new Date().toISOString();
  transaction(() => {
    db.prepare(
      `UPDATE attempts
          SET status = ?, success = ?, time_spent = ?, rating_delta = ?,
              current_fen = ?, moves = ?, finished_at = ?
        WHERE id = ?`
    ).run(status, success, timeSpent, ratingDelta, fen, JSON.stringify(moves), now, attemptId);
    db.prepare('UPDATE users SET rating = ? WHERE id = ?').run(
      Math.max(100, Math.min(3000, Number(newRating))),
      userId
    );
  });
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'gambit-chess-trainer', time: new Date().toISOString() });
});

app.post('/api/auth/guest', (req, res) => {
  let nickname = typeof req.body?.nickname === 'string' ? req.body.nickname : '';
  nickname = nickname
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!nickname) nickname = 'Гость';
  if ([...nickname].length > 24) {
    return res.status(400).json({ error: 'Никнейм не должен быть длиннее 24 символов' });
  }

  const token = crypto.randomBytes(24).toString('hex');
  const now = new Date().toISOString();
  const info = db
    .prepare('INSERT INTO users (nickname, token, rating, created_at) VALUES (?, ?, 1200, ?)')
    .run(nickname, token, now);
  const user = db
    .prepare('SELECT id, nickname, rating, created_at FROM users WHERE id = ?')
    .get(Number(info.lastInsertRowid));

  res.status(201).json({ token, user: publicUser(user) });
});

app.get('/api/me', auth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

app.get('/api/puzzles', (req, res) => {
  const theme = String(req.query.theme ?? 'all');
  const difficulty = String(req.query.difficulty ?? 'all');

  if (theme !== 'all' && !THEMES.includes(theme)) {
    return res.status(400).json({ error: 'Неизвестная тема' });
  }
  if (difficulty !== 'all' && !['1', '2', '3'].includes(difficulty)) {
    return res.status(400).json({ error: 'Сложность должна быть 1, 2, 3 или all' });
  }

  const conditions = [];
  const params = [];

  if (theme !== 'all') {
    conditions.push('theme = ?');
    params.push(theme);
  }
  if (difficulty !== 'all') {
    conditions.push('difficulty = ?');
    params.push(Number(difficulty));
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db
    .prepare(`SELECT * FROM puzzles ${where} ORDER BY theme, difficulty, id`)
    .all(...params)
    .map(publicPuzzle);

  res.json({ puzzles: rows, total: rows.length });
});

app.get('/api/puzzles/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Некорректный id задачи' });

  const puzzle = getPuzzleRow(id);
  if (!puzzle) return res.status(404).json({ error: 'Задача не найдена' });

  res.json({ puzzle: publicPuzzle(puzzle) });
});

app.post('/api/puzzles/:id/start', auth, (req, res) => {
  const puzzleId = parseId(req.params.id);
  if (!puzzleId) return res.status(400).json({ error: 'Некорректный id задачи' });

  const puzzle = getPuzzleRow(puzzleId);
  if (!puzzle) return res.status(404).json({ error: 'Задача не найдена' });

  const now = new Date().toISOString();
  const attempt = transaction(() => {
    db.prepare(
      "UPDATE attempts SET status = 'abandoned', finished_at = ? WHERE user_id = ? AND status = 'in_progress'"
    ).run(now, req.user.id);

    const info = db
      .prepare(
        `INSERT INTO attempts
           (user_id, puzzle_id, status, current_fen, move_index, moves, started_at)
         VALUES (?, ?, 'in_progress', ?, 0, '[]', ?)`
      )
      .run(req.user.id, puzzleId, puzzle.fen, now);

    return db.prepare('SELECT * FROM attempts WHERE id = ?').get(Number(info.lastInsertRowid));
  });

  res.status(201).json({
    puzzle: publicPuzzle(puzzle),
    attempt: serializeAttempt(attempt)
  });
});

app.post('/api/puzzles/:id/move', auth, (req, res) => {
  const puzzleId = parseId(req.params.id);
  if (!puzzleId) return res.status(400).json({ error: 'Некорректный id задачи' });

  const attemptId = Number(req.body?.attemptId);
  const moveInput = req.body?.move;

  if (!Number.isInteger(attemptId) || attemptId <= 0) {
    return res.status(400).json({ error: 'Некорректный attemptId' });
  }
  if (typeof moveInput !== 'string') {
    return res.status(400).json({ error: 'Ход должен быть строкой в формате UCI' });
  }

  const parsed = parseUci(moveInput);
  if (!parsed) {
    return res.status(422).json({ error: 'Ход должен быть в формате UCI, например e2e4' });
  }

  const attempt = getAttemptWithPuzzle(attemptId, req.user.id);
  if (!attempt) return res.status(404).json({ error: 'Попытка не найдена' });
  if (Number(attempt.puzzle_id) !== puzzleId) {
    return res.status(400).json({ error: 'Попытка относится к другой задаче' });
  }
  if (attempt.status !== 'in_progress') {
    return res.status(409).json({ error: 'Попытка уже завершена. Начните задачу заново.' });
  }

  const solution = parseSolution(attempt.solution);
  const moveIndex = Number(attempt.move_index);
  const expectedUci = solution[moveIndex];
  if (!expectedUci) throw new HttpError(500, 'В решении задачи закончились ходы');

  const fenBefore = attempt.current_fen;
  const game = new Chess(fenBefore);
  const piece = game.get(parsed.from);
  if (!piece) {
    return res.status(422).json({ error: 'На исходном поле нет фигуры' });
  }

  let promotion = parsed.promotion;
  if (piece.type === 'p' && ['1', '8'].includes(parsed.to[1]) && !promotion) {
    promotion = 'q';
  }

  let played;
  try {
    played = game.move({
      from: parsed.from,
      to: parsed.to,
      ...(promotion ? { promotion } : {})
    });
  } catch {
    return res.status(422).json({ error: 'Нелегальный ход для текущей позиции' });
  }

  if (!played) {
    return res.status(422).json({ error: 'Нелегальный ход для текущей позиции' });
  }

  const playedUci = moveToUci(played);
  const progressTotal = Math.ceil(solution.length / 2);
  const user = db.prepare('SELECT rating FROM users WHERE id = ?').get(req.user.id);

  if (playedUci !== expectedUci) {
    const expectedGame = new Chess(fenBefore);
    const expectedMove = expectedGame.move(uciToMove(expectedUci));
    const timeSpent = secondsSince(attempt.started_at);
    const { rating, delta } = calculateRating(
      Number(user.rating),
      Number(attempt.puzzle_rating),
      false,
      finishedAttemptCount(req.user.id)
    );
    const moves = [...parseSolution(attempt.moves), playedUci];
    updateRatingAndFinish({
      attemptId,
      userId: req.user.id,
      status: 'failed',
      success: 0,
      timeSpent,
      ratingDelta: delta,
      fen: game.fen(),
      moves,
      newRating: rating
    });

    return res.json({
      status: 'wrong',
      fen: game.fen(),
      turn: game.turn(),
      playerMove: moveSummary(played),
      expectedMove: moveSummary(expectedMove),
      explanation: attempt.explanation,
      solutionSan: solutionToSan(attempt.puzzle_fen, solution),
      ratingDelta: delta,
      rating,
      progress: {
        current: Math.min(progressTotal, Math.floor(moveIndex / 2) + 1),
        total: progressTotal
      },
      timeSpent
    });
  }

  const moves = [...parseSolution(attempt.moves), playedUci];
  const playerMove = moveSummary(played);
  const nextIndex = moveIndex + 1;

  if (nextIndex >= solution.length) {
    const timeSpent = secondsSince(attempt.started_at);
    const { rating, delta } = calculateRating(
      Number(user.rating),
      Number(attempt.puzzle_rating),
      true,
      finishedAttemptCount(req.user.id)
    );

    updateRatingAndFinish({
      attemptId,
      userId: req.user.id,
      status: 'solved',
      success: 1,
      timeSpent,
      ratingDelta: delta,
      fen: game.fen(),
      moves,
      newRating: rating
    });

    return res.json({
      status: 'solved',
      fen: game.fen(),
      turn: game.turn(),
      playerMove,
      explanation: attempt.explanation,
      solutionSan: solutionToSan(attempt.puzzle_fen, solution),
      ratingDelta: delta,
      rating,
      progress: { current: progressTotal, total: progressTotal },
      timeSpent
    });
  }

  const replyUci = solution[nextIndex];
  let reply;
  try {
    reply = game.move(uciToMove(replyUci));
  } catch {
    throw new HttpError(500, 'Некорректный ответ соперника в решении задачи');
  }
  moves.push(moveToUci(reply));
  const updatedIndex = nextIndex + 1;

  db.prepare(
    'UPDATE attempts SET current_fen = ?, move_index = ?, moves = ? WHERE id = ?'
  ).run(game.fen(), updatedIndex, JSON.stringify(moves), attemptId);

  res.json({
    status: 'correct',
    fen: game.fen(),
    turn: game.turn(),
    playerMove,
    opponentMove: moveSummary(reply),
    progress: {
      current: Math.floor(updatedIndex / 2),
      total: progressTotal
    },
    rating: Number(user.rating)
  });
});

app.get('/api/stats', auth, (req, res) => {
  const user = db
    .prepare('SELECT id, nickname, rating, created_at FROM users WHERE id = ?')
    .get(req.user.id);

  const totals = db
    .prepare(
      `SELECT COUNT(*) AS attempts,
              COALESCE(SUM(CASE WHEN success = 1 THEN 1 ELSE 0 END), 0) AS solved,
              AVG(CASE WHEN success = 1 THEN time_spent END) AS avg_time
         FROM attempts
        WHERE user_id = ? AND status IN ('solved', 'failed')`
    )
    .get(req.user.id);

  const attempts = Number(totals.attempts);
  const solved = Number(totals.solved);
  const avgTimeSeconds =
    totals.avg_time === null || totals.avg_time === undefined
      ? null
      : Math.round(Number(totals.avg_time));

  const recentRows = db
    .prepare(
      `SELECT a.id, a.success, a.time_spent, a.rating_delta, a.finished_at,
              p.id AS puzzle_id, p.title, p.theme, p.difficulty
         FROM attempts a
         JOIN puzzles p ON p.id = a.puzzle_id
        WHERE a.user_id = ? AND a.status IN ('solved', 'failed')
        ORDER BY a.finished_at DESC, a.id DESC
        LIMIT 10`
    )
    .all(req.user.id);

  const themeRows = db
    .prepare(
      `SELECT p.theme,
              COUNT(*) AS attempts,
              COALESCE(SUM(CASE WHEN a.success = 1 THEN 1 ELSE 0 END), 0) AS solved
         FROM attempts a
         JOIN puzzles p ON p.id = a.puzzle_id
        WHERE a.user_id = ? AND a.status IN ('solved', 'failed')
        GROUP BY p.theme`
    )
    .all(req.user.id);

  const byTheme = {};
  for (const row of themeRows) {
    const total = Number(row.attempts);
    const win = Number(row.solved);
    byTheme[row.theme] = {
      attempts: total,
      solved: win,
      successRate: total ? Math.round((win / total) * 1000) / 10 : 0
    };
  }

  res.json({
    user: publicUser(user),
    totals: {
      attempts,
      solved,
      successRate: attempts ? Math.round((solved / attempts) * 1000) / 10 : 0,
      avgTimeSeconds
    },
    byTheme,
    recent: recentRows.map((row) => ({
      id: Number(row.id),
      success: Boolean(Number(row.success)),
      timeSpent: Number(row.time_spent),
      ratingDelta: Number(row.rating_delta),
      finishedAt: row.finished_at,
      puzzle: {
        id: Number(row.puzzle_id),
        title: row.title,
        theme: row.theme,
        difficulty: Number(row.difficulty)
      }
    }))
  });
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Маршрут API не найден' });
});

const distDir = path.resolve(__dirname, '..', '..', 'dist');
const indexHtml = path.join(distDir, 'index.html');

if (fs.existsSync(indexHtml)) {
  app.use(express.static(distDir, { index: false }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    res.sendFile(indexHtml);
  });
} else {
  app.get('/', (req, res) => {
    res.json({
      service: 'gambit-chess-trainer',
      message: 'API работает. Для интерфейса запустите npm run dev или соберите клиент: npm run build.',
      docs: '/api/health'
    });
  });
}

app.use((req, res) => {
  res.status(404).json({ error: 'Не найдено' });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = Number(error.status) || 500;
  if (status >= 500) console.error(error);
  res.status(status).json({
    error: status >= 500 ? 'Внутренняя ошибка сервера' : error.message
  });
});

try {
  const seedResult = seedPuzzles();
  if (!seedResult.skipped) {
    console.log(`Стартовые задачи добавлены: ${seedResult.inserted}.`);
  }
} catch (error) {
  console.error('Не удалось подготовить базу задач:', error.message);
  process.exit(1);
}

function startListening() {
  console.log('');
  console.log('  Гамбит — тренажёр шахматных задач');
  console.log(`  API:      http://localhost:${PORT}/api`);
  console.log(`  Клиент:   http://localhost:5173 (режим разработки)`);
  console.log(`  База:     ${dbPath}`);
  console.log('');
}

const server = HOST ? app.listen(PORT, HOST, startListening) : app.listen(PORT, startListening);

function shutdown() {
  server.close(() => {
    try {
      db.close();
    } catch {
      // База уже закрыта — ничего страшного.
    }
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
