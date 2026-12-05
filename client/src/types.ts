export type Side = 'w' | 'b';
export type Theme = 'tactics' | 'pawn_endgame' | 'rook_endgame';
export type ThemeFilter = 'all' | Theme;
export type Difficulty = 1 | 2 | 3;
export type DifficultyFilter = 'all' | Difficulty;

export interface User {
  id: number;
  nickname: string;
  rating: number;
  createdAt?: string;
}

export interface Puzzle {
  id: number;
  title: string;
  fen: string;
  sideToMove: Side;
  theme: Theme;
  difficulty: Difficulty;
  rating: number;
  hint: string;
  playerMoves: number;
}

export interface MoveInfo {
  uci: string;
  san: string;
  from: string;
  to: string;
}

export interface Attempt {
  id: number;
  fen: string;
  turn: Side;
  moveIndex: number;
  startedAt: string;
  status: string;
}

export interface StartResponse {
  puzzle: Puzzle;
  attempt: Attempt;
}

export interface Progress {
  current: number;
  total: number;
}

export interface MoveResponse {
  status: 'correct' | 'solved' | 'wrong';
  fen: string;
  turn: Side;
  playerMove?: MoveInfo;
  opponentMove?: MoveInfo;
  expectedMove?: MoveInfo;
  explanation?: string;
  solutionSan?: string[];
  ratingDelta?: number;
  rating?: number;
  progress: Progress;
  timeSpent?: number;
}

export interface AttemptResult {
  type: 'solved' | 'wrong';
  explanation: string;
  solutionSan: string[];
  ratingDelta: number;
  rating: number;
  expectedMove?: MoveInfo;
  timeSpent?: number;
}

export interface Notice {
  type: 'correct' | 'info' | 'error';
  title: string;
  text?: string;
}

export interface ThemeStats {
  attempts: number;
  solved: number;
  successRate: number;
}

export interface AttemptHistory {
  id: number;
  success: boolean;
  timeSpent: number;
  ratingDelta: number;
  finishedAt: string;
  puzzle: {
    id: number;
    title: string;
    theme: Theme;
    difficulty: Difficulty;
  };
}

export interface Stats {
  user: User;
  totals: {
    attempts: number;
    solved: number;
    successRate: number;
    avgTimeSeconds: number | null;
  };
  byTheme: Partial<Record<Theme, ThemeStats>>;
  recent: AttemptHistory[];
}

export interface Session {
  token: string;
  user: User;
}
