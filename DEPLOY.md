# Публикация «Гамбита» в интернете

Проект состоит из двух частей:

- **сервер** — Node.js + Express + SQLite, отдаёт API и собранный клиент;
- **клиент** — React/Vite, после `npm run build` лежит в `dist/`.

Для публикации нужен хостинг, который:

1. поддерживает **Node.js 24+** (используется встроенный `node:sqlite`);
2. умеет хранить файлы — база `chess-trainer.db` должна переживать перезапуски;
3. запускает **один постоянный процесс** (SQLite не любит несколько реплик).

Поэтому **Vercel, Netlify и GitHub Pages не подойдут** без переписывания backend
на внешнюю БД: там нет постоянного диска и долгоживущего Express-процесса.

Ниже три варианта: Railway (быстро), VPS (полный контроль) и Docker.

---

## Вариант 1. Railway — самый быстрый

Нужны аккаунт [Railway](https://railway.app) и репозиторий на GitHub.

### 1. Загрузить код на GitHub

В PowerShell:

```powershell
cd "C:\Users\HilloS\сайт"
git init
git add .
git commit -m "Гамбит: тренажёр шахматных задач"
git branch -M main
git remote add origin https://github.com/ВАШ_ЛОГИН/gambit.git
git push -u origin main
```

Перед этим создайте на GitHub пустой репозиторий `gambit` без README.
Папка `server/data/` и `node_modules/` уже исключены через `.gitignore`.

### 2. Создать проект в Railway

1. **New Project → Deploy from GitHub repo**.
2. Выберите репозиторий `gambit`.
3. В настройках сервиса укажите:
   - **Build Command:** `npm ci && npm run build`
   - **Start Command:** `npm start`
4. Добавьте переменные окружения:

   ```
   NODE_ENV=production
   DB_PATH=/data/chess-trainer.db
   ```

   `PORT` задавать не нужно — Railway передаёт его сам.

5. **Добавьте Volume** и смонтируйте его в `/data`.
   Это обязательно: без volume база будет удаляться при каждом деплое.

6. В **Settings → Networking** нажмите **Generate Domain**.
   Получите адрес вида `https://gambit-production.up.railway.app`.

### 3. Проверить

Откройте:

- `https://ваш-домен.up.railway.app` — интерфейс;
- `https://ваш-домен.up.railway.app/api/health` — должен вернуться `{"ok":true,...}`.

Зарегистрируйте гостя, решите задачу, обновите страницу — прогресс должен
сохраниться. После перезапуска сервиса база тоже должна остаться.

> Важно: не включайте несколько реплик (replicas) — все они будут писать в один
> SQLite-файл. Для этого проекта нужна одна реплика.

---

## Вариант 2. Свой VPS — надёжный и понятный

Подойдёт Ubuntu 24.04, 1 CPU / 1 ГБ RAM. Например, Timeweb, Beget, Hetzner,
DigitalOcean или reg.ru.

### 1. Домен и DNS

Купите домен и создайте A-запись:

```
gambit.example.com → IP_ВАШЕГО_СЕРВЕРА
```

Дождитесь обновления DNS (обычно 5–30 минут).

### 2. Подготовка сервера

```bash
ssh root@IP_ВАШЕГО_СЕРВЕРА

apt update && apt upgrade -y
apt install -y nginx sqlite3 curl

adduser --disabled-password --gecos "" gambit

curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt install -y nodejs

node -v   # должно быть v24.x или новее
```

### 3. Загрузка проекта

Проще всего через Git:

```bash
mkdir -p /opt/gambit /var/lib/gambit
chown -R gambit:gambit /opt/gambit /var/lib/gambit

sudo -u gambit git clone https://github.com/ВАШ_ЛОГИН/gambit.git /opt/gambit
cd /opt/gambit

sudo -u gambit npm ci
sudo -u gambit npm run build
```

Если репозиторий приватный, настройте SSH-ключ или используйте
`https://TOKEN@github.com/...`.

### 4. systemd-сервис

Создайте `/etc/systemd/system/gambit.service`:

```ini
[Unit]
Description=Gambit chess trainer
After=network.target

[Service]
Type=simple
User=gambit
Group=gambit
WorkingDirectory=/opt/gambit
Environment=NODE_ENV=production
Environment=HOST=127.0.0.1
Environment=PORT=3001
Environment=DB_PATH=/var/lib/gambit/chess-trainer.db
ExecStart=/usr/bin/node server/src/index.js
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

Запуск:

```bash
systemctl daemon-reload
systemctl enable --now gambit
systemctl status gambit --no-pager
```

Проверка API:

```bash
curl http://127.0.0.1:3001/api/health
```

`HOST=127.0.0.1` важен: сервер слушает только localhost, а наружу его отдаёт
Nginx. База будет лежать в `/var/lib/gambit/chess-trainer.db`.

### 5. Nginx

Создайте `/etc/nginx/sites-available/gambit`:

```nginx
server {
    listen 80;
    server_name gambit.example.com;

    client_max_body_size 1m;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Включите сайт:

```bash
ln -s /etc/nginx/sites-available/gambit /etc/nginx/sites-enabled/gambit
rm -f /etc/nginx/sites-enabled/default

nginx -t
systemctl reload nginx
```

Теперь сайт должен открываться по `http://gambit.example.com`.

### 6. HTTPS

```bash
apt install -y certbot python3-certbot-nginx
certbot --nginx -d gambit.example.com
```

Certbot сам получит сертификат и настроит редирект на HTTPS. Продление —
автоматическое, проверить можно так:

```bash
systemctl list-timers | grep certbot
```

### 7. Firewall

```bash
ufw allow OpenSSH
ufw allow "Nginx Full"
ufw enable
ufw status
```

Порт `3001` наружу открывать не нужно.

### 8. Обновление проекта

```bash
cd /opt/gambit
sudo -u gambit git pull
sudo -u gambit npm ci
sudo -u gambit npm run build
sudo systemctl restart gambit
```

Логи:

```bash
journalctl -u gambit -f
```

### 9. Резервные копии

Создайте `/usr/local/bin/gambit-backup.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail
mkdir -p /var/backups/gambit
sqlite3 /var/lib/gambit/chess-trainer.db \
  ".backup '/var/backups/gambit/chess-$(date +%F-%H%M).db'"
find /var/backups/gambit -type f -mtime +14 -delete
```

```bash
chmod +x /usr/local/bin/gambit-backup.sh
```

Добавьте в cron (каждый день в 3:30):

```bash
crontab -e
```

```cron
30 3 * * * /usr/local/bin/gambit-backup.sh
```

---

## Вариант 3. Docker

В проекте уже есть `Dockerfile` и `.dockerignore`.

### Локальная проверка

```bash
docker build -t gambit .
docker run -d --name gambit \
  -p 127.0.0.1:3001:3001 \
  -v gambit-data:/data \
  -e DB_PATH=/data/chess-trainer.db \
  --restart unless-stopped \
  gambit
```

Откройте `http://localhost:3001` или поставьте Nginx перед контейнером.

### Fly.io

```bash
fly launch --no-deploy
fly volumes create gambit_data --size 1
```

В `fly.toml` добавьте:

```toml
[mounts]
  source = "gambit_data"
  destination = "/data"
```

Задайте переменную и задеплойте:

```bash
fly secrets set DB_PATH=/data/chess-trainer.db
fly deploy
```

### Render

**Уже развёрнуто:**

- URL: <https://gambit-xfzp.onrender.com>
- Service ID: `srv-dc9sfsd9el5s73ffgff0`
- Регион Frankfurt, план Free, репозиторий публичный.
- Build: `npm ci && npm run build`, Start: `npm start`, healthcheck: `/api/health`.

Передеплой после изменений:

```bash
render deploys create srv-dc9sfsd9el5s73ffgff0
```

Ручной вариант:

1. **New → Web Service**, подключите GitHub-репозиторий.
2. Build Command: `npm ci && npm run build`.
3. Start Command: `npm start`.
4. Добавьте **Persistent Disk**, точку монтирования `/var/data`.
5. Переменная: `DB_PATH=/var/data/chess-trainer.db`.

На бесплатном тарифе Render постоянный диск может быть недоступен, а сервис
засыпает без трафика — проверяйте актуальные условия.

---

## Проверка после публикации

- [ ] `https://домен/api/health` возвращает `ok: true`.
- [ ] Открывается интерфейс, создаётся гостевой профиль.
- [ ] Задача решается, рейтинг и история обновляются.
- [ ] После перезагрузки страницы прогресс сохраняется.
- [ ] После перезапуска сервиса/сервера база не пропала.
- [ ] HTTPS работает, сертификат действителен.
- [ ] В репозиторий не попали `server/data/`, `node_modules/`, `.env`.

---

## Что важно знать перед публичным запуском

1. **SQLite и один процесс.** Не масштабируйте приложение горизонтально и не
   запускайте несколько контейнеров с одной базой. Для учебного проекта этого
   достаточно; для роста нужен PostgreSQL.
2. **Авторизация упрощённая.** Гостевой токен не имеет пароля и срока действия.
   Не используйте такую схему для чувствительных данных.
3. **Ограничьте злоупотребления.** Для публичного трафика добавьте rate limiting
   на `/api/auth/guest` и `/api/puzzles/:id/move`, например через
   `express-rate-limit`.
4. **Резервные копии.** SQLite — это файл. Настройте регулярный `.backup` и
   проверяйте восстановление.
5. **Секреты — только в переменных окружения.** Не коммитьте `.env`.
6. **Домен и HTTPS обязательны.** Без HTTPS токены из `localStorage` передаются
   открытым текстом.

---

## Самый короткий путь

1. Загрузить проект на GitHub.
2. В Railway: Deploy from GitHub → Build `npm ci && npm run build` →
   Start `npm start` → Volume в `/data` → `DB_PATH=/data/chess-trainer.db`.
3. Нажать Generate Domain и открыть сайт.

Этого достаточно, чтобы показать тренажёр в интернете.
