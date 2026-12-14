<div align="center">

# AeroMusic

**A cross-platform music streaming and offline playback client for Windows, Android, and Web.**

[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Electron](https://img.shields.io/badge/Desktop-Electron_36-47848F?style=flat-square&logo=electron&logoColor=white)](https://www.electronjs.org/)
[![Capacitor](https://img.shields.io/badge/Android-Capacitor_8-119EFF?style=flat-square&logo=capacitor&logoColor=white)](https://capacitorjs.com/)
[![Express](https://img.shields.io/badge/Backend-Express_&_WebSocket-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com/)

</div>

---

## Overview

**AeroMusic** is a full-stack music player designed to deliver seamless audio streaming, offline downloads, and synchronized listening across desktop and mobile devices. It pairs a React + Tailwind CSS frontend with a Node.js/Express streaming backend, wrapped natively for **Windows** (Electron) and **Android** (Capacitor + native Java media service).

---

## Features

- **Streaming & Audio Engine**
  - Direct YouTube Music catalog integration (charts, new releases, regional playlists, artist profiles, and album views).
  - Server-side stream extraction via `yt-dlp` with automatic fallback to Piped, Invidious, and the YouTube IFrame API.
  - Built-in **5-Band Parametric Equalizer** (Web Audio API) with customizable presets.

- **Cross-Platform Native Experience**
  - **Windows Desktop (Electron)**: Frameless-ready desktop client with taskbar thumbnail playback controls, local Express server, and **Discord Rich Presence** integration.
  - **Android (Capacitor + Native Java Service)**: Standalone mobile playback with native `MediaNotificationService` foreground audio, lock-screen media controls, hardware back-button navigation, and automatic LAN server discovery.
  - **Web**: Responsive 3-column desktop layout and compact portrait mobile player bar.

- **Offline Downloads & Library Management**
  - Download tracks or full playlists as MP3s with embedded ID3 metadata (Title, Artist, Album) and M3U/ZIP export.
  - On-device offline storage for uninterrupted playback without an internet connection.

- **Spotify Playlist Importer**
  - Upload exported `.csv` (Exportify / Soundiiz) or `.json` playlists of any size and resolve tracks automatically onto your AeroMusic library.

- **Social & Discovery**
  - **Co-Listening Rooms**: Real-time WebSocket rooms for synchronized playback and live chat with friends.
  - **Lyrics Explorer**: Synchronized lyrics view with multi-language translation support.
  - **AI DJ & AeroWrapped**: Personalized track matching based on listening history and an interactive listening-stats summary.

- **Multi-Device Account Sync**
  - Persistent user profiles, playlists, liked songs, and listening stats backed by Supabase and GitHub Gist with local JSON fallback.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Motion |
| **Backend** | Node.js, Express, `ws` (WebSockets), `esbuild`, `yt-dlp` / `@distube/ytdl-core` |
| **Desktop** | Electron 36, `electron-builder` (NSIS Windows Installer), Discord RPC |
| **Mobile** | Capacitor 8, Android SDK, Java (`MediaNotificationPlugin`, `MediaNotificationService`) |
| **Storage / Sync** | Supabase REST API, GitHub Gist API, Local JSON & Capacitor Filesystem |

---

## Getting Started

### Prerequisites

- **Node.js** (v20+ recommended)
- **npm**
- *(Optional for Android builds)* Java JDK 21 & Android SDK
- *(Optional for local `yt-dlp` streaming/downloads)* `yt-dlp` and `ffmpeg` in `tools/bin/` or system `PATH`

### 1. Clone & Install

```bash
git clone https://github.com/han734/AeroMusic.git
cd AeroMusic
npm install
```

### 2. Configure Environment

Copy `.env.example` to `.env` and fill in any optional keys you use (such as `GEMINI_API_KEY`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SUPABASE_URL`, `SUPABASE_KEY`, `GITHUB_TOKEN`, `GIST_ID`):

```bash
cp .env.example .env
```

### 3. Run in Development

```bash
npm run dev
```

This starts the Express + Vite server on `http://localhost:3000`.

### 4. Production Build & Start

```bash
npm run build
npm start
```

---

## Building Native Releases

### Windows Desktop Installer (`.exe`)

```bash
npm run electron:build
```

Outputs the NSIS installer to `release/windows/AeroMusicInstaller.exe`.

### Android APK (`.apk`)

1. Sync web assets to Capacitor:
   ```bash
   npx cap sync android
   ```
2. Build the debug APK (using the included helper script on Windows):
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\build_apk_only.ps1
   ```

The compiled APK is output to `release/android/AeroMusic.apk`.

---

## Project Structure

```text
├── android/                 # Capacitor Android project & native Java media notification service
├── assets/                  # App icons and Windows taskbar thumbnail assets
├── data/                    # Local JSON fallback storage (catalog, users, sessions, announcements)
├── scripts/                 # Build and LAN endpoint configuration scripts
├── src/
│   ├── components/          # UI views (HomeDashboard, ExtendedPlayer, YoutubeStreamPlayer, etc.)
│   ├── lib/                 # API client, YouTube resolver, ytMusicService, offlineStorage, AI recommendations
│   ├── App.tsx              # Main application shell, state & playback orchestration
│   └── types.ts             # Shared TypeScript interfaces
├── electron-main.cjs        # Electron main process & taskbar controls
├── electron-discord-rpc.cjs # Discord Rich Presence integration
├── server.ts                # Express API, WebSocket co-listening server & stream proxy
└── package.json             # Scripts, dependencies & electron-builder configuration
```
