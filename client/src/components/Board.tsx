import { useMemo } from 'react';
import type { Chess, Color, PieceSymbol } from 'chess.js';
import type { MoveInfo, Side } from '../types';

const GLYPHS: Record<PieceSymbol, string> = {
  k: '♚',
  q: '♛',
  r: '♜',
  b: '♝',
  n: '♞',
  p: '♟'
};

const PIECE_NAMES: Record<PieceSymbol, string> = {
  k: 'король',
  q: 'ферзь',
  r: 'ладья',
  b: 'слон',
  n: 'конь',
  p: 'пешка'
};

const COLOR_NAMES: Record<Color, string> = {
  w: 'белая',
  b: 'чёрная'
};

interface BoardProps {
  game: Chess;
  orientation: Side;
  interactive: boolean;
  selected: string | null;
  legalTargets: string[];
  lastMoves: MoveInfo[];
  checkSquare: string | null;
  onSquareClick: (square: string) => void;
  onDropMove: (from: string, to: string) => void;
}

export function Board({
  game,
  orientation,
  interactive,
  selected,
  legalTargets,
  lastMoves,
  checkSquare,
  onSquareClick,
  onDropMove
}: BoardProps) {
  const board = useMemo(() => game.board(), [game]);
  const targetSet = useMemo(() => new Set(legalTargets), [legalTargets]);
  const lastMoveMap = useMemo(() => {
    const map = new Map<string, 'player' | 'opponent'>();
    lastMoves.forEach((move, index) => {
      const role = index === 0 ? 'player' : 'opponent';
      map.set(move.from, role);
      map.set(move.to, role);
    });
    return map;
  }, [lastMoves]);

  const files = orientation === 'w' ? ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] : ['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a'];
  const ranks = orientation === 'w' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
  const turn = game.turn();

  return (
    <div className="board-shell">
      <div className="board" aria-label="Шахматная доска">
        {ranks.map((rank, rowIndex) =>
          files.map((file, columnIndex) => {
            const square = `${file}${rank}`;
            const cell = board[8 - rank][file.charCodeAt(0) - 97];
            const actualFileIndex = file.charCodeAt(0) - 97;
            const isLight = (actualFileIndex + rank) % 2 === 0;
            const isTarget = targetSet.has(square);
            const isLast = lastMoveMap.get(square);
            const canDrag = Boolean(
              interactive && cell && cell.color === turn && cell.color === game.turn()
            );

            const classes = ['square', isLight ? 'light' : 'dark'];
            if (isTarget) classes.push(cell ? 'target-capture' : 'target');
            if (isLast === 'player') classes.push('last-player');
            if (isLast === 'opponent') classes.push('last-opponent');
            if (selected === square) classes.push('selected');
            if (checkSquare === square) classes.push('in-check');

            return (
              <button
                key={square}
                type="button"
                className={classes.join(' ')}
                onClick={() => onSquareClick(square)}
                onDragOver={(event) => {
                  if (!interactive) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                }}
                onDrop={(event) => {
                  if (!interactive) return;
                  event.preventDefault();
                  const from = event.dataTransfer.getData('text/plain');
                  if (from && from !== square) onDropMove(from, square);
                }}
                aria-label={
                  cell
                    ? `${square}, ${COLOR_NAMES[cell.color]} ${PIECE_NAMES[cell.type]}`
                    : `${square}, пустое поле`
                }
              >
                {cell && (
                  <span
                    className={`piece piece-${cell.color}${canDrag ? ' can-drag' : ''}`}
                    draggable={canDrag}
                    onDragStart={(event) => {
                      if (!canDrag) {
                        event.preventDefault();
                        return;
                      }
                      event.dataTransfer.setData('text/plain', square);
                      event.dataTransfer.effectAllowed = 'move';
                      onSquareClick(square);
                    }}
                    aria-hidden="true"
                  >
                    {GLYPHS[cell.type]}
                  </span>
                )}
                {columnIndex === 0 && <span className="coord coord-rank">{rank}</span>}
                {rowIndex === 7 && <span className="coord coord-file">{file}</span>}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
