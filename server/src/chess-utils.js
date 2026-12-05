import { Chess } from 'chess.js';

export const THEMES = ['tactics', 'pawn_endgame', 'rook_endgame'];
export const UCI_RE = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/;

export function parseUci(uci) {
  if (typeof uci !== 'string') return null;
  const match = uci.trim().toLowerCase().match(UCI_RE);
  if (!match) return null;
  return {
    from: match[1],
    to: match[2],
    promotion: match[3]
  };
}

export function uciToMove(uci) {
  const parsed = parseUci(uci);
  if (!parsed) throw new Error(`Некорректный UCI-ход: ${uci}`);
  const move = { from: parsed.from, to: parsed.to };
  if (parsed.promotion) move.promotion = parsed.promotion;
  return move;
}

export function moveToUci(move) {
  return `${move.from}${move.to}${move.promotion ?? ''}`;
}

export function moveSummary(move) {
  return {
    uci: moveToUci(move),
    san: move.san,
    from: move.from,
    to: move.to
  };
}

export function parseSolution(value) {
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function publicPuzzle(row) {
  const solution = parseSolution(row.solution);
  return {
    id: Number(row.id),
    title: row.title,
    fen: row.fen,
    sideToMove: row.side_to_move,
    theme: row.theme,
    difficulty: Number(row.difficulty),
    rating: Number(row.rating),
    hint: row.hint,
    playerMoves: Math.ceil(solution.length / 2)
  };
}

export function solutionToSan(fen, solution) {
  const game = new Chess(fen);
  const result = [];
  for (const uci of solution) {
    const move = game.move(uciToMove(uci));
    result.push(move.san);
  }
  return result;
}

export function validatePuzzle(puzzle) {
  for (const field of ['title', 'fen', 'sideToMove', 'theme', 'solution', 'hint', 'explanation']) {
    if (!puzzle[field]) throw new Error(`Не заполнено поле "${field}"`);
  }
  if (!THEMES.includes(puzzle.theme)) throw new Error(`Неизвестная тема: ${puzzle.theme}`);
  if (![1, 2, 3].includes(puzzle.difficulty)) throw new Error('Сложность должна быть 1, 2 или 3');
  if (!Array.isArray(puzzle.solution) || puzzle.solution.length === 0) {
    throw new Error('Решение должно быть непустым массивом UCI-ходов');
  }
  if (puzzle.solution.length % 2 === 0) {
    throw new Error('Решение должно заканчиваться ходом игрока (нечётное число полуходов)');
  }

  const game = new Chess(puzzle.fen);
  if (game.turn() !== puzzle.sideToMove) {
    throw new Error(`Сторона хода в FEN (${game.turn()}) не совпадает с sideToMove (${puzzle.sideToMove})`);
  }

  const san = [];
  for (const [index, uci] of puzzle.solution.entries()) {
    const parsed = parseUci(uci);
    if (!parsed) throw new Error(`Некорректный UCI-ход #${index + 1}: ${uci}`);
    const move = game.move(uciToMove(uci));
    san.push(move.san);
  }

  return { game, san };
}
