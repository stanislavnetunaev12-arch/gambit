import type {
  DifficultyFilter,
  MoveResponse,
  Puzzle,
  Session,
  StartResponse,
  Stats,
  ThemeFilter,
  User
} from './types';

const TOKEN_KEY = 'gambit.token';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function storeToken(token: string) {
  try {
    window.localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Приватный режим браузера может запрещать localStorage — сессия проживёт до перезагрузки.
  }
}

export function clearStoredToken() {
  try {
    window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Игнорируем недоступное хранилище.
  }
}

async function request<T>(url: string, options: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(url, { ...options, headers });
  } catch {
    throw new ApiError('Нет связи с сервером. Проверьте, запущен ли backend.', 0);
  }

  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) {
    throw new ApiError(data.error ?? `Ошибка запроса (${response.status})`, response.status);
  }
  return data as T;
}

export const api = {
  async createGuest(nickname: string): Promise<Session> {
    return request<Session>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify({ nickname })
    });
  },

  async me(token: string): Promise<{ user: User }> {
    return request<{ user: User }>('/api/me', {}, token);
  },

  async listPuzzles(
    filters: { theme: ThemeFilter; difficulty: DifficultyFilter },
    token?: string
  ): Promise<{ puzzles: Puzzle[]; total: number }> {
    const params = new URLSearchParams({
      theme: filters.theme,
      difficulty: String(filters.difficulty)
    });
    return request<{ puzzles: Puzzle[]; total: number }>(`/api/puzzles?${params}`, {}, token);
  },

  async getPuzzle(id: number, token?: string): Promise<{ puzzle: Puzzle }> {
    return request<{ puzzle: Puzzle }>(`/api/puzzles/${id}`, {}, token);
  },

  async startPuzzle(id: number, token: string): Promise<StartResponse> {
    return request<StartResponse>(
      `/api/puzzles/${id}/start`,
      { method: 'POST' },
      token
    );
  },

  async move(
    puzzleId: number,
    attemptId: number,
    move: string,
    token: string
  ): Promise<MoveResponse> {
    return request<MoveResponse>(
      `/api/puzzles/${puzzleId}/move`,
      {
        method: 'POST',
        body: JSON.stringify({ attemptId, move })
      },
      token
    );
  },

  async stats(token: string): Promise<Stats> {
    return request<Stats>('/api/stats', {}, token);
  }
};
