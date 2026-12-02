<div align="center">

# Sohify

**An ad-free, full-stack web music player with a private audio vault, role-based Artist publishing, Admin Hub moderation, and real-time platform stats.**

[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-5-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose-47A248?style=flat-square&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Supabase Storage](https://img.shields.io/badge/Supabase-Storage-3ECF8E?style=flat-square&logo=supabase&logoColor=white)](https://supabase.com/storage)

[Features](#features) · [Roles & Moderation](#roles--moderation) · [Shortcuts](#keyboard-shortcuts) · [Setup](#getting-started) · [Email & Render](#email-configuration-smtp--https) · [API](#api-reference)

</div>

---

## Overview

**Sohify** is a full-stack music streaming platform built with Express 5, MongoDB, Supabase Storage, and vanilla JavaScript. Listeners can stream the verified public catalog without an account or sign in to upload private tracks, build shareable playlists, like songs, and track listening history.

Administrators manage the catalog and user community from the built-in **Admin Hub** (`#/admin`)—promoting Listeners to **Artists**, moderating public track submissions, editing catalog metadata/files, and suspending or blocking accounts.

---

## Features

### Web Player & Listening Experience
- **Guest & Member Playback**: Browse and stream all verified public songs immediately, or sign in for full library sync.
- **Discovery**: Mood filters (`All`, `Trending`, `Synth & Electronic`, `Chill & Lofi`, `Acoustic`, `Favorites`, `My uploads`), curated mixes, and instant search across titles, artists, and albums.
- **Full Audio Controls**: Seek bar, volume control, mute, shuffle, repeat (`Off → All → One`), playback speed (`0.5×` to `2×`), sleep timer (`15`, `30`, `45`, `60` minutes or end of song), queue drawer (`Play next`, `Add to queue`), fullscreen Now Playing view, and Media Session integration.
- **Responsive UI**: Desktop sidebar layout that collapses cleanly into a mobile drawer and compact bottom player bar.

### Private Vault & Shareable Playlists
- **Personal Uploads (`#/uploads`)**: Any logged-in user can upload audio files (`MP3`, `WAV`, `FLAC`, `M4A`, `OGG`, `AAC`, max `50 MB`) with optional custom cover art to their private vault (`Only me`).
- **Owner Deletion**: Any user can permanently delete their own uploaded private songs from their vault, playlists, likes, and storage (private tracks remain hidden from other users and protected from non-owner edits or deletions).
- **Playlists**: Create, edit (name, description, cover art), toggle public/private visibility, add/remove tracks, and share directly via `/Dashboard?playlist=<id>`.

### Real-Time Landing Page Counters
- Displays live **Registered users** and **Public songs** (counting admin-verified catalog tracks) on `/` via `GET /api/stats` and Server-Sent Events (`GET /api/stats/stream`), with automatic polling fallback.

### Authentication & Security
- **6-Digit Email OTP Verification**: Required for sign-up with bcrypt password hashing, 15-minute expiry, 45-second resend cooldown, and 5-attempt lockout protection.
- **Sessions**: HMAC-SHA256 signed `httpOnly` cookie + Bearer tokens supporting default 24-hour sessions and 30-day **Remember me** sessions, automatically invalidated on password change or account restriction.
- **3-Step Password Reset & 2-Step Password Change**: Dedicated OTP reset flow on `/Login` plus identity-verified password updates inside the player.
- **Multi-Provider Email Delivery**: Supports HTTPS webhooks (Google Apps Script), Brevo API, Resend API, and Gmail/SMTP with IPv4 forcing and `465 → 587` fallback, plus optional separate credentials for sign-up vs. password reset emails.

---

## Roles & Moderation

| Role | Capabilities |
| :--- | :--- |
| **Guest** | Browse and stream verified public songs and shared playlists |
| **Listener** | All Guest features + likes, playlists, recent history, custom avatar, upload and delete own **private** songs |
| **Artist** | All Listener features + upload songs for **Everyone** (submitted as `pending` until verified by an Admin) |
| **Admin** | Access **Admin Hub (`#/admin`)** to publish instant public tracks, verify/reject/edit/delete public songs, promote/demote **Artists**, and suspend/block/restore non-admin users |

### Account Moderation Behavior
- **Suspend**: Blocks sign-in and invalidates active sessions either for a selected duration (`24h`, `3d`, `7d`, `30d`)—auto-restoring when the timestamp expires—or indefinitely until unsuspended.
- **Block**: Permanently prevents sign-in, active sessions, password reset requests, and re-registration until unblocked by an Admin.

---

## Keyboard Shortcuts

Available in the web player (`/Dashboard`) when not typing in an input or modal:

| Key | Action |
| :--- | :--- |
| `Space` | Play / pause |
| `←` / `→` | Seek backward / forward 5 seconds |
| `Shift` + `←` / `→` | Previous / next song |
| `↑` / `↓` | Volume up / down (5%) |
| `M` | Mute / unmute |
| `S` | Toggle shuffle |
| `R` | Cycle repeat (`Off → All → One`) |
| `L` | Like / unlike current song |
| `Q` | Toggle queue drawer |
| `/` | Focus search bar |
| `?` | Open shortcuts dialog |
| `Esc` | Close active menu, overlay, queue drawer, or sidebar |

---

## Tech Stack

- **Backend**: Node.js, Express 5, Mongoose (MongoDB), Multer (memory uploads)
- **Storage**: Supabase Storage (`audio`, `covers`, `avatars` folders in a configured bucket)
- **Auth & Security**: `bcryptjs`, Node `crypto` (HMAC-SHA256 tokens, CSPRNG 6-digit OTPs)
- **Email**: `nodemailer` (SMTP) + native `fetch` HTTPS transport (Google Apps Script webhook, Brevo API, Resend API)
- **Frontend**: Vanilla HTML5, CSS3, ES6+ JavaScript, Font Awesome 6, Google Fonts (`Inter`, `Plus Jakarta Sans`), Server-Sent Events (`EventSource`)

---

## Project Structure

```text
Sohify/
├── package.json
├── README.md
├── Server/
│   ├── server.js            # Express app, auth/OTP flows, songs, playlists, SSE stats, Admin API
│   ├── schema.js            # Mongoose schemas (User, Song, Playlist, EmailVerification, PasswordReset)
│   └── mailer.js            # HTTPS webhook / Brevo / Resend / SMTP mailer with dual-sender support
└── public/
    ├── index.html           # Landing page with live user & public song counters
    ├── style.css
    ├── script.js
    ├── favicon.svg
    ├── Dashboard/           # Web player & Admin Hub (#/admin)
    │   ├── index.html
    │   ├── style.css
    │   └── script.js
    ├── Login/               # Sign-in, 30-day session resume & 3-step forgot password
    │   ├── index.html
    │   ├── style.css
    │   └── script.js
    ├── Sign-Up/             # Registration & 6-digit email confirmation flow
    │   ├── index.html
    │   ├── style.css
    │   └── script.js
    └── Terms/               # Terms & Conditions page
        ├── index.html
        └── style.css
```

---

## Getting Started

### Prerequisites

- **Node.js** 18+
- **MongoDB** instance or MongoDB Atlas cluster
- **Supabase** project with a public Storage bucket (e.g. `sohify`)

### 1. Clone & Install

```bash
git clone https://github.com/Sohidul-Islam-2004/Sohify.git
cd Sohify
npm install
```

### 2. Configure Environment Variables

Create `Server/.env` with your database, storage, session, and email settings:

```env
PORT=5000
DB_URL=mongodb+srv://<user>:<password>@<cluster>/<dbname>

SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_KEY=<your-supabase-service-or-anon-key>
SUPABASE_BUCKET=<your-storage-bucket-name>

# Recommended in production
SESSION_SECRET=<long-random-secret>
```

See [Email Configuration](#email-configuration-smtp--https) below for email variables. If no email provider is configured, verification codes are logged to the server console for local development.

### 3. Run the Server

```bash
# Development (with nodemon)
npm run dev

# Production
npm start
```

Open `http://localhost:5000` in your browser.

### Creating an Admin Account

New accounts created through `/Sign-Up` default to the `Listener` role (`isAdmin: false`, `isArtist: false`). To set your first Admin:

1. Sign up and verify your account normally through `/Sign-Up`.
2. Update your user document in MongoDB (Compass / Atlas / `mongosh`) to set `"isAdmin": true`.
3. Refresh `/Dashboard` — **Admin Hub** (`#/admin`) will appear in the sidebar and top bar, where you can manage users, promote Artists, and moderate songs.

---

## Email Configuration (SMTP & HTTPS)

`Server/mailer.js` checks providers in priority order so deployments work on both standard hosts and platforms that restrict outbound SMTP ports (such as Render Free tier):

1. **HTTPS Webhook** (`EMAIL_WEBHOOK_URL` + optional `EMAIL_WEBHOOK_SECRET`, e.g., Google Apps Script Web App over port 443)
2. **Brevo API** (`BREVO_API_KEY` + `BREVO_SENDER_EMAIL` or `EMAIL_FROM` / `EMAIL_USER`)
3. **Resend API** (`RESEND_API_KEY` + `RESEND_FROM`)
4. **SMTP** (`EMAIL_USER` / `GMAIL_USER` + `EMAIL_PASS` / `GMAIL_APP_PASSWORD`, optional `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` — forces IPv4 and automatically retries `465 → 587`)
5. **Console Simulation** (prints OTP codes in server logs if unconfigured)

### Optional Separate Sender for Password Reset Emails

Every provider supports an optional `RESET_*` override for forgot-password OTP emails (falling back to the primary sender if omitted):

- Webhook: `RESET_EMAIL_WEBHOOK_URL`, `RESET_EMAIL_WEBHOOK_SECRET`
- Brevo: `RESET_BREVO_API_KEY`, `RESET_BREVO_SENDER_EMAIL`
- Resend: `RESET_RESEND_API_KEY`, `RESET_RESEND_FROM`
- SMTP: `RESET_EMAIL_USER` (or `RESET_GMAIL_USER` / `RESET_SMTP_USER`), `RESET_EMAIL_PASS` (or `RESET_GMAIL_APP_PASSWORD` / `RESET_SMTP_PASS`), `RESET_SMTP_HOST`, `RESET_SMTP_PORT`, `RESET_SMTP_SECURE`

---

## API Reference

### Pages
- `GET /` — Landing page (`public/index.html`)
- `GET /Login` — Sign-in & password recovery UI
- `GET /Sign-Up` — Registration & OTP verification UI
- `GET /Dashboard` — Web player & Admin Hub (`#/admin`)
- `GET /Terms` — Terms & Conditions

### Authentication & Account Security
- `POST /api/users/send-verification` — Validate signup fields & send 6-digit OTP
- `POST /api/users/resend-verification` — Resend signup OTP (45s cooldown)
- `POST /api/users/verify-and-register` — Verify OTP, create user, set session cookie
- `POST /api/users/register` — Legacy router (enforces OTP verification)
- `POST /api/users/login` — Authenticate active account & issue cookie/token
- `GET /api/users/session` — Validate active session and sync user role/status
- `POST /api/users/logout` — Clear session cookie
- `POST /api/users/forgot-password/send-code` — Send password reset OTP
- `POST /api/users/forgot-password/resend-code` — Resend reset OTP
- `POST /api/users/forgot-password/verify-code` — Verify OTP & issue reset token
- `POST /api/users/forgot-password/reset` — Apply new password
- `POST /api/users/:userId/verify-password` — Confirm current password (step 1)
- `POST /api/users/:userId/change-password` — Update password & refresh session (step 2)

### Real-Time Platform Stats
- `GET /api/stats` — JSON snapshot (`{ totalUsers, publicSongs, updatedAt }`)
- `GET /api/stats/stream` — SSE stream (`text/event-stream`) pushing updates on user signup and public catalog changes

### Songs, Library & Playlists
- `GET /api/songs` — Approved public catalog (plus caller's own uploads when `?userId=` is passed)
- `POST /api/songs` — Multipart upload (`audio`, optional `cover`); Artists publishing publicly start as `pending`
- `DELETE /api/songs/:songId` — Delete own private vault song (owner) or public song (Admin) + cleanup MongoDB & Supabase Storage
- `POST /api/users/:userId/avatar` — Upload profile avatar (`avatar`)
- `GET /api/users/:userId/library` — Fetch liked songs, recent plays, private song IDs, playlists, and avatar
- `POST /api/users/:userId/like` — Toggle favorite song
- `POST /api/users/:userId/recent` — Record recent play (last 10)
- `GET /api/playlists/:playlistId` — Fetch shared playlist (strips pending/rejected tracks for non-owners)
- `POST /api/users/:userId/playlists` — Create playlist
- `PUT /api/playlists/:playlistId` — Update playlist metadata, privacy, or cover art
- `DELETE /api/playlists/:playlistId` — Delete playlist
- `PUT /api/playlists/:playlistId/toggle-song` — Add or remove a song from a playlist

### Admin Hub (`/api/admin/*`, requires `isAdmin: true`)
- `GET /api/admin/stats` — Counts for public, pending, rejected, and private songs + admins, artists, listeners, suspended, and blocked users
- `GET /api/admin/songs` — Full song moderation directory with uploader & reviewer metadata
- `PATCH /api/admin/songs/:songId` — Multipart edit of public song (`title`, `artist`, `album`, `duration`, `verificationStatus`, `removeCover`, optional `audio`/`cover` file replacement)
- `PATCH /api/admin/songs/:songId/verify` — Approve (`"approve"`) or reject (`"reject"` + optional `reason`) artist submissions
- `GET /api/admin/users` — Full user directory with roles, email verification, and suspension/block status
- `PATCH /api/admin/users/:targetUserId/role` — Assign or remove `Artist` role (`isArtist`)
- `PATCH /api/admin/users/:targetUserId/status` — Set account status (`"active"`, `"suspended"` with optional `durationHours`, or `"blocked"`)
