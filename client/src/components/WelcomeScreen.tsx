import { useState, type FormEvent } from 'react';

interface WelcomeScreenProps {
  onCreate: (nickname: string) => Promise<void>;
}

export function WelcomeScreen({ onCreate }: WelcomeScreenProps) {
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onCreate(nickname.trim());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось создать профиль');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="welcome">
      <div className="welcome-glow welcome-glow-one" aria-hidden="true" />
      <div className="welcome-glow welcome-glow-two" aria-hidden="true" />
      <div className="welcome-mark" aria-hidden="true">
        ♞
      </div>

      <section className="welcome-card">
        <div className="brand brand-large">
          <span className="brand-icon" aria-hidden="true">
            ♞
          </span>
          <span className="brand-text">
            <strong>Гамбит</strong>
            <small>тренажёр задач и эндшпилей</small>
          </span>
        </div>

        <p className="eyebrow">Шахматы · тренировка · прогресс</p>
        <h1>
          Находите сильнейший ход.
          <span>Каждый раз.</span>
        </h1>
        <p className="welcome-lead">
          Тактические удары, пешечные и ладейные окончания. Позиции проверяются на сервере,
          а рейтинг меняется после каждой попытки.
        </p>

        <div className="feature-row">
          <div>
            <span>♜</span>
            <p>13 стартовых задач</p>
          </div>
          <div>
            <span>◎</span>
            <p>Рейтинг и история</p>
          </div>
          <div>
            <span>↻</span>
            <p>Без регистрации</p>
          </div>
        </div>

        <form className="join-form" onSubmit={handleSubmit}>
          <label htmlFor="nickname">Как вас называть?</label>
          <div className="join-row">
            <input
              id="nickname"
              value={nickname}
              onChange={(event) => setNickname(event.target.value)}
              placeholder="Например, Магнус"
              maxLength={24}
              autoComplete="nickname"
              autoFocus
            />
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? 'Создаём…' : 'Начать тренировку'}
            </button>
          </div>
        </form>

        {error && <div className="form-error">{error}</div>}

        <p className="welcome-note">
          Гостевой профиль без пароля. Прогресс сохраняется в локальной базе на сервере.
        </p>
      </section>

      <section className="welcome-preview" aria-label="Пример интерфейса">
        <div className="preview-top">
          <span className="preview-dot" />
          <span>Задача дня · Тактика</span>
          <span className="preview-badge">+12</span>
        </div>
        <div className="preview-board" aria-hidden="true">
          {Array.from({ length: 64 }).map((_, index) => {
            const row = Math.floor(index / 8);
            const column = index % 8;
            const light = (row + column) % 2 === 0;
            const pieces: Record<number, string> = {
              4: '♚',
              17: '♟',
              27: '♞',
              34: '♙',
              52: '♖',
              60: '♔'
            };
            return (
              <div key={index} className={light ? 'preview-light' : 'preview-dark'}>
                {pieces[index] ?? ''}
              </div>
            );
          })}
        </div>
        <div className="preview-status">
          <span>Мат в один ход</span>
          <strong>Ваш ход</strong>
        </div>
      </section>
    </main>
  );
}
