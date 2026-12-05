#!/usr/bin/env node
/**
 * Сквозной smoke-тест API. Запускает сервер на отдельном порту
 * с временной базой, проходит сценарий гостя и удаляет базу.
 *
 * Использование: npm run smoke
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const port = Number(process.env.SMOKE_PORT) || 3123;
const base = `http://127.0.0.1:${port}`;
const dbPath = path.join(root, 'server', 'data', 'smoke-test.db');

for (const suffix of ['', '-wal', '-shm']) {
  fs.rmSync(dbPath + suffix, { force: true });
}
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

let passed = 0;
let failed = 0;

function check(name, condition, details = '') {
  if (condition) {
    passed += 1;
    console.log(`  OK   ${name}`);
  } else {
    failed += 1;
    console.error(`  FAIL ${name}${details ? ` — ${details}` : ''}`);
  }
}

async function request(url, options = {}) {
  const response = await fetch(base + url, options);
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { status: response.status, body };
}

function jsonOptions(method, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return { method, headers, body: body === undefined ? undefined : JSON.stringify(body) };
}

const child = spawn(process.execPath, ['server/src/index.js'], {
  cwd: root,
  env: { ...process.env, PORT: String(port), DB_PATH: dbPath },
  stdio: ['ignore', 'pipe', 'pipe']
});

let serverLog = '';
child.stdout.on('data', (chunk) => {
  serverLog += chunk.toString();
});
child.stderr.on('data', (chunk) => {
  serverLog += chunk.toString();
});

function stopServer() {
  if (!child.killed) child.kill('SIGTERM');
}

async function waitForServer() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Сервер завершился раньше времени:\n${serverLog}`);
    }
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) return;
    } catch {
      // Сервер ещё не поднялся — ждём.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Сервер не ответил за 20 секунд:\n${serverLog}`);
}

async function main() {
  await waitForServer();
  console.log('Сквозной тест API\n');

  const health = await request('/api/health');
  check('health отвечает ok', health.status === 200 && health.body?.ok === true);

  const all = await request('/api/puzzles');
  check('в базе 13 задач', all.status === 200 && all.body?.total === 13, `total=${all.body?.total}`);
  check('карточка списка не раскрывает решение', all.body?.puzzles?.[0] && !('solution' in all.body.puzzles[0]));

  const tactics = await request('/api/puzzles?theme=tactics');
  check('фильтр по тактике', tactics.body?.total === 5, `total=${tactics.body?.total}`);

  const hardPawns = await request('/api/puzzles?theme=pawn_endgame&difficulty=3');
  check(
    'фильтр по теме и сложности',
    hardPawns.body?.total === 1 && hardPawns.body?.puzzles?.[0]?.theme === 'pawn_endgame',
    `total=${hardPawns.body?.total}`
  );

  const badFilter = await request('/api/puzzles?theme=unknown');
  check('неизвестная тема отклоняется', badFilter.status === 400);

  const detail = await request('/api/puzzles/1');
  check(
    'карточка задачи содержит подсказку и не содержит решение',
    detail.status === 200 && detail.body?.puzzle?.hint && !('solution' in detail.body.puzzle)
  );

  const guest = await request('/api/auth/guest', jsonOptions('POST', { nickname: 'Тестер' }));
  const token = guest.body?.token;
  check(
    'гостевой профиль создаётся',
    guest.status === 201 && typeof token === 'string' && guest.body?.user?.rating === 1200
  );

  const me = await request('/api/me', { headers: { Authorization: `Bearer ${token}` } });
  check('GET /api/me возвращает пользователя', me.status === 200 && me.body?.user?.nickname === 'Тестер');

  const unauthorized = await request('/api/stats');
  check('статистика требует токен', unauthorized.status === 401);

  const start = await request('/api/puzzles/1/start', jsonOptions('POST', undefined, token));
  check(
    'задача стартует и создаёт попытку',
    start.status === 201 && start.body?.attempt?.id && start.body?.attempt?.fen,
    JSON.stringify(start.body)
  );

  const attemptId = start.body.attempt.id;

  const illegal = await request(
    '/api/puzzles/1/move',
    jsonOptions('POST', { attemptId, move: 'z9z8' }, token)
  );
  check('некорректный UCI отклоняется', illegal.status === 422);

  const wrong = await request(
    '/api/puzzles/1/move',
    jsonOptions('POST', { attemptId, move: 'g1f1' }, token)
  );
  check(
    'неверный ход завершает попытку и снижает рейтинг',
    wrong.status === 200 &&
      wrong.body?.status === 'wrong' &&
      wrong.body?.ratingDelta < 0 &&
      wrong.body?.expectedMove?.san === 'Qd8#',
    JSON.stringify(wrong.body?.status)
  );

  const finished = await request(
    '/api/puzzles/1/move',
    jsonOptions('POST', { attemptId, move: 'g1f1' }, token)
  );
  check('завершённая попытка не принимает ходы', finished.status === 409);

  const restart = await request('/api/puzzles/1/start', jsonOptions('POST', undefined, token));
  const solved = await request(
    '/api/puzzles/1/move',
    jsonOptions('POST', { attemptId: restart.body.attempt.id, move: 'd1d8' }, token)
  );
  check(
    'правильный ход решает задачу и повышает рейтинг',
    solved.status === 200 &&
      solved.body?.status === 'solved' &&
      solved.body?.ratingDelta > 0 &&
      solved.body?.solutionSan?.[0] === 'Qd8#',
    JSON.stringify(solved.body?.status)
  );

  const blackList = await request('/api/puzzles?theme=rook_endgame');
  const blackPuzzle = blackList.body.puzzles.find((item) => item.sideToMove === 'b');
  check('есть задача за чёрных', Boolean(blackPuzzle));

  if (blackPuzzle) {
    const blackStart = await request(
      `/api/puzzles/${blackPuzzle.id}/start`,
      jsonOptions('POST', undefined, token)
    );
    const blackSolved = await request(
      `/api/puzzles/${blackPuzzle.id}/move`,
      jsonOptions('POST', { attemptId: blackStart.body.attempt.id, move: 'd8d1' }, token)
    );
    check(
      'задача за чёрных решается ходом чёрных',
      blackSolved.status === 200 && blackSolved.body?.status === 'solved',
      JSON.stringify(blackSolved.body?.status)
    );
  }

  const promoPuzzle = all.body.puzzles.find((item) => item.title.includes('Пешка идёт'));
  check('есть задача с превращением пешки', Boolean(promoPuzzle));

  if (promoPuzzle) {
    const promoStart = await request(
      `/api/puzzles/${promoPuzzle.id}/start`,
      jsonOptions('POST', undefined, token)
    );
    for (const move of ['e5e6', 'e6e7']) {
      await request(
        `/api/puzzles/${promoPuzzle.id}/move`,
        jsonOptions('POST', { attemptId: promoStart.body.attempt.id, move }, token)
      );
    }
    const wrongPromotion = await request(
      `/api/puzzles/${promoPuzzle.id}/move`,
      jsonOptions('POST', { attemptId: promoStart.body.attempt.id, move: 'e7e8n' }, token)
    );
    check(
      'превращение в другую фигуру даёт разбор, а не 500',
      wrongPromotion.status === 200 &&
        wrongPromotion.body?.status === 'wrong' &&
        wrongPromotion.body?.expectedMove?.san === 'e8=Q+' &&
        wrongPromotion.body?.solutionSan?.length === 5,
      JSON.stringify({ status: wrongPromotion.status, body: wrongPromotion.body?.status })
    );

    const promoRestart = await request(
      `/api/puzzles/${promoPuzzle.id}/start`,
      jsonOptions('POST', undefined, token)
    );
    for (const move of ['e5e6', 'e6e7']) {
      await request(
        `/api/puzzles/${promoPuzzle.id}/move`,
        jsonOptions('POST', { attemptId: promoRestart.body.attempt.id, move }, token)
      );
    }
    const promotionSolved = await request(
      `/api/puzzles/${promoPuzzle.id}/move`,
      jsonOptions('POST', { attemptId: promoRestart.body.attempt.id, move: 'e7e8q' }, token)
    );
    check(
      'превращение в ферзя решает многоходовую задачу',
      promotionSolved.status === 200 &&
        promotionSolved.body?.status === 'solved' &&
        promotionSolved.body?.solutionSan?.length === 5 &&
        promotionSolved.body?.solutionSan?.[4]?.includes('Q'),
      JSON.stringify({ status: promotionSolved.status, body: promotionSolved.body?.status })
    );
  }

  const stats = await request('/api/stats', { headers: { Authorization: `Bearer ${token}` } });
  check(
    'статистика считает попытки и историю',
    stats.status === 200 &&
      stats.body?.totals?.attempts === 5 &&
      stats.body?.totals?.solved === 3 &&
      stats.body?.recent?.length === 5,
    JSON.stringify(stats.body?.totals)
  );

  console.log(`\nПройдено: ${passed}, провалено: ${failed}`);
}

try {
  await main();
} catch (error) {
  failed += 1;
  console.error(`\nОшибка выполнения: ${error.message}`);
} finally {
  stopServer();
  await new Promise((resolve) => setTimeout(resolve, 400));
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(dbPath + suffix, { force: true });
    } catch {
      // Windows иногда держит файл ещё мгновение — не критично.
    }
  }
}

process.exit(failed > 0 ? 1 : 0);
