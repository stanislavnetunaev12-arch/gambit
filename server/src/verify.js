import { PUZZLES } from './seed-data.js';
import { validatePuzzle } from './chess-utils.js';

const themeNames = {
  tactics: 'тактика',
  pawn_endgame: 'пешечный эндшпиль',
  rook_endgame: 'ладейный эндшпиль'
};

let failed = 0;
const stats = { tactics: 0, pawn_endgame: 0, rook_endgame: 0 };

console.log(`Проверка стартовых задач (${PUZZLES.length})\n`);

PUZZLES.forEach((puzzle, index) => {
  try {
    const { san } = validatePuzzle(puzzle);
    stats[puzzle.theme] += 1;
    console.log(
      `${String(index + 1).padStart(2, '0')}. OK  [${themeNames[puzzle.theme]}, ` +
        `сложность ${puzzle.difficulty}] ${puzzle.title}`
    );
    console.log(`    ${san.join(' ')}`);
  } catch (error) {
    failed += 1;
    console.error(`${String(index + 1).padStart(2, '0')}. ОШИБКА  ${puzzle.title}: ${error.message}`);
  }
});

console.log('\nИтог:');
console.log(`  тактика:            ${stats.tactics}`);
console.log(`  пешечные эндшпили:  ${stats.pawn_endgame}`);
console.log(`  ладейные эндшпили:  ${stats.rook_endgame}`);
console.log(`  ошибок:             ${failed}`);

if (failed > 0) process.exitCode = 1;
