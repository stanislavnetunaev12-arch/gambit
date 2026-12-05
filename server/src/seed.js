import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, transaction } from './db.js';
import { PUZZLES } from './seed-data.js';
import { validatePuzzle } from './chess-utils.js';

export function seedPuzzles({ force = false } = {}) {
  const count = Number(db.prepare('SELECT COUNT(*) AS count FROM puzzles').get().count);
  if (count > 0 && !force) {
    return { inserted: 0, skipped: true, total: count };
  }

  const insert = db.prepare(`
    INSERT INTO puzzles
      (title, fen, side_to_move, theme, difficulty, rating, solution, hint, explanation, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const now = new Date().toISOString();

  return transaction(() => {
    if (force) {
      db.exec('DELETE FROM attempts;');
      db.exec('DELETE FROM puzzles;');
    }

    for (const puzzle of PUZZLES) {
      validatePuzzle(puzzle);
      insert.run(
        puzzle.title,
        puzzle.fen,
        puzzle.sideToMove,
        puzzle.theme,
        puzzle.difficulty,
        puzzle.rating,
        JSON.stringify(puzzle.solution),
        puzzle.hint,
        puzzle.explanation,
        now
      );
    }

    return { inserted: PUZZLES.length, skipped: false, total: PUZZLES.length };
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const force = process.argv.includes('--force');
  try {
    const result = seedPuzzles({ force });
    if (result.skipped) {
      console.log(`База уже содержит ${result.total} задач. Используйте "npm run seed" для перезаписи.`);
    } else {
      console.log(`Добавлено задач: ${result.inserted}.`);
    }
  } catch (error) {
    console.error('Не удалось заполнить базу задач:', error.message);
    process.exitCode = 1;
  }
}
