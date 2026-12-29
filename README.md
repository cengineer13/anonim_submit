# KIUF Anonymous Feedback Portal

**English** | [O‘zbekcha](#kiuf-anonim-murojaatlar-portali)

A web portal for sending anonymous suggestions, complaints and other messages to Korea International University in Ferghana (KIUF). Messages arrive from the website or from a Telegram bot, are stored in one admin panel, and can be forwarded to a staff Telegram group.

## How it works

```mermaid
flowchart LR
    W[Website form] --> P[Portal<br/>Node.js + PostgreSQL]
    B[Feedback Telegram bot] -->|Bot API| P
    P --> A[Admin panel]
    P -->|if enabled| G[Staff Telegram group]
    G -->|status buttons| P
```

Every message is saved in the portal first. The Telegram group is notified only after that, so a Telegram outage never loses a message.

## Features

**Public website**
- Three message types: suggestion, complaint, other
- Uzbek, Korean and English interface
- Configurable spam limit (number of messages per number of minutes)

**Admin panel**
- Separate menus: New, Reviewed, Archive, Useless
- Search and filters by text, type, year, month and date range
- Reviewed messages move to the archive automatically after 6 months
- Permanent deletion from Archive and Useless: one by one, selected, or all
- Statistics by month and year, Excel (`.xlsx`) reports
- Settings for Telegram, the spam limit, login, password and the panel address

**Telegram**
- *Incoming bot:* an external bot submits messages through an HTTP API
- *Outgoing bot:* new messages are posted to a staff group with **Reviewed** and **Useless** buttons
- Only the Telegram user IDs listed in the settings can use the buttons

![Messages in the staff group](docs/telegram-namuna.png)

## Technology

Node.js, Express 4, PostgreSQL, plain HTML/CSS/JavaScript. There is no build step.

## Getting started

Requirements: Node.js 18 or newer and PostgreSQL 12 or newer.

1. Install the dependencies:
   ```bash
   npm install
   ```
2. Create an empty PostgreSQL database.
3. Create a `.env` file in the project root:
   ```env
   PORT=4005
   DATABASE_URL=postgres://USER:PASSWORD@localhost:5432/DATABASE
   JWT_SECRET=a-long-random-string
   INITIAL_ADMIN_PASSWORD=a-strong-password
   ```
   To generate a secret: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
4. Start the server:
   ```bash
   npm start
   ```

Tables and new columns are created automatically. The website opens at `http://localhost:4005`, and the admin panel address is printed in the console. Sign in as `admin` with `INITIAL_ADMIN_PASSWORD`, then change the password and the panel address in the settings.

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `JWT_SECRET` | Yes | Key for signing admin sessions |
| `INITIAL_ADMIN_PASSWORD` | First start | Password of the first admin |
| `PORT` | No | Port, `4005` by default |
| `HOST` | No | Listening address, `127.0.0.1` by default |

## Connecting Telegram

Use **two different bots**. Both are configured in the admin panel settings.

- **Incoming bot:** enter its token and enable it. The bot's own program must send messages to the portal as described in the [Bot API documentation](docs/BOT_API.md) (in Uzbek).
- **Outgoing bot:** add the bot to the group, then enter its token, the group chat ID and the user IDs allowed to press the buttons. This bot must not have a webhook.

## API

| Method and path | Access | Purpose |
|---|---|---|
| `POST /api/feedback` | Public | Send a message from the website |
| `GET /api/bot/status` | Bot token | Check the bot connection |
| `POST /api/bot/feedback` | Bot token | Send a message from the bot |
| `POST /api/admin/login` | Login and password | Get an admin session |
| `/api/admin/*` | Admin session | Messages, statistics, reports and settings |

## Production

Run the app behind a reverse proxy with HTTPS. Example for nginx:

```nginx
location ^~ / {
    proxy_pass http://127.0.0.1:4005;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}

access_log off;
error_log /dev/null crit;
```

Run a single instance of the app: spam counters are kept in memory, and only one process can read the button presses of a bot.

To reset a forgotten admin password:

```bash
read -s -p "New password: " NEW_ADMIN_PASSWORD; echo; export NEW_ADMIN_PASSWORD
NEW_ADMIN_USERNAME=admin node scripts/reset-admin.js
unset NEW_ADMIN_PASSWORD
```

## Privacy and security

- The app does not store the sender's identity, IP address or device data. IP addresses are held only in memory for the spam limit.
- Web servers log IP addresses by default. Turn these logs off, as shown above, to keep the promise of anonymity.
- When group notifications are enabled, the message text is sent to Telegram.
- Passwords are hashed with bcrypt, login attempts are limited, and changing the password ends all sessions.
- The incoming bot's token is stored only as a hash. The outgoing bot's token is stored in the database as is, so protect the database and its backups.
- Never commit `.env` or database dumps.

## Project structure

```
server.js            Entry point
public/              Public website
views/admin.html     Admin panel
src/config/          Database connection and schema
src/controllers/     Request handlers
src/middlewares/     Authentication and rate limits
src/routes/          API routes
src/services/        Telegram, Excel, archive and time logic
scripts/             Admin password reset
docs/                Bot API documentation
```

---

# KIUF Anonim Murojaatlar Portali

[English](#kiuf-anonymous-feedback-portal) | **O‘zbekcha**

Farg‘onadagi Koreya Xalqaro Universitetiga (KIUF) taklif, shikoyat va boshqa murojaatlarni anonim yuborish uchun veb-portal. Murojaatlar sayt yoki Telegram bot orqali keladi, bitta admin panelda saqlanadi va xodimlarning Telegram guruhiga ham yuborilishi mumkin.

## Qanday ishlaydi

```mermaid
flowchart LR
    W[Saytdagi forma] --> P[Portal<br/>Node.js + PostgreSQL]
    B[Murojaat qabul qiluvchi bot] -->|Bot API| P
    P --> A[Admin panel]
    P -->|yoqilgan bo‘lsa| G[Xodimlar Telegram guruhi]
    G -->|holat tugmalari| P
```

Har bir murojaat avval portalda saqlanadi, guruhga shundan keyin yuboriladi. Shuning uchun Telegram ishlamay qolsa ham murojaat yo‘qolmaydi.

## Imkoniyatlar

**Ommaviy sayt**
- Uch turdagi murojaat: taklif, shikoyat, boshqa
- O‘zbek, koreys va ingliz tillari
- Sozlanadigan spam cheklovi (necha daqiqada nechta murojaat)

**Admin panel**
- Alohida menyular: Murojaatlar, Ko‘rib chiqilganlar, Arxiv, Foydasiz
- Matn, tur, yil, oy va sana oralig‘i bo‘yicha qidiruv
- Ko‘rib chiqilganiga 6 oy bo‘lgan murojaatlar avtomatik arxivlanadi
- Arxiv va Foydasiz menyularidan butunlay o‘chirish: bittalab, tanlab yoki barchasini
- Oylar va yillar bo‘yicha statistika, Excel (`.xlsx`) hisobot
- Telegram, spam cheklovi, login, parol va panel manzili sozlamalari

**Telegram**
- *Kiruvchi bot:* tashqi bot murojaatlarni HTTP API orqali yuboradi
- *Chiquvchi bot:* yangi murojaatlar guruhga **Ko‘rib chiqildi** va **Foydasiz** tugmalari bilan yuboriladi
- Tugmalarni faqat sozlamalarda Telegram ID raqami kiritilgan odamlar ishlata oladi

![Xodimlar guruhidagi xabarlar](docs/telegram-namuna.png)

## Texnologiyalar

Node.js, Express 4, PostgreSQL, oddiy HTML/CSS/JavaScript. Alohida yig‘ish (build) bosqichi yo‘q.

## Ishga tushirish

Talablar: Node.js 18 yoki yangiroq, PostgreSQL 12 yoki yangiroq.

1. Kutubxonalarni o‘rnating:
   ```bash
   npm install
   ```
2. Bo‘sh PostgreSQL bazasini yarating.
3. Loyiha papkasida `.env` faylini yarating:
   ```env
   PORT=4005
   DATABASE_URL=postgres://USER:PASSWORD@localhost:5432/DATABASE
   JWT_SECRET=uzun-tasodifiy-matn
   INITIAL_ADMIN_PASSWORD=kuchli-parol
   ```
   Maxfiy kalit yaratish: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
4. Serverni ishga tushiring:
   ```bash
   npm start
   ```

Jadvallar va yangi ustunlar avtomatik yaratiladi. Sayt `http://localhost:4005` da ochiladi, admin panel manzili konsolda ko‘rsatiladi. `admin` logini va `INITIAL_ADMIN_PASSWORD` paroli bilan kiring, so‘ng sozlamalarda parol va panel manzilini almashtiring.

| O‘zgaruvchi | Majburiymi | Tavsifi |
|---|---|---|
| `DATABASE_URL` | Ha | PostgreSQL ulanish manzili |
| `JWT_SECRET` | Ha | Admin sessiyalarini imzolash kaliti |
| `INITIAL_ADMIN_PASSWORD` | Birinchi ishga tushirishda | Birinchi admin paroli |
| `PORT` | Yo‘q | Port, odatda `4005` |
| `HOST` | Yo‘q | Tinglanadigan manzil, odatda `127.0.0.1` |

## Telegramni ulash

**Ikki xil bot** ishlating. Ikkalasi ham admin panel sozlamalarida ulanadi.

- **Kiruvchi bot:** tokenini kiriting va yoqing. Botning o‘z dasturi murojaatlarni [Bot API hujjati](docs/BOT_API.md) bo‘yicha portalga yuborishi kerak.
- **Chiquvchi bot:** botni guruhga qo‘shing, so‘ng tokenini, guruhning Chat ID raqamini va tugmalarni bosa oladiganlarning Telegram ID raqamlarini kiriting. Bu botda webhook bo‘lmasligi kerak.

## API

| Metod va manzil | Ruxsat | Vazifasi |
|---|---|---|
| `POST /api/feedback` | Ochiq | Saytdan murojaat yuborish |
| `GET /api/bot/status` | Bot tokeni | Bot ulanishini tekshirish |
| `POST /api/bot/feedback` | Bot tokeni | Botdan murojaat yuborish |
| `POST /api/admin/login` | Login va parol | Admin sessiyasini olish |
| `/api/admin/*` | Admin sessiyasi | Murojaatlar, statistika, hisobot va sozlamalar |

## Serverda ishlatish

Dasturni HTTPS yoqilgan reverse proxy orqasida ishlating. Nginx uchun namuna:

```nginx
location ^~ / {
    proxy_pass http://127.0.0.1:4005;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}

access_log off;
error_log /dev/null crit;
```

Dasturning faqat bitta nusxasini ishga tushiring: spam hisobi xotirada saqlanadi, bot tugmalarini esa bir vaqtda faqat bitta jarayon o‘qiy oladi.

Unutilgan admin parolini tiklash:

```bash
read -s -p "Yangi parol: " NEW_ADMIN_PASSWORD; echo; export NEW_ADMIN_PASSWORD
NEW_ADMIN_USERNAME=admin node scripts/reset-admin.js
unset NEW_ADMIN_PASSWORD
```

## Maxfiylik va xavfsizlik

- Dastur yuboruvchining shaxsi, IP manzili yoki qurilma ma’lumotlarini saqlamaydi. IP manzil faqat spam cheklovi uchun vaqtincha xotirada turadi.
- Veb-serverlar odatda IP manzillarni logga yozadi. Anonimlik va’dasi bajarilishi uchun bu loglarni yuqoridagidek o‘chiring.
- Guruh xabarnomalari yoqilsa, murojaat matni Telegramga yuboriladi.
- Parollar bcrypt bilan xeshlanadi, kirish urinishlari cheklangan, parol o‘zgarsa barcha sessiyalar tugaydi.
- Kiruvchi bot tokenining faqat xeshi saqlanadi. Chiquvchi bot tokeni bazada ochiq holda turadi, shuning uchun baza va uning zaxira nusxalarini himoyalang.
- `.env` va baza nusxalarini hech qachon GitHub’ga yuklamang.

## Loyiha tuzilishi

```
server.js            Dasturning boshlanish nuqtasi
public/              Ommaviy sayt
views/admin.html     Admin panel
src/config/          Baza ulanishi va jadvallar
src/controllers/     So‘rovlarni qayta ishlash
src/middlewares/     Avtorizatsiya va cheklovlar
src/routes/          API manzillari
src/services/        Telegram, Excel, arxiv va vaqt bilan ishlash
scripts/             Admin parolini tiklash
docs/                Bot API hujjati
```
