import express from "express";
import path from "path";
import dotenv from "dotenv";
import fs from 'fs';
import os from 'os';
import { execFile, spawn } from 'child_process';
import { createServer as createHttpServer } from "http";
import { WebSocketServer, WebSocket } from "ws";
import crypto from "crypto";
import { SpotifyApi } from "@spotify/web-api-ts-sdk";
import ytdl from "@distube/ytdl-core";
import {
  ytMusicSearch,
  ytMusicSearchSongs,
  ytMusicSearchAlbums,
  ytMusicSearchArtists,
  ytMusicGetAlbumTracks,
  ytMusicGetArtistProfile,
  ytMusicGetCurated,
  ytMusicGetCharts,
  ytMusicGetNewReleases,
  ytMusicGetTrackRadio
} from "./src/lib/ytMusicService";

import { fileURLToPath } from 'url';
import { getPrimaryArtist } from "./src/lib/artistUtils";
const __filenameLoc = typeof import.meta !== 'undefined' && import.meta.url ? fileURLToPath(import.meta.url) : '';
const currentDirname = typeof __dirname !== 'undefined' ? __dirname : path.dirname(__filenameLoc);

dotenv.config();

// Initialize Spotify Web API SDK Client if credentials are provided in .env
let spotifyApi: SpotifyApi | null = null;
if (process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET) {
  try {
    spotifyApi = SpotifyApi.withClientCredentials(
      process.env.SPOTIFY_CLIENT_ID,
      process.env.SPOTIFY_CLIENT_SECRET
    );
    console.log("Spotify SDK initialized successfully using Client Credentials Flow.");
  } catch (err: any) {
    console.error("Error initializing Spotify SDK:", err.message || err);
  }
} else {
  console.warn("Spotify Client Credentials not found. Spotify Playlist Importer will fall back to HTML scraping.");
}

export const LOCAL_SONGS: any[] = [];

const app = express();
const PORT = parseInt(process.env.PORT || '3000', 10);

const dataDir = process.env.NODE_ENV === 'production'
  ? path.join(currentDirname, '..', 'data')
  : path.resolve('data');

const writableDataDir = process.env.USER_DATA_PATH
  ? path.join(process.env.USER_DATA_PATH, 'data')
  : dataDir;
const offlineAudioDir = path.join(writableDataDir, 'offline-audio');

try {
  if (!fs.existsSync(writableDataDir)) {
    fs.mkdirSync(writableDataDir, { recursive: true });
  }
  if (!fs.existsSync(offlineAudioDir)) {
    fs.mkdirSync(offlineAudioDir, { recursive: true });
  }

  // Migrate user database from legacy react-example directory to AeroMusic directory if it exists
  const legacyDataDir = path.join(writableDataDir, '..', '..', 'react-example', 'data');
  const legacyUsersFile = path.join(legacyDataDir, "users.json");
  const newUsersFile = path.join(writableDataDir, "users.json");

  if (fs.existsSync(legacyUsersFile) && !fs.existsSync(newUsersFile)) {
    console.log("Discovered legacy react-example user database. Migrating files to AeroMusic...");
    const filesToMigrate = ["users.json", "downloaded.json", "music.json", "trivia.json"];
    filesToMigrate.forEach(file => {
      const src = path.join(legacyDataDir, file);
      const dest = path.join(writableDataDir, file);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, dest);
        console.log(`Migrated database file: ${file}`);
      }
    });
  }
} catch (e) {
  console.warn("Failed to initialize writableDataDir or migrate legacy databases:", e);
}

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// Enable CORS for mobile webview support
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Authorization");
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }
  next();
});

// Lightweight in-memory rate limiter for sensitive / expensive endpoints
function createRateLimiter(windowMs: number, maxRequests: number, label: string) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (now >= entry.resetAt) hits.delete(key);
    }
  }, Math.max(windowMs, 60_000));
  if (typeof cleanupTimer.unref === "function") cleanupTimer.unref();

  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const forwarded = req.headers["x-forwarded-for"];
    const clientIp = (Array.isArray(forwarded) ? forwarded[0] : String(forwarded || ""))
      .split(",")[0]
      .trim() || req.socket.remoteAddress || "unknown";
    const now = Date.now();
    const entry = hits.get(clientIp);
    if (!entry || now >= entry.resetAt) {
      hits.set(clientIp, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (entry.count >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      return res.status(429).json({
        success: false,
        error: `Too many requests to ${label}. Please wait ${retryAfterSec}s and try again.`
      });
    }
    entry.count += 1;
    next();
  };
}

app.use("/api/auth/login", createRateLimiter(15 * 60_000, 20, "login"));
app.use("/api/admin/login", createRateLimiter(15 * 60_000, 10, "admin login"));
app.use("/api/radio/identify", createRateLimiter(60_000, 20, "radio song identifier"));
app.use("/api/import-tracks", createRateLimiter(60_000, 120, "playlist importer"));

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isSafeExternalHttpUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host === "0.0.0.0" || host.endsWith(".local") || host.endsWith(".internal")) {
    return false;
  }
  // IPv6 loopback / link-local / unique local / IPv4-mapped private ranges
  if (
    host === "::1" ||
    host.startsWith("fe80:") ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    host.startsWith("::ffff:127.") ||
    host.startsWith("::ffff:10.") ||
    host.startsWith("::ffff:192.168.") ||
    host.startsWith("::ffff:169.254.")
  ) {
    return false;
  }
  // IPv4 private / loopback / link-local / unspecified ranges
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
  }
  return true;
}

const richBackupsPool = [
  { id: "fHI8X4OXluQ", title: "Blinding Lights", artist: "The Weeknd", album: "After Hours", duration: "3:21", genre: "Pop" },
  { id: "H5v3kku4y6Q", title: "As It Was", artist: "Harry Styles", album: "Harry's House", duration: "2:47", genre: "Indie Pop" },
  { id: "fJ9rUzIMcZQ", title: "Bohemian Rhapsody", artist: "Queen", album: "A Night at the Opera", duration: "6:00", genre: "Rock" },
  { id: "JGwWNGJdvx8", title: "Shape of You", artist: "Ed Sheeran", album: "÷", duration: "3:53", genre: "Pop" },
  { id: "34Na4j8AVgA", title: "Starboy", artist: "The Weeknd", album: "Starboy", duration: "3:50", genre: "Pop" },
  { id: "GCdwKhTtNNw", title: "Sweater Weather", artist: "The Neighbourhood", album: "I Love You.", duration: "4:00", genre: "Indie Pop" },
  { id: "kTJczUoc26U", title: "Stay", artist: "The Kid LAROI & Justin Bieber", album: "F*CK LOVE 3: OVER YOU", duration: "2:21", genre: "Pop" }
];

const musicJsonPath = path.join(writableDataDir, "music.json");

function loadLocalSongs() {
  try {
    if (fs.existsSync(musicJsonPath)) {
      const fileData = fs.readFileSync(musicJsonPath, "utf8");
      const parsed = JSON.parse(fileData);
      if (Array.isArray(parsed) && parsed.length > 0) {
        LOCAL_SONGS.length = 0;
        parsed.forEach(track => LOCAL_SONGS.push(track));
        console.log(`Loaded ${LOCAL_SONGS.length} tracks from local music.json database.`);
        return;
      }
    }
  } catch (e) {
    console.warn("Failed to load music.json:", e);
  }

  LOCAL_SONGS.length = 0;
  richBackupsPool.forEach(b => {
    LOCAL_SONGS.push({
      id: b.id,
      title: b.title,
      artist: b.artist,
      album: b.album,
      thumbnail: `https://i.ytimg.com/vi/${b.id}/hqdefault.jpg`,
      duration: b.duration,
      genre: b.genre
    });
  });
  console.log(`Initialized ${LOCAL_SONGS.length} fallback tracks from richBackupsPool.`);
}

async function syncDatabase() {
  console.log("Automatic Database Sync: Fetching latest YouTube Music charts (Global + India)...");

  const allTracks: any[] = [];
  try {
    const globalHits = await ytMusicGetCharts("GLOBAL", 50);
    const indiaHits = await ytMusicGetCharts("IN", 50);
    allTracks.push(...globalHits, ...indiaHits);
    console.log(`  YouTube Music: ${globalHits.length} Global hits + ${indiaHits.length} India hits fetched`);
  } catch (err: any) {
    console.warn("  Failed to fetch YouTube Music sync charts:", err.message || err);
  }

  if (allTracks.length === 0) {
    console.error("Automatic Database Sync: All feeds failed, keeping existing data.");
    return;
  }

  const seen = new Set<string>();
  const syncedTracks = allTracks.filter(t => {
    if (seen.has(t.id)) return false;
    seen.add(t.id);
    return true;
  });

  try {
    if (!fs.existsSync(writableDataDir)) {
      fs.mkdirSync(writableDataDir, { recursive: true });
    }
    fs.writeFileSync(musicJsonPath, JSON.stringify(syncedTracks, null, 2), "utf8");
    LOCAL_SONGS.length = 0;
    syncedTracks.forEach((track: any) => LOCAL_SONGS.push(track));
    console.log(`Automatic Database Sync SUCCESS: ${syncedTracks.length} total tracks saved (YouTube Music).`);
  } catch (err: any) {
    console.error("Failed to write music.json:", err.message || err);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// AUTONOMOUS SYNC SYSTEM — runs entirely in background, no manual triggers needed
// ─────────────────────────────────────────────────────────────────────────────

const indiaReleasesCache = path.join(writableDataDir, "cache_india_releases.json");
const globalReleasesCache = path.join(writableDataDir, "cache_global_releases.json");
const syncMetaPath        = path.join(writableDataDir, "sync_meta.json");

function readCache(filePath: string): any[] {
  try {
    if (fs.existsSync(filePath)) {
      const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (Array.isArray(data) && data.length > 0) return data;
    }
  } catch {}
  return [];
}

function writeCache(filePath: string, tracks: any[]) {
  try {
    if (!fs.existsSync(writableDataDir)) fs.mkdirSync(writableDataDir, { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(tracks, null, 2), "utf8");
  } catch (e: any) {
    console.warn(`Cache write failed (${path.basename(filePath)}):`, e.message);
  }
}

function getSyncMeta(): { lastDeepSync: number } {
  try {
    if (fs.existsSync(syncMetaPath)) return JSON.parse(fs.readFileSync(syncMetaPath, "utf8"));
  } catch {}
  return { lastDeepSync: 0 };
}

function setSyncMeta(meta: { lastDeepSync: number }) {
  try { fs.writeFileSync(syncMetaPath, JSON.stringify(meta), "utf8"); } catch {}
}

// Deep sync: refresh YouTube Music India releases + Global charts to disk cache
async function deepSync() {
  const currentYear = new Date().getFullYear();
  console.log(`═══ DEEP SYNC: Refreshing India trending (${currentYear}) + Global charts via YouTube Music ═══`);
  let updatedAny = false;

  try {
    const indiaTracks = await ytMusicGetCurated(`Trending Songs India ${currentYear}`, 50);
    if (indiaTracks.length > 0) {
      writeCache(indiaReleasesCache, indiaTracks);
      updatedAny = true;
      console.log(`  Deep sync: Cached ${indiaTracks.length} India trending releases from YouTube Music.`);
    }
  } catch (err: any) {
    console.warn("  Deep sync: India trending failed:", err.message || err);
  }

  try {
    const globalTracks = await ytMusicGetCharts("GLOBAL", 50);
    if (globalTracks.length > 0) {
      writeCache(globalReleasesCache, globalTracks);
      updatedAny = true;
      console.log(`  Deep sync: Cached ${globalTracks.length} global chart tracks from YouTube Music.`);
    }
  } catch (err: any) {
    console.warn("  Deep sync: Global charts failed:", err.message || err);
  }

  if (updatedAny) {
    setSyncMeta({ lastDeepSync: Date.now() });
    console.log("═══ DEEP SYNC COMPLETE ═══");
  } else {
    console.warn("═══ DEEP SYNC INCOMPLETE: No feeds returned data; will retry on next check ═══");
  }
}

// Run deep sync if cache is older than 7 days
async function maybeDeepSync() {
  const meta = getSyncMeta();
  const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;
  const age = Date.now() - meta.lastDeepSync;
  if (age > SEVEN_DAYS) {
    console.log(`Cache is ${Math.round(age / 3600000)}h old — triggering weekly deep sync...`);
    await deepSync();
  } else {
    const nextInHours = Math.round((SEVEN_DAYS - age) / 3600000);
    console.log(`Cache fresh (last synced ${Math.round(age / 3600000)}h ago). Next deep sync in ~${nextInHours}h.`);
  }
}

// Perform initial database load and start background sync
loadLocalSongs();
syncDatabase();

// Deep sync: check on startup, then check every 24 hours (runs full sync only if >7 days old)
maybeDeepSync();
setInterval(maybeDeepSync, 24 * 60 * 60 * 1000);

// Catalog sync: refresh Apple Music US + India top charts every 12 hours
setInterval(syncDatabase, 12 * 60 * 60 * 1000);

app.use(express.static(path.join(currentDirname, 'public'), { index: false }));



// ----------------------------------------------------
// SMART HEURISTIC OFFLINE ENGINES (No API Quotas/Keys Required)
// ----------------------------------------------------

function generateDynamicTrack(title: string, artist: string, genreHint?: string): any {
  const cleanTitle = title.trim();
  const cleanArtist = artist.trim();
  const seed = `${cleanTitle} - ${cleanArtist}`;
  
  // Real playable music/ambient YouTube stream IDs
  const youtubePool = [
    "fHI8X4OXluQ", // Blinding Lights
    "H5v3kku4y6Q", // As It Was
    "fJ9rUzIMcZQ", // Bohemian Rhapsody
    "JGwWNGJdvx8", // Shape of You
    "34Na4j8AVgA", // Starboy
    "GCdwKhTtNNw", // Sweater Weather
    "kTJczUoc26U", // Stay
    "djV11Xbc914", // Take On Me
    "jfKfPfyJRdk", // Lofi Girl Beats
    "dQw4w9WgXcQ", // Never Gonna Give You Up
    "kJQP7kiw5Fk", // Despacito
    "9bZkp7q19f0"  // Gangnam Style
  ];
  
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash << 5) - hash + seed.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % youtubePool.length;
  const matchedId = youtubePool[index];
  
  // Cover art uses matched YouTube thumbnail directly (no stock photos)
  
  const mins = 2 + (Math.abs(hash) % 3);
  const secs = String(Math.abs(hash) % 60).padStart(2, "0");
  const duration = `${mins}:${secs}`;
  
  return {
    id: `dyn-${matchedId}`,
    title: cleanTitle,
    artist: cleanArtist,
    album: genreHint ? `${genreHint} Masterclass` : `${cleanTitle} (Single)`,
    thumbnail: `https://i.ytimg.com/vi/${matchedId}/hqdefault.jpg`,
    duration: duration,
    genre: genreHint || "Pop / Acoustic"
  };
}

// ----------------------------------------------------
// API ENDPOINTS
// ----------------------------------------------------

// Health probe for LAN discovery and status checking
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", app: "AeroMusic", timestamp: Date.now() });
});

// 1. Get Curated/Local Catalog (Powered by YouTube Music)
app.get("/api/catalog", async (req, res) => {
  if (LOCAL_SONGS.length > 0) {
    return res.json({ success: true, tracks: LOCAL_SONGS });
  }

  try {
    const tracks = await ytMusicGetCharts("GLOBAL", 50);
    if (tracks.length > 0) {
      return res.json({ success: true, tracks });
    }
  } catch (err: any) {
    console.warn("Failed to fetch live catalog from YouTube Music:", err.message || err);
  }

  return res.json({ success: true, tracks: [] });
});

// 1b. Get Country Charts (YouTube Music Charts integration)
app.get("/api/charts", async (req, res) => {
  const { country, limit } = req.query;
  const countryCode = ((country as string) || "us").toUpperCase();
  const limitVal = parseInt((limit as string) || "30", 10);

  try {
    const tracks = await ytMusicGetCharts(countryCode, limitVal);
    if (tracks.length > 0) {
      return res.json({ success: true, tracks });
    }
  } catch (err: any) {
    console.warn(`Failed to fetch live YouTube Music charts for country ${countryCode}:`, err.message || err);
  }

  return res.json({ success: true, tracks: LOCAL_SONGS.slice(0, limitVal) });
});

// 1c. Dynamic Curated Search (YouTube Music Curation Engine)
app.get("/api/curated", async (req, res) => {
  const { query, limit } = req.query;
  const limitVal = parseInt((limit as string) || "25", 10);

  if (!query || typeof query !== "string") {
    return res.status(400).json({ error: "Query is required" });
  }

  const q = query.trim();
  console.log(`[Curated] YouTube Music lookup for: "${q}"`);

  try {
    const tracks = await ytMusicGetCurated(q, limitVal);
    if (tracks.length > 0) {
      return res.json({ success: true, tracks });
    }
  } catch (err: any) {
    console.warn(`YouTube Music curated lookup failed for "${q}":`, err.message || err);
  }

  const filtered = LOCAL_SONGS.filter(s =>
    s.title?.toLowerCase().includes(q.toLowerCase()) ||
    s.artist?.toLowerCase().includes(q.toLowerCase()) ||
    s.genre?.toLowerCase().includes(q.toLowerCase())
  );
  res.json({ success: true, tracks: filtered.slice(0, limitVal) });
});

const CLOUD_FALLBACK_BASE = "https://aeromusic.onrender.com";
const isLocalDesktopServer = () => !process.env.RENDER && !process.env.RENDER_EXTERNAL_URL;
const PLAYLIST_COVERS_CACHE_FILE = path.join(process.cwd(), "data", "playlist_covers.json");
const PLAYLIST_COVERS_TTL_MS = 24 * 3600_000;
const playlistCoverCache = new Map<string, { url: string; cachedAt: number }>();
let playlistCoversLoaded = false;

function ensurePlaylistCoversLoaded() {
  if (playlistCoversLoaded) return;
  playlistCoversLoaded = true;
  try {
    if (fs.existsSync(PLAYLIST_COVERS_CACHE_FILE)) {
      const raw = JSON.parse(fs.readFileSync(PLAYLIST_COVERS_CACHE_FILE, "utf8"));
      if (raw && typeof raw === "object") {
        for (const [id, entry] of Object.entries(raw as any)) {
          if (entry && typeof (entry as any).url === "string" && typeof (entry as any).cachedAt === "number") {
            playlistCoverCache.set(id, { url: (entry as any).url, cachedAt: (entry as any).cachedAt });
          }
        }
      }
    }
  } catch {}
}

function persistPlaylistCovers() {
  try {
    const dir = path.dirname(PLAYLIST_COVERS_CACHE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const obj: Record<string, { url: string; cachedAt: number }> = {};
    for (const [id, entry] of playlistCoverCache.entries()) obj[id] = entry;
    fs.writeFileSync(PLAYLIST_COVERS_CACHE_FILE, JSON.stringify(obj, null, 2), "utf8");
  } catch {}
}

app.post("/api/playlist-covers", async (req, res) => {
  ensurePlaylistCoversLoaded();
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  const covers: Record<string, string> = {};
  let toFetch: Array<{ id: string; query: string }> = [];

  for (const item of items.slice(0, 100)) {
    const id = String(item?.id || "").trim();
    const query = String(item?.query || "").trim();
    if (!id || !query) continue;
    const cached = playlistCoverCache.get(id);
    if (cached && Date.now() - cached.cachedAt < PLAYLIST_COVERS_TTL_MS) {
      if (cached.url) covers[id] = cached.url;
    } else {
      toFetch.push({ id, query });
    }
  }

  let cacheDirty = false;

  // On local desktop servers, fetch missing covers via the shared Render cloud cache first
  // (avoids triggering Google's temporary 403 automated-query block on the user's home IP).
  if (toFetch.length > 0 && isLocalDesktopServer()) {
    try {
      const cloudRes = await fetch(`${CLOUD_FALLBACK_BASE}/api/playlist-covers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: toFetch }),
        signal: AbortSignal.timeout(12000),
      });
      if (cloudRes.ok) {
        const cloudData: any = await cloudRes.json();
        const cloudCovers = cloudData?.covers || {};
        for (const [id, url] of Object.entries(cloudCovers)) {
          if (typeof url === "string" && url) {
            covers[id] = url;
            playlistCoverCache.set(id, { url, cachedAt: Date.now() });
            cacheDirty = true;
          }
        }
        toFetch = toFetch.filter((item) => !covers[item.id]);
      }
    } catch {}
  }

  // Throttled direct fetch (batches of 2 with 250ms spacing) to stay under rate limits
  for (let i = 0; i < toFetch.length; i += 2) {
    const batch = toFetch.slice(i, i + 2);
    await Promise.all(
      batch.map(async ({ id, query }) => {
        try {
          const songs = await ytMusicSearchSongs(query, 1);
          let url = songs?.[0]?.thumbnail || "";
          if (url && url.includes("googleusercontent.com")) {
            url = url.replace(/=w\d+-h\d+[^"'&\s]*/i, "=w512-h512-l90-rj");
          }
          if (url) {
            covers[id] = url;
            playlistCoverCache.set(id, { url, cachedAt: Date.now() });
            cacheDirty = true;
          }
        } catch {}
      })
    );
    if (i + 2 < toFetch.length) {
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  if (cacheDirty) persistPlaylistCovers();
  res.json({ success: true, covers });
});

// 2. Search Music — Multi-entity search via YouTube Music (Tracks, Albums, Artists, Top Result)
app.post("/api/search", async (req, res) => {
  const { query, preferredGenres } = req.body;
  if (!query || typeof query !== "string" || query.trim() === "") {
    return res.status(400).json({ error: "Query is required" });
  }

  const cleanQuery = query.trim();
  console.log(`[Search] Querying YouTube Music for: "${cleanQuery}"`);

  try {
    const result = await ytMusicSearch(cleanQuery);
    let sortedTracks = result.allTracks;

    // Optional personalization boost if user preferred genres provided
    if (preferredGenres && preferredGenres.length > 0 && sortedTracks.length > 0) {
      try {
        const pSet = new Set(preferredGenres.map((g: string) => String(g).toLowerCase().trim()));
        sortedTracks.sort((a, b) => {
          const aMatch = pSet.has(a.genre?.toLowerCase()) ? -1 : 0;
          const bMatch = pSet.has(b.genre?.toLowerCase()) ? -1 : 0;
          return aMatch - bMatch;
        });
      } catch {}
    }

    // On local desktop servers, fall back to Render cloud search if home IP was rate-limited (403)
    if (sortedTracks.length === 0 && result.allAlbums.length === 0 && isLocalDesktopServer()) {
      try {
        const cloudRes = await fetch(`${CLOUD_FALLBACK_BASE}/api/search`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: cleanQuery, preferredGenres }),
          signal: AbortSignal.timeout(10000),
        });
        if (cloudRes.ok) {
          const cloudData: any = await cloudRes.json();
          if (cloudData?.success && ((cloudData.tracks?.length || 0) > 0 || (cloudData.albums?.length || 0) > 0)) {
            return res.json(cloudData);
          }
        }
      } catch {}
    }

    // Fallback to local catalog if online returned zero tracks
    if (sortedTracks.length === 0 && result.allAlbums.length === 0) {
      const q = cleanQuery.toLowerCase();
      const localMatches = LOCAL_SONGS.filter(s =>
        s.title?.toLowerCase().includes(q) ||
        s.artist?.toLowerCase().includes(q) ||
        s.album?.toLowerCase().includes(q)
      );
      if (localMatches.length > 0) {
        return res.json({
          success: true,
          tracks: localMatches,
          albums: [],
          artists: [],
          topResult: {
            type: "track",
            id: localMatches[0].id,
            title: localMatches[0].title,
            subtitle: `${localMatches[0].artist} • ${localMatches[0].album}`,
            thumbnail: localMatches[0].thumbnail,
            item: localMatches[0]
          }
        });
      }
    }

    return res.json({
      success: true,
      tracks: sortedTracks,
      albums: result.allAlbums,
      artists: result.allArtists,
      topResult: result.topResult ? {
        type: "track",
        id: result.topResult.id,
        title: result.topResult.title,
        subtitle: `${result.topResult.artist} • ${result.topResult.album}`,
        thumbnail: result.topResult.thumbnail,
        item: result.topResult
      } : (sortedTracks[0] ? {
        type: "track",
        id: sortedTracks[0].id,
        title: sortedTracks[0].title,
        subtitle: `${sortedTracks[0].artist} • ${sortedTracks[0].album}`,
        thumbnail: sortedTracks[0].thumbnail,
        item: sortedTracks[0]
      } : null)
    });
  } catch (err: any) {
    console.error("[Search] YouTube Music error:", err.message || err);
    return res.status(500).json({ error: "Failed to search tracks" });
  }
});

// 2b. Friday New Releases — Powered by YouTube Music
app.get("/api/new-releases", async (req, res) => {
  try {
    let tracks = await ytMusicGetNewReleases(30);
    if ((!tracks || tracks.length === 0) && isLocalDesktopServer()) {
      try {
        const cloudRes = await fetch(`${CLOUD_FALLBACK_BASE}/api/new-releases`, { signal: AbortSignal.timeout(10000) });
        if (cloudRes.ok) {
          const cloudData: any = await cloudRes.json();
          if (Array.isArray(cloudData?.tracks) && cloudData.tracks.length > 0) tracks = cloudData.tracks;
        }
      } catch {}
    }
    return res.json({ success: true, tracks });
  } catch (err: any) {
    console.warn("YouTube Music new releases failed:", err.message || err);
    return res.json({ success: true, tracks: LOCAL_SONGS.slice(0, 30) });
  }
});

// 2b-india. India New Music — Powered by YouTube Music
app.get("/api/new-releases-india", async (req, res) => {
  const cached = readCache(indiaReleasesCache);
  if (cached.length > 0) {
    return res.json({ success: true, tracks: cached, fromCache: true });
  }
  try {
    const tracks = await ytMusicGetCurated("Trending Songs India 2026", 50);
    if (tracks.length > 0) writeCache(indiaReleasesCache, tracks);
    return res.json({ success: true, tracks });
  } catch (err: any) {
    console.warn("YouTube Music India releases failed:", err.message || err);
    return res.json({ success: true, tracks: LOCAL_SONGS.slice(0, 30) });
  }
});

// 2b-global. Global New Music — Powered by YouTube Music
app.get("/api/new-releases-global", async (req, res) => {
  const cached = readCache(globalReleasesCache);
  if (cached.length > 0) {
    return res.json({ success: true, tracks: cached, fromCache: true });
  }
  try {
    const tracks = await ytMusicGetCharts("GLOBAL", 50);
    if (tracks.length > 0) writeCache(globalReleasesCache, tracks);
    return res.json({ success: true, tracks });
  } catch (err: any) {
    console.warn("YouTube Music Global releases failed:", err.message || err);
    return res.json({ success: true, tracks: LOCAL_SONGS.slice(0, 30) });
  }
});

// ─────────────────────────────────────────────
// High-Precision YouTube Matcher (Remix & Normal Song Separator)
// ─────────────────────────────────────────────

const REMIX_MODIFIERS = [
  "remix", "re-mix", "remixed", "club mix", "extended mix", "extended version",
  "extended", "vip mix", "vip", "dub mix", "dub", "radio edit", "radio mix",
  "dj edit", "dance mix", "bootleg", "flip", "mashup", "rework", "re-work"
];

const ALT_MODIFIERS = [
  "slowed", "slowed + reverb", "slowed and reverb", "sped up", "speed up", "speedup",
  "nightcore", "daycore", "bass boosted", "8d audio", "8d", "tiktok", "tik tok",
  "lofi", "lo-fi", "reprise", "cover", "karaoke", "instrumental", "acoustic",
  "unplugged", "orchestral", "piano version", "live", "parody", "reaction"
];

const ALL_VERSION_MODIFIERS = [...REMIX_MODIFIERS, ...ALT_MODIFIERS];

function extractVersionModifiers(text: string): string[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  return ALL_VERSION_MODIFIERS.filter(m => {
    const reg = new RegExp(`(?:^|[^a-z0-9])${m.replace(/[-+]/g, "\\$&")}(?:$|[^a-z0-9])`, "i");
    return reg.test(lower);
  });
}

function parseDurationToSec(str: string | number | undefined): number {
  if (!str) return 0;
  if (typeof str === "number") return str;
  const parts = String(str).split(":").map(Number);
  if (parts.some(isNaN)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

interface YtCandidate {
  videoId: string;
  title: string;
  channel: string;
  durationSec: number;
  score?: number;
}

function cleanSplitArtists(str: string): string[] {
  return String(str)
    .split(/,\s*|\s+feat\.?\s+|\s+featuring\.?\s+|\s+ft\.?\s+|\s+with\s+|\s+&\s+|\s+and\s+|\s+[xX]\s+|\s*;\s*|\s+\/\s+/i)
    .map(a => a.replace(/^[.\s]+|[.\s]+$/g, '').trim())
    .filter(Boolean);
}

function extractArtists(rawArtist: string, rawTitle: string): { primaryArtist: string; allArtists: string[]; featuredArtists: string[]; remixers: string[] } {
  const featRegex = /\((?:feat\.?|featuring|ft\.?|with)\s+([^)]+)\)|\[(?:feat\.?|featuring|ft\.?|with)\s+([^\]]+)\]/gi;
  const titleFeatures: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = featRegex.exec(rawTitle)) !== null) {
    const featStr = (m[1] || m[2] || '').trim();
    if (featStr) {
      cleanSplitArtists(featStr).forEach(a => titleFeatures.push(a));
    }
  }

  // Extract remixers from (X Remix) or [X Mix]
  const remixRegex = /\(([^)]+?)\s+(?:remix|mix|edit|bootleg)\)|\[([^\]]+?)\s+(?:remix|mix|edit|bootleg)\]/gi;
  const remixers: string[] = [];
  while ((m = remixRegex.exec(rawTitle + " " + rawArtist)) !== null) {
    const rStr = (m[1] || m[2] || '').trim();
    if (rStr) {
      cleanSplitArtists(rStr).forEach(r => remixers.push(r));
    }
  }

  const artistParts = cleanSplitArtists(rawArtist);
  const primaryArtist = artistParts[0] || String(rawArtist).trim();
  const allArtistsSet = new Set<string>();

  artistParts.forEach(a => allArtistsSet.add(a));
  titleFeatures.forEach(a => allArtistsSet.add(a));
  remixers.forEach(r => allArtistsSet.add(r));

  const allArtists = Array.from(allArtistsSet);
  const featuredArtists = allArtists.filter(a => a.toLowerCase() !== primaryArtist.toLowerCase());

  return { primaryArtist, allArtists, featuredArtists, remixers };
}

function cleanSongTitle(rawTitle: string): { coreTitle: string; movieOrContext?: string } {
  let text = String(rawTitle).trim();

  // Extract (From "Movie Name") or [From "Movie Name"]
  let movieOrContext: string | undefined;
  const fromMatch = text.match(/\((?:From|from)\s+["'“]?([^"'”)]+)["'”]?\)/i) ||
                     text.match(/\[(?:From|from)\s+["'“]?([^"'”\]]+)["'”]?\]/i);
  if (fromMatch && fromMatch[1]) {
    movieOrContext = fromMatch[1].trim();
  }

  // Remove common metadata tags and parentheticals that clutter search
  text = text
    .replace(/\((?:From|from)\s+[^)]+\)/gi, "")
    .replace(/\[(?:From|from)\s+[^\]]+\]/gi, "")
    .replace(/\((?:feat\.|featuring|ft\.|with)\s+[^)]+\)/gi, "")
    .replace(/\[(?:feat\.|featuring|ft\.|with)\s+[^\]]+\]/gi, "")
    .replace(/\((?:official\s+)?(?:music\s+)?video\)/gi, "")
    .replace(/\[(?:official\s+)?(?:music\s+)?video\]/gi, "")
    .replace(/\((?:official\s+)?audio\)/gi, "")
    .replace(/\[(?:official\s+)?audio\]/gi, "")
    .replace(/\(lyric\s+video\)/gi, "")
    .replace(/\[lyric\s+video\]/gi, "")
    .replace(/\(lyrics\)/gi, "")
    .replace(/\[lyrics\]/gi, "")
    .replace(/\(visualizer\)/gi, "")
    .replace(/\[visualizer\]/gi, "")
    .replace(/\(soundtrack\)/gi, "")
    .replace(/\[soundtrack\]/gi, "")
    .replace(/\(original motion picture soundtrack\)/gi, "")
    .replace(/\[original motion picture soundtrack\]/gi, "")
    .replace(/\(ost\)/gi, "")
    .replace(/\[ost\]/gi, "")
    .replace(/\(single\)/gi, "")
    .replace(/\[single\]/gi, "")
    .replace(/\(ep\)/gi, "")
    .replace(/\[ep\]/gi, "")
    .replace(/\s*-\s*from\s+.*$/i, "")
    .trim();

  return { coreTitle: text || rawTitle.trim(), movieOrContext };
}

async function resolveBestYouTubeMatch(
  rawTitle: string,
  rawArtist: string,
  durationHint?: string | number,
  isMv: boolean = false
): Promise<string | null> {
  try {
    const { primaryArtist, allArtists, featuredArtists, remixers } = extractArtists(rawArtist, rawTitle);
    const { coreTitle, movieOrContext } = cleanSongTitle(rawTitle);
    const targetDurationSec = parseDurationToSec(durationHint);

    const reqMods = extractVersionModifiers(`${rawTitle} ${rawArtist}`);
    const isRemixOrAlt = reqMods.length > 0;

    // Build targeted query variants
    const queriesToTry: string[] = [];

    if (isMv) {
      queriesToTry.push(`${primaryArtist} ${coreTitle} official music video`);
      if (movieOrContext) {
        queriesToTry.push(`${coreTitle} ${movieOrContext} ${primaryArtist} official video`);
      }
      if (featuredArtists.length > 0) {
        queriesToTry.push(`${primaryArtist} ${featuredArtists[0]} ${coreTitle} official video`);
      }
      queriesToTry.push(`${primaryArtist} ${coreTitle} official video`);
    } else {
      queriesToTry.push(`${primaryArtist} ${coreTitle} audio`);
      queriesToTry.push(`${primaryArtist} ${coreTitle} official audio`);
      if (movieOrContext) {
        queriesToTry.push(`${coreTitle} ${movieOrContext} ${primaryArtist} audio`);
      }
      if (featuredArtists.length > 0) {
        queriesToTry.push(`${primaryArtist} ${featuredArtists[0]} ${coreTitle} audio`);
      } else if (isRemixOrAlt) {
        queriesToTry.push(`${primaryArtist} ${rawTitle} audio`);
      }
      // Universal fallback query
      queriesToTry.push(`${coreTitle} ${primaryArtist}`);
    }

    const coreLower = coreTitle.toLowerCase();
    const cleanTokens = coreLower
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(t => t.length > 2);

    for (const query of queriesToTry) {
      try {
        const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
        const response = await fetch(searchUrl, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
          },
          signal: AbortSignal.timeout(8000)
        });
        const html = await response.text();

        let startIdx = html.indexOf("var ytInitialData = ");
        if (startIdx === -1) {
          startIdx = html.indexOf('window["ytInitialData"] = ');
        }
        if (startIdx === -1) continue;

        const offset = html.indexOf("=", startIdx) + 1;
        const endIdx = html.indexOf(";</script>", offset);
        if (endIdx === -1) continue;

        const rawJson = html.substring(offset, endIdx).trim();
        const data = JSON.parse(rawJson);
        const rawVideos: YtCandidate[] = [];

        function findVideos(obj: any) {
          if (!obj || typeof obj !== "object") return;
          if (obj.videoRenderer) {
            const vr = obj.videoRenderer;
            const vId = vr.videoId;
            const vTitle = vr.title?.runs?.[0]?.text || "";
            const lenText = vr.lengthText?.simpleText || "";
            const vChannel = vr.ownerText?.runs?.[0]?.text || vr.shortBylineText?.runs?.[0]?.text || "";
            if (vId) {
              rawVideos.push({
                videoId: vId,
                title: vTitle,
                channel: vChannel,
                durationSec: parseDurationToSec(lenText)
              });
            }
          } else {
            for (const key of Object.keys(obj)) {
              findVideos(obj[key]);
            }
          }
        }
        findVideos(data);

        if (rawVideos.length === 0) continue;

        // Scoring & Filtering
        const scoredCandidates: YtCandidate[] = [];

        for (const v of rawVideos) {
          const lowerTitle = v.title.toLowerCase();
          const lowerChannel = v.channel.toLowerCase();

          // 1. Hard filters: skip teasers, trailers, snippets, lessons, reactions
          if (
            lowerTitle.includes("teaser") ||
            lowerTitle.includes("trailer") ||
            lowerTitle.includes("preview") ||
            lowerTitle.includes("snippet") ||
            lowerTitle.includes("short") ||
            lowerTitle.includes("reaction") ||
            lowerTitle.includes("review") ||
            lowerTitle.includes("tutorial") ||
            lowerTitle.includes("guitar lesson") ||
            lowerTitle.includes("piano tutorial") ||
            lowerTitle.includes("how to play") ||
            lowerTitle.includes("parody") ||
            lowerTitle.includes("behind the scenes") ||
            lowerTitle.includes("making of")
          ) {
            continue;
          }

          // Skip clips < 50s unless target is specifically short
          if (v.durationSec > 0 && v.durationSec < 50 && targetDurationSec >= 50) {
            continue;
          }
          // Skip 15+ min loop/mega-mixes unless target is long
          if (v.durationSec > 900 && targetDurationSec < 600) {
            continue;
          }

          const candMods = extractVersionModifiers(lowerTitle);
          const isCandMod = candMods.length > 0;

          let score = 100;

          // 2. Featured / Collaborator Artist Matching
          if (featuredArtists.length > 0) {
            const matchesFeature = featuredArtists.some(fa => {
              const faLower = fa.toLowerCase();
              const faParts = faLower.split(/\s+/);
              return lowerTitle.includes(faLower) ||
                lowerChannel.includes(faLower) ||
                (faParts.length > 1 && (lowerTitle.includes(faParts[0]) || lowerTitle.includes(faParts[faParts.length - 1])));
            });

            if (matchesFeature) {
              score += 250;
            } else {
              score -= 30; // Mild deduction when topic/label audio omits guest names, never disqualify!
            }
          } else {
            const hasUnrequestedFeature = /\b(feat\.?|featuring|ft\.?|with)\s+[a-z0-9]/i.test(lowerTitle);
            if (hasUnrequestedFeature) {
              score -= 150;
            }
          }

          // Remixer matching
          if (remixers.length > 0) {
            const matchesRemixer = remixers.some(r => {
              const rLower = r.toLowerCase();
              return lowerTitle.includes(rLower) || lowerChannel.includes(rLower);
            });
            if (matchesRemixer) {
              score += 400;
            } else {
              score -= 400;
            }
          }

          // 3. Remix / Version Alignment
          if (!isRemixOrAlt) {
            if (isCandMod) {
              score -= 500;
            } else {
              score += 60;
            }
          } else {
            const hasMatchingMod = reqMods.some(m => candMods.includes(m));
            if (hasMatchingMod) {
              score += 350;
            } else if (!isCandMod) {
              score -= 500;
            } else {
              score -= 150;
            }
          }

          // 4. Linguistic Title Similarity Scoring
          const candTitleTokens = lowerTitle
            .replace(/[^a-z0-9\s]/g, " ")
            .split(/\s+/)
            .filter(t => t.length > 2);

          if (lowerTitle.includes(coreLower)) {
            score += 250;
          } else {
            let matchCount = 0;
            for (const tok of cleanTokens) {
              if (candTitleTokens.includes(tok)) matchCount++;
            }
            if (cleanTokens.length > 0) {
              const matchRatio = matchCount / cleanTokens.length;
              if (matchRatio >= 0.8) {
                score += 200;
              } else if (matchRatio >= 0.5) {
                score += 100;
              } else if (matchRatio < 0.3) {
                score -= 300;
              }
            }
          }

          // Artist presence check (with punctuation normalization)
          const primLower = primaryArtist.toLowerCase();
          const normPrimary = primLower.replace(/[^a-z0-9]/g, "");
          const normTitle = lowerTitle.replace(/[^a-z0-9]/g, "");
          const normChannel = lowerChannel.replace(/[^a-z0-9]/g, "");
          const artistInVideo = lowerTitle.includes(primLower) ||
                                lowerChannel.includes(primLower) ||
                                (normPrimary.length >= 3 && (normTitle.includes(normPrimary) || normChannel.includes(normPrimary)));
          if (artistInVideo) {
            score += 150;
          } else {
            score -= 100;
          }

          // Movie / Soundtrack context bonus
          if (movieOrContext) {
            const movLower = movieOrContext.toLowerCase();
            if (lowerTitle.includes(movLower) || lowerChannel.includes(movLower)) {
              score += 150;
            }
          }

          // 4b. Language Match / Mismatch Guard (prevents Telugu/Tamil/Malayalam/Kannada <-> Hindi swaps)
          const LANG_REGEXES: Array<[string, RegExp]> = [
            ["telugu", /\b(telugu|tollywood)\b/i],
            ["tamil", /\b(tamil|kollywood)\b/i],
            ["hindi", /\b(hindi|bollywood)\b/i],
            ["malayalam", /\b(malayalam|mollywood)\b/i],
            ["kannada", /\b(kannada|sandalwood)\b/i],
            ["punjabi", /\b(punjabi)\b/i],
            ["bengali", /\b(bengali|bangla)\b/i],
            ["marathi", /\b(marathi)\b/i],
            ["gujarati", /\b(gujarati)\b/i],
          ];
          const expectedLangText = `${coreLower || ""} ${primaryArtist || ""} ${movieOrContext || ""}`;
          const candLangText = `${lowerTitle} ${lowerChannel}`;
          const expectedLangs = LANG_REGEXES.filter(([, rx]) => rx.test(expectedLangText)).map(([l]) => l);
          const candLangs = LANG_REGEXES.filter(([, rx]) => rx.test(candLangText)).map(([l]) => l);
          if (expectedLangs.length > 0 && candLangs.length > 0) {
            const hasMatchingLang = expectedLangs.some((l) => candLangs.includes(l));
            if (hasMatchingLang) {
              score += 280;
            } else {
              score -= 500;
            }
          }

          // 5. Channel Credibility & Official Releases
          if (lowerChannel.endsWith("- topic")) {
            score += 220;
          } else if (lowerChannel.includes("vevo")) {
            score += 160;
          } else if (lowerChannel.includes(primLower) || (normPrimary.length >= 3 && normChannel.includes(normPrimary))) {
            score += 120;
          }

          // 6. Content Type Indicators
          if (isMv) {
            if (lowerTitle.includes("official music video") || lowerTitle.includes("official video")) {
              score += 160;
            } else if (lowerTitle.includes("video")) {
              score += 50;
            }
          } else {
            if (lowerTitle.includes("official audio") || lowerTitle.includes("(audio)") || lowerTitle.includes("visualizer")) {
              score += 140;
            } else if (lowerTitle.includes("lyric video") || lowerTitle.includes("(lyrics)")) {
              score += 50;
            }
          }

          // 7. Duration Proximity Matching
          if (targetDurationSec > 0 && v.durationSec > 0) {
            const diff = Math.abs(v.durationSec - targetDurationSec);
            if (diff <= 8) {
              score += 110;
            } else if (diff <= 20) {
              score += 60;
            } else if (diff > 50 && diff <= 120) {
              score -= 120;
            } else if (diff > 120) {
              score -= 350;
            }
          }

          v.score = score;
          scoredCandidates.push(v);
        }

        scoredCandidates.sort((a, b) => (b.score || 0) - (a.score || 0));

        // Test candidates with positive score for embeddability
        for (const cand of scoredCandidates) {
          if ((cand.score || 0) < 50) continue;
          try {
            const oembedResp = await fetch(
              `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${cand.videoId}&format=json`,
              { signal: AbortSignal.timeout(3000) }
            );
            if (oembedResp.ok) {
              console.log(`[resolveBestYouTubeMatch] Resolved "${rawArtist} - ${rawTitle}" -> "${cand.title}" (${cand.videoId}, score: ${cand.score})`);
              return cand.videoId;
            }
          } catch (e) {
            // continue
          }
        }

        // Fallback test: if no candidate reached 50, test the top scored candidate if positive
        if (scoredCandidates.length > 0 && (scoredCandidates[0].score || 0) > 0) {
          const topCand = scoredCandidates[0];
          try {
            const oembedResp = await fetch(
              `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${topCand.videoId}&format=json`,
              { signal: AbortSignal.timeout(3000) }
            );
            if (oembedResp.ok) {
              console.log(`[resolveBestYouTubeMatch] Fallback resolved "${rawArtist} - ${rawTitle}" -> "${topCand.title}" (${topCand.videoId}, score: ${topCand.score})`);
              return topCand.videoId;
            }
          } catch (e) {}
        }
      } catch (err) {
        // continue to next query
      }
    }
  } catch (err) {
    console.warn(`YouTube resolve error for "${rawArtist} - ${rawTitle}":`, err);
  }
  return null;
}

// 2c. On-Demand YouTube ID Resolver (Background search scraper with Precision Matching)
app.get("/api/resolve", async (req, res) => {
  const { title, artist, duration } = req.query;
  if (!title || !artist) {
    return res.status(400).json({ error: "Title and artist are required" });
  }

  console.log(`Resolving stream for: "${artist} - ${title}" (durationHint: ${duration || 'none'})`);

  try {
    const videoId = await resolveBestYouTubeMatch(String(title), String(artist), duration as string, false);

    if (videoId) {
      // Record this video as a downloaded track
      const dlPath = path.join(writableDataDir, "downloaded.json");
      try {
        const dir = path.dirname(dlPath);
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
        let existing: any[] = [];
        if (fs.existsSync(dlPath)) {
          existing = JSON.parse(fs.readFileSync(dlPath, "utf-8"));
        }
        const newEntry = { id: videoId, title: String(title), artist: String(artist), album: "Unknown Album", duration: String(duration || "0:00") };
        const updated = [...existing.filter(e => e.id !== videoId), newEntry];
        fs.writeFileSync(dlPath, JSON.stringify(updated, null, 2));
      } catch (e) {
        console.error('Failed to update downloaded list:', e);
      }
      console.log(`Resolved "${artist} - ${title}" to embeddable videoId: ${videoId}`);
      return res.json({ success: true, videoId });
    }
  } catch (err) {
    console.error("Failed to resolve stream ID:", err);
  }

  return res.status(404).json({ success: false, error: "Could not find a matching track" });
});

app.get("/api/resolve-mv", async (req, res) => {
  const { title, artist, duration } = req.query;
  if (!title || !artist) {
    return res.status(400).json({ error: "Title and artist are required" });
  }

  console.log(`Resolving official Music Video (MV) for: "${artist} - ${title}"`);

  try {
    const videoId = await resolveBestYouTubeMatch(String(title), String(artist), duration as string, true);
    if (videoId) {
      console.log(`Resolved official MV for "${artist} - ${title}" to videoId: ${videoId}`);
      return res.json({ success: true, videoId });
    }
  } catch (err) {
    console.error("Failed to resolve MV stream ID:", err);
  }

  return res.status(404).json({ success: false, error: "Could not find official music video" });
});

// ----------------------------------------------------
// DOWNLOAD TRACK MANAGEMENT ENDPOINTS
// ----------------------------------------------------
function getDownloadedTracksFilePath() {
  return path.join(writableDataDir, "downloaded.json");
}

function readDownloadedTrackEntries() {
  const filePath = getDownloadedTracksFilePath();
  if (!fs.existsSync(filePath)) {
    return [] as any[];
  }

  try {
    const data = fs.readFileSync(filePath, "utf-8");
    const parsed = JSON.parse(data) as any[];
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn("Failed to read downloaded tracks metadata:", err);
    return [] as any[];
  }
}

function writeDownloadedTrackEntries(entries: any[]) {
  const filePath = getDownloadedTracksFilePath();
  fs.writeFileSync(filePath, JSON.stringify(entries, null, 2));
}

function sanitizeTrackId(id: string): string {
  return String(id || "").trim().replace(/[^a-zA-Z0-9_-]/g, "");
}

function findOfflineAudioFile(trackId: string) {
  const safeId = sanitizeTrackId(trackId);
  if (!safeId) return null;
  const files = fs.existsSync(offlineAudioDir) ? fs.readdirSync(offlineAudioDir) : [];
  const match = files.find((file) => file.startsWith(`${safeId}.`) && !file.endsWith('.part'));
  if (!match) return null;
  return path.join(offlineAudioDir, match);
}

function _unusedFindOfflineAudio(trackId: string) {
  if (!trackId) return null;
  const files = fs.existsSync(offlineAudioDir) ? fs.readdirSync(offlineAudioDir) : [];
  const match = files.find((file) => file.startsWith(`${trackId}.`) && !file.endsWith('.part'));
  if (!match) return null;
  return path.join(offlineAudioDir, match);
}

function buildOfflineTrackPayload(track: any) {
  const offlineFile = findOfflineAudioFile(String(track.id));
  return {
    ...track,
    offlineReady: Boolean(offlineFile),
    offlineFile: offlineFile ? `/api/offline-audio/${encodeURIComponent(track.id)}` : undefined,
  };
}

function deleteOfflineAudioForTrack(trackId: string) {
  const existingFile = findOfflineAudioFile(trackId);
  if (existingFile && fs.existsSync(existingFile)) {
    try {
      fs.unlinkSync(existingFile);
      console.log(`Deleted offline audio cache: ${existingFile}`);
    } catch (err) {
      console.warn(`Failed to delete offline audio cache ${existingFile}:`, err);
    }
  }
}

/**
 * Resolves the path to the yt-dlp binary.
 * Checks bundled Electron resources (process.resourcesPath/tools/bin/yt-dlp.exe),
 * unpacked asar directories, user data, workspace tools folder, and system PATH.
 */
function findYtDlpBinary(): string | null {
  const resourcesDir = (process as any).resourcesPath || process.env.RESOURCES_PATH || '';
  const isWindows = process.platform === 'win32';
  const binaryNames = isWindows ? ['yt-dlp.exe', 'yt-dlp'] : ['yt-dlp', 'yt-dlp.exe'];

  const candidateBases = [
    // 1. Packaged Electron resourcesPath (e.g. <install_dir>/resources/tools/bin/yt-dlp.exe)
    resourcesDir ? path.join(resourcesDir, 'tools', 'bin') : '',
    resourcesDir ? path.join(resourcesDir, 'app.asar.unpacked', 'tools', 'bin') : '',
    resourcesDir ? path.join(resourcesDir, 'tools') : '',
    resourcesDir ? path.join(resourcesDir, 'bin') : '',
    resourcesDir,

    // 2. User Data Directory (e.g. AppData/Roaming/AeroMusic/tools/bin)
    process.env.USER_DATA_PATH ? path.join(process.env.USER_DATA_PATH, 'tools', 'bin') : '',
    process.env.USER_DATA_PATH ? path.join(process.env.USER_DATA_PATH, 'bin') : '',

    // 3. Current working directory & workspace relative
    path.join(process.cwd(), 'tools', 'bin'),
    path.join(process.cwd(), 'tools'),
    path.join(process.cwd(), 'bin'),
    path.join(currentDirname, '..', 'tools', 'bin'),
    path.join(currentDirname, '..', '..', 'tools', 'bin'),
    path.join(currentDirname, 'tools', 'bin'),
    path.join(currentDirname, 'bin'),

    // 4. Custom directory override
    process.env.YT_DLP_DIR || '',
    !isWindows ? '/tmp' : '',
  ].filter(Boolean) as string[];

  // Explicit env var pointing directly to executable
  if (process.env.YT_DLP_PATH && fs.existsSync(process.env.YT_DLP_PATH)) {
    return process.env.YT_DLP_PATH;
  }

  for (const base of candidateBases) {
    for (const name of binaryNames) {
      const fullPath = path.join(base, name);
      try {
        if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
          return fullPath;
        }
      } catch {
        // continue
      }
    }
  }

  return null;
}

/**
 * Resolves the path to the ffmpeg binary.
 * Checks bundled Electron resources (process.resourcesPath/tools/bin/ffmpeg.exe),
 * unpacked asar directories, user data, workspace tools folder, and system PATH.
 */
function findFfmpegBinary(): string | null {
  const resourcesDir = (process as any).resourcesPath || process.env.RESOURCES_PATH || '';
  const isWindows = process.platform === 'win32';
  const binaryNames = isWindows ? ['ffmpeg.exe', 'ffmpeg'] : ['ffmpeg', 'ffmpeg.exe'];

  const candidateBases = [
    // 1. Packaged Electron resourcesPath (e.g. <install_dir>/resources/tools/bin/ffmpeg.exe)
    resourcesDir ? path.join(resourcesDir, 'tools', 'bin') : '',
    resourcesDir ? path.join(resourcesDir, 'app.asar.unpacked', 'tools', 'bin') : '',
    resourcesDir ? path.join(resourcesDir, 'tools') : '',
    resourcesDir ? path.join(resourcesDir, 'bin') : '',
    resourcesDir,

    // 2. User Data Directory (e.g. AppData/Roaming/AeroMusic/tools/bin)
    process.env.USER_DATA_PATH ? path.join(process.env.USER_DATA_PATH, 'tools', 'bin') : '',
    process.env.USER_DATA_PATH ? path.join(process.env.USER_DATA_PATH, 'bin') : '',

    // 3. Current working directory & workspace relative
    path.join(process.cwd(), 'tools', 'bin'),
    path.join(process.cwd(), 'tools'),
    path.join(process.cwd(), 'bin'),
    path.join(currentDirname, '..', 'tools', 'bin'),
    path.join(currentDirname, '..', '..', 'tools', 'bin'),
    path.join(currentDirname, 'tools', 'bin'),
    path.join(currentDirname, 'bin'),

    // 4. Common standard Windows installations
    ...(isWindows ? [
      'C:\\ffmpeg\\bin',
      'C:\\ffmpeg',
      'C:\\Program Files\\ffmpeg\\bin',
      'C:\\Program Files\\ffmpeg',
      'C:\\Program Files (x86)\\ffmpeg\\bin',
      'C:\\ProgramData\\chocolatey\\bin',
      path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links'),
    ] : [
      '/usr/local/bin',
      '/usr/bin',
      '/opt/homebrew/bin'
    ]),

    // 5. Custom directory override
    process.env.FFMPEG_DIR || '',
  ].filter(Boolean) as string[];

  // Explicit env var pointing directly to executable
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
    return process.env.FFMPEG_PATH;
  }

  for (const base of candidateBases) {
    for (const name of binaryNames) {
      const fullPath = path.join(base, name);
      try {
        if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
          return fullPath;
        }
      } catch {
        // continue
      }
    }
  }

  return null;
}

function downloadTrackForOfflineCache(track: any): Promise<{ success: boolean; offlineFile?: string; error?: string }> {
  return new Promise((resolve) => {
    const trackId = sanitizeTrackId(String(track.id || ""));
    if (!trackId) {
      resolve({ success: false, error: "Track id is missing." });
      return;
    }

    const existingFile = findOfflineAudioFile(trackId);
    if (existingFile) {
      resolve({ success: true, offlineFile: `/api/offline-audio/${encodeURIComponent(trackId)}` });
      return;
    }

    try {
      if (!fs.existsSync(offlineAudioDir)) {
        fs.mkdirSync(offlineAudioDir, { recursive: true });
      }
    } catch (err) {
      resolve({ success: false, error: "Failed to prepare cache directory." });
      return;
    }

    const outputTemplate = path.join(offlineAudioDir, `${trackId}.%(ext)s`);
    const youtubeUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(trackId)}`;

    // Discover bundled or system binaries
    const discoveredYtDlp = findYtDlpBinary();
    const discoveredFfmpeg = findFfmpegBinary();

    if (discoveredYtDlp) {
      console.log(`[OfflineCache] Discovered yt-dlp binary at: ${discoveredYtDlp}`);
    } else {
      console.log(`[OfflineCache] Bundled yt-dlp binary not found on disk, falling back to system PATH.`);
    }

    if (discoveredFfmpeg) {
      console.log(`[OfflineCache] Discovered ffmpeg binary at: ${discoveredFfmpeg}`);
    } else {
      console.log(`[OfflineCache] Bundled ffmpeg binary not found on disk, falling back to system PATH.`);
    }

    // Prepare ffmpeg arguments and env path injection
    const extraArgs: string[] = [];
    const extraEnvPaths: string[] = [];

    if (discoveredFfmpeg) {
      const ffmpegDir = path.dirname(discoveredFfmpeg);
      extraArgs.push("--ffmpeg-location", ffmpegDir);
      extraEnvPaths.push(ffmpegDir);
    }
    if (discoveredYtDlp) {
      const ytDlpDir = path.dirname(discoveredYtDlp);
      extraEnvPaths.push(ytDlpDir);
    }

    const metadataArgs = ["--add-metadata", "--embed-thumbnail", "--convert-thumbnails", "jpg"];
    const baseArgs = [
      "--no-warnings",
      "--no-playlist",
      "--extract-audio",
      "--audio-format", "mp3",
      "--audio-quality", "0",
      ...metadataArgs,
      ...extraArgs,
      "--output", outputTemplate,
      youtubeUrl
    ];
    const fallbackArgs = [
      "--no-warnings",
      "--no-playlist",
      "--extract-audio",
      "--audio-format", "mp3",
      "--audio-quality", "0",
      ...extraArgs,
      "--output", outputTemplate,
      youtubeUrl
    ];

    // Build candidates list in order of preference
    const candidates: { command: string; args: string[] }[] = [];

    if (discoveredYtDlp) {
      candidates.push({ command: discoveredYtDlp, args: baseArgs });
      candidates.push({ command: discoveredYtDlp, args: fallbackArgs });
    }

    // System PATH fallbacks
    candidates.push(
      { command: "yt-dlp", args: baseArgs },
      { command: "yt-dlp.exe", args: baseArgs },
      { command: "python", args: ["-m", "yt_dlp", ...baseArgs] },
      { command: "python3", args: ["-m", "yt_dlp", ...baseArgs] },
      { command: "py", args: ["-m", "yt_dlp", ...baseArgs] }
    );

    // Prepare execution environment with ffmpeg and yt-dlp paths prepended to PATH
    const execEnv: NodeJS.ProcessEnv = { ...process.env };
    if (extraEnvPaths.length > 0) {
      const currentPath = execEnv.PATH || execEnv.Path || '';
      const newPath = `${extraEnvPaths.join(path.delimiter)}${path.delimiter}${currentPath}`;
      execEnv.PATH = newPath;
      execEnv.Path = newPath;
    }

    if (false) { const _unusedTry = (index: number) => {
      if (false) {
      if (index >= candidates.length) {
        }
    }}; }
    const tryNext = async (index: number) => {
      if (index >= candidates.length) {
        try {
          const mirror = await getYtStreamUrl(trackId);
          if (mirror?.url) {
            const resp = await fetch(mirror.url, { signal: AbortSignal.timeout(60000) });
            if (resp.ok) {
              const buf = Buffer.from(await resp.arrayBuffer());
              if (buf.length > 4096) {
                const ext = mirror.mimeType?.includes("webm") ? "webm" : "m4a";
                const outPath = path.join(offlineAudioDir, `${trackId}.${ext}`);
                fs.writeFileSync(outPath, buf);
                console.log(`[Download] Cached via mirror fallback: ${track.title} (${trackId}.${ext})`);
                resolve({ success: true, offlineFile: `/api/offline-audio/${encodeURIComponent(trackId)}` });
                return;
              }
            }
          }
        } catch (mirrorErr: any) {
          console.warn(`[Download] Mirror fallback failed for ${trackId}:`, mirrorErr?.message || mirrorErr);
        }
        const errorMsg = "yt-dlp could not download this track and mirror fallback was unavailable.";
        console.warn(`[Download] ${errorMsg}`);
        resolve({ success: false, error: errorMsg });
        return;
      }

      const candidate = candidates[index];
      console.log(`[Download] Attempting track ${trackId} (${track.title || 'Untitled'}) with: ${candidate.command}`);

      execFile(candidate.command, candidate.args, { timeout: 10 * 60 * 1000, env: execEnv }, (error, stdout, stderr) => {
        if (error) {
          console.warn(`Offline download attempt failed for ${track.title} with ${candidate.command}:`, stderr || error.message);
          tryNext(index + 1);
          return;
        }

        const cachedFile = findOfflineAudioFile(trackId);
        if (cachedFile) {
          console.log(`[Download] Successfully cached: ${track.title} (${trackId})`);
          resolve({ success: true, offlineFile: `/api/offline-audio/${encodeURIComponent(trackId)}` });
        } else {
          const ffmpegMsg = discoveredFfmpeg ? `(ffmpeg located at ${discoveredFfmpeg})` : "Check if ffmpeg is bundled in tools/bin or installed.";
          resolve({ success: false, error: `The audio file was not created. ${ffmpegMsg}` });
        }
      });
    };

    tryNext(0);
  });
}


// ---------------------------------------------------------------------------
// Direct audio stream URL extraction + proxy
// Uses @distube/ytdl-core (pure Node.js, no binary needed).
// The proxy endpoint (/api/stream/:id) pipes audio through our server so the
// <audio> element fetches same-origin — no CORS issues at all.
// ---------------------------------------------------------------------------

const streamUrlCache = new Map<string, { url: string; mimeType: string; expiresAt: number; directEligible?: boolean }>();
let ytDlpBlockedUntil = 0;

async function getPipedStreamUrl(videoId: string): Promise<{ url: string; mimeType: string } | null> {
  const instances = [
    "https://pipedapi.adminforge.de",
    "https://pipedapi.owo.si",
    "https://api.piped.private.coffee",
    "https://pipedapi.ducks.party",
    "https://pipedapi.drgns.space",
    "https://pipedapi.darkness.services"
  ];

  const tasks = instances.map(async (instance) => {
    try {
      const res = await fetch(`${instance}/streams/${videoId}`, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) throw new Error("Fetch failed");
      const data = await res.json() as any;
      if (data.audioStreams && data.audioStreams.length > 0) {
        const stream = data.audioStreams[0];
        return { url: stream.url, mimeType: stream.mimeType || "audio/mp4" };
      }
    } catch (e: any) {
      // Squelch individual failures, Promise.any will throw if all fail
    }
    throw new Error("Failed resolving on " + instance);
  });

  try {
    return await Promise.any(tasks);
  } catch (err) {
    return null;
  }
}

async function getInvidiousStreamUrl(videoId: string): Promise<{ url: string; mimeType: string } | null> {
  const instances = [
    "https://yewtu.be",
    "https://invidious.privacydev.net",
    "https://invidious.lunar.icu",
    "https://invidious.projectsegfau.lt",
    "https://invidious.slipfox.xyz"
  ];

  const tasks = instances.map(async (instance) => {
    try {
      const res = await fetch(`${instance}/api/v1/videos/${videoId}`, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) throw new Error("Fetch failed");
      const data = await res.json() as any;
      if (data.adaptiveFormats && data.adaptiveFormats.length > 0) {
        const audioStreams = data.adaptiveFormats.filter((f: any) => f.mimeType && f.mimeType.startsWith("audio/"));
        if (audioStreams.length > 0) {
          const url = audioStreams[0].url;
          const mimeType = audioStreams[0].mimeType?.split(";")[0] || "audio/mp4";
          return { url, mimeType };
        }
      }
    } catch (e: any) {
      // Squelch individual failures
    }
    throw new Error("Failed resolving on " + instance);
  });

  try {
    return await Promise.any(tasks);
  } catch (err) {
    return null;
  }
}

let linuxYtDlpDownloadPromise: Promise<string | null> | null = null;

async function ensureLinuxYtDlp(): Promise<string | null> {
  const existing = findYtDlpBinary();
  if (existing) return existing;
  if (process.platform !== 'linux') return null;

  if (!linuxYtDlpDownloadPromise) {
    linuxYtDlpDownloadPromise = (async () => {
      const targetPath = '/tmp/yt-dlp';
      try {
        console.log('[yt-dlp] Downloading Linux yt-dlp binary for cloud stream extraction...');
        const res = await fetch('https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux', {
          signal: AbortSignal.timeout(30000),
          redirect: 'follow',
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 1_000_000) throw new Error('Downloaded binary too small');
        fs.writeFileSync(targetPath, buf);
        fs.chmodSync(targetPath, 0o755);
        console.log('[yt-dlp] Linux binary ready at /tmp/yt-dlp');
        return targetPath;
      } catch (e: any) {
        console.warn('[yt-dlp] Linux binary bootstrap failed:', e?.message || e);
        linuxYtDlpDownloadPromise = null;
        return null;
      }
    })();
  }
  return linuxYtDlpDownloadPromise;
}

const streamFailCache = new Map<string, number>(); // videoId -> retryAfter timestamp
const STREAM_FAIL_TTL_MS = 3 * 60_000; // 3 min negative cache so failing IDs never hammer Render

async function getYtStreamUrl(videoId: string): Promise<{ url: string; mimeType: string; directEligible?: boolean } | null> {
  const cached = streamUrlCache.get(videoId);
  if (cached && cached.expiresAt > Date.now() + 60_000) {
    return { url: cached.url, mimeType: cached.mimeType, directEligible: cached.directEligible };
  }

  const failUntil = streamFailCache.get(videoId);
  if (failUntil && Date.now() < failUntil) {
    return null;
  }

  // YouTube blocks cloud hosting IPs from scraping directly.
  // On Render, try direct-eligible Piped/Invidious mirrors FIRST (with a strict timeout)
  // and NEVER download yt-dlp binaries inside a live request handler (prevents 502/OOM).
  const isRender = !!process.env.RENDER;
  if (isRender) {
    try {
      const mirrorPromise = Promise.any([
        getPipedStreamUrl(videoId).then((r) => (r ? r : Promise.reject(new Error("piped-null")))),
        getInvidiousStreamUrl(videoId).then((r) => (r ? r : Promise.reject(new Error("invidious-null")))),
      ]);
      const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 5500));
      const mirrorResult = await Promise.race([mirrorPromise, timeoutPromise]);
      if (mirrorResult) {
        console.log(`[stream-url] Render resolved ${videoId} via direct-eligible mirror`);
        const expiresAt = Date.now() + 2 * 3600_000;
        streamFailCache.delete(videoId);
        streamUrlCache.set(videoId, { url: mirrorResult.url, mimeType: mirrorResult.mimeType, expiresAt, directEligible: true });
        return { ...mirrorResult, directEligible: true };
      }
    } catch {
      // Mirrors failed; fall through to already-installed yt-dlp if not in cooldown
    }
  }

  // 1. Primary extractor (local/desktop) or fast fallback (Render if binary already present)
  const ytDlpPath = Date.now() < ytDlpBlockedUntil
    ? null
    : (isRender ? findYtDlpBinary() : (findYtDlpBinary() || (process.platform === 'linux' ? await ensureLinuxYtDlp() : null)));
  if (ytDlpPath) {
    try {
      const execResult = await new Promise<{ url: string; mimeType: string; expiresAt: number } | null>((resolve) => {
        execFile(
          ytDlpPath,
          [
            "-g",
            "-f", "bestaudio/best",
            "--no-playlist",
            "--no-warnings",
            "--no-check-certificates",
            `https://www.youtube.com/watch?v=${videoId}`
          ],
          { timeout: isRender ? 8000 : 12000 },
          (err, stdout, stderr) => {
            if (err || !stdout) {
              if (isRender && stderr && /Sign in to confirm|bot|403|429/i.test(stderr)) {
                ytDlpBlockedUntil = Date.now() + 10 * 60_000;
                console.warn("[stream-url] Render IP blocked by YouTube; cooling down yt-dlp for 10m");
              }
              return resolve(null);
            }
            const cleanUrl = stdout.trim().split("\n")[0].trim();
            if (cleanUrl && cleanUrl.startsWith("http")) {
              const expMatch = cleanUrl.match(/[?&]expire=(\d+)/);
              const expiresAt = expMatch ? parseInt(expMatch[1]) * 1000 : Date.now() + 4 * 3600_000;
              const mimeType = cleanUrl.includes("mime=audio%2Fwebm") ? "audio/webm" : "audio/mp4";
              resolve({ url: cleanUrl, mimeType, expiresAt });
            } else {
              resolve(null);
            }
          }
        );
      });

      if (execResult) {
        console.log(`[stream-url] yt-dlp extracted stream for ${videoId}`);
        streamUrlCache.set(videoId, execResult as any);
        return execResult;
      }
    } catch (e: any) {
      console.warn(`[stream-url] yt-dlp extraction failed for ${videoId}:`, e.message);
    }
  }

  // YouTube blocks cloud hosting IPs from scraping directly.
  // If running on Render, skip ytdl-core entirely to save 3s of timeouts and proceed to fast parallel lookups.
  // Skip ytdl-core on Render to avoid datacenter IP block timeouts.

  if (!isRender) {
    try {
      const info = await ytdl.getInfo(`https://www.youtube.com/watch?v=${videoId}`);
      const format = ytdl.chooseFormat(info.formats, {
        quality: "highestaudio",
        filter: "audioonly",
      });
      if (format && format.url) {
        const expMatch = format.url.match(/[?&]expire=(\d+)/);
        const expiresAt = expMatch ? parseInt(expMatch[1]) * 1000 : Date.now() + 4 * 3600_000;
        const mimeType = format.mimeType?.split(";")[0] || "audio/mp4";

        streamUrlCache.set(videoId, { url: format.url, mimeType, expiresAt });
        return { url: format.url, mimeType };
      }
    } catch (err: any) {
      console.warn(`[stream-url] ytdl-core failed for ${videoId}:`, err.message);
    }
  }

  // Avoid redundant second mirror pass on Render (already tried in parallel above)
  if (!isRender) {
    // Try parallel Piped API instances fallback
    const piped = await getPipedStreamUrl(videoId);
    if (piped) {
      console.log(`[stream-url] Resolved ${videoId} successfully via Piped API parallel fallback`);
      const expiresAt = Date.now() + 2 * 3600_000;
      streamFailCache.delete(videoId);
      streamUrlCache.set(videoId, { url: piped.url, mimeType: piped.mimeType, expiresAt, directEligible: true });
      return piped;
    }

    // Try parallel Invidious API instances fallback
    const invidious = await getInvidiousStreamUrl(videoId);
    if (invidious) {
      console.log(`[stream-url] Resolved ${videoId} successfully via Invidious API parallel fallback`);
      const expiresAt = Date.now() + 2 * 3600_000;
      streamFailCache.delete(videoId);
      streamUrlCache.set(videoId, { url: invidious.url, mimeType: invidious.mimeType, expiresAt, directEligible: true });
      return invidious;
    }
  }

  if (isRender) {
    streamFailCache.set(videoId, Date.now() + STREAM_FAIL_TTL_MS);
  }
  return null;
}

// Returns a same-origin proxy URL so the <audio> element never needs CORS
app.get("/api/stream-url", async (req, res) => {
  const videoId = sanitizeTrackId(req.query.id as string || "");
  if (!videoId) return res.status(400).json({ success: false, error: "id required" });

  // If the track is already downloaded locally, serve that directly
  const localFile = findOfflineAudioFile(videoId);
  if (localFile && fs.existsSync(localFile)) {
    return res.json({ success: true, url: `/api/offline-audio/${encodeURIComponent(videoId)}`, local: true });
  }

  try {
    const result = await getYtStreamUrl(videoId);
    if (!result) {
      return res.status(503).json({
        success: false,
        error: "Stream URL extraction unavailable on this server right now."
      });
    }
    // Return both relative proxy URL (for web/desktop) and raw directUrl (for native Android MediaPlayer)
    res.json({
      success: true,
      url: `/api/stream/${encodeURIComponent(videoId)}`,
      directUrl: result.url,
      directEligible: !!result.directEligible
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || "Unknown error" });
  }
});

// Proxy the actual audio bytes through our server → zero CORS issues
app.get("/api/stream/:id", async (req, res) => {
  const videoId = sanitizeTrackId(req.params.id);
  if (!videoId) return res.status(400).json({ error: "Invalid track id" });

  // Serve local offline file if present
  const localFile = findOfflineAudioFile(videoId);
  if (localFile && fs.existsSync(localFile)) {
    return res.sendFile(localFile);
  }

  try {
    const streamInfo = await getYtStreamUrl(videoId);
    if (!streamInfo || !streamInfo.url) {
      return res.status(404).json({ error: "Stream URL not found" });
    }

    // Offload egress bandwidth when the resolved URL is directly playable from a public mirror
    if (streamInfo.directEligible && process.env.RENDER) {
      res.setHeader("Access-Control-Allow-Origin", "*");
      return res.redirect(302, streamInfo.url);
    }

    const forwardHeaders: Record<string, string> = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      "Referer": "https://www.youtube.com/",
      "Origin": "https://www.youtube.com"
    };

    if (req.headers.range) {
      forwardHeaders["Range"] = String(req.headers.range);
    }

    const response = await fetch(streamInfo.url, {
      headers: forwardHeaders
    });

    if (!response.ok && response.status !== 206) {
      throw new Error(`Failed to fetch stream from mirror: ${response.status} ${response.statusText}`);
    }

    res.status(response.status);

    const contentType = response.headers.get("content-type") || streamInfo.mimeType || "audio/mp4";
    const contentLength = response.headers.get("content-length");
    const contentRange = response.headers.get("content-range");
    const acceptRanges = response.headers.get("accept-ranges") || "bytes";

    res.setHeader("Content-Type", contentType);
    res.setHeader("Accept-Ranges", acceptRanges);
    if (contentLength) res.setHeader("Content-Length", contentLength);
    if (contentRange) res.setHeader("Content-Range", contentRange);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Access-Control-Allow-Origin", "*");

    if (response.body) {
      const { Readable } = await import("stream");
      // @ts-ignore
      const nodeStream = Readable.fromWeb(response.body as any);
      res.on("close", () => {
        if (!res.writableEnded) {
          try {
            nodeStream.destroy();
          } catch (_) {}
        }
      });
      nodeStream.on("error", (streamErr: any) => {
        console.warn("[stream] Upstream stream error:", streamErr?.message || streamErr);
        try {
          if (!res.headersSent) res.status(502).end();
          else res.destroy();
        } catch (_) {}
      });
      res.on("error", () => {
        try { nodeStream.destroy(); } catch (_) {}
      });
      nodeStream.pipe(res);
    } else {
      res.end();
    }
  } catch (err: any) {
    console.error("[stream] Error in proxy stream:", err.message);
    if (!res.headersSent) res.status(500).json({ error: err.message });
  }
});


// List all downloaded tracks
app.get("/api/downloaded", (req, res) => {
  try {
    const allTracks = readDownloadedTrackEntries();
    const activeTracks = allTracks.map(buildOfflineTrackPayload);
    writeDownloadedTrackEntries(activeTracks);
    res.json({ success: true, tracks: activeTracks });
  } catch (err) {
    console.warn("Failed to read downloaded tracks:", err);
    res.json({ success: true, tracks: [] });
  }
});

app.post("/api/download", async (req, res) => {
  try {
    const track = req.body?.track;
    if (!track?.id) {
      return res.status(400).json({ success: false, error: "Track id is required." });
    }

    const result = await downloadTrackForOfflineCache(track);
    if (!result.success) {
      return res.status(500).json({ success: false, error: result.error || "Failed to cache track offline." });
    }

    const entries = readDownloadedTrackEntries();
    const existingIndex = entries.findIndex((entry: any) => entry.id === track.id);
    const nextEntry = {
      id: track.id,
      title: track.title || "Unknown Title",
      artist: track.artist || "Unknown Artist",
      album: track.album || "Unknown Album",
      thumbnail: track.thumbnail || "",
      duration: track.duration || "0:00",
      genre: track.genre || "Music",
      offlineReady: true,
      offlineFile: result.offlineFile,
    };

    if (existingIndex >= 0) {
      entries[existingIndex] = nextEntry;
    } else {
      entries.push(nextEntry);
    }

    writeDownloadedTrackEntries(entries);
    res.json({ success: true, offlineFile: result.offlineFile });
  } catch (err: any) {
    console.error("Failed to cache track offline:", err);
    res.status(500).json({ success: false, error: err.message || "Failed to cache track offline." });
  }
});

app.get("/api/offline-audio/:id", (req, res) => {
  const { id } = req.params;
  const localFile = findOfflineAudioFile(id);
  if (!localFile || !fs.existsSync(localFile)) {
    return res.status(404).json({ success: false, error: "Offline audio not found." });
  }

  res.sendFile(localFile);
});

// Diagnostic endpoint to check discovered yt-dlp and ffmpeg binaries
app.get("/api/offline/tools-status", (req, res) => {
  const ytDlpPath = findYtDlpBinary();
  const ffmpegPath = findFfmpegBinary();
  res.json({
    success: true,
    ytdlp: {
      found: Boolean(ytDlpPath),
      path: ytDlpPath,
    },
    ffmpeg: {
      found: Boolean(ffmpegPath),
      path: ffmpegPath,
    },
    resourcesPath: (process as any).resourcesPath || process.env.RESOURCES_PATH || null,
    userDataPath: process.env.USER_DATA_PATH || null,
  });
});


// Bulk delete downloaded tracks
app.post("/api/downloaded/bulk-delete", (req, res) => {
  const { ids } = req.body;
  const deleteFiles = req.query.deleteFile === "true";
  
  if (!ids || !Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ success: false, error: "Track IDs array is required" });
  }

  const filePath = path.join(writableDataDir, "downloaded.json");
  try {
    if (!fs.existsSync(filePath)) {
      return res.json({ success: true, removed: 0 });
    }
    
    const data = fs.readFileSync(filePath, "utf-8");
    let tracks = JSON.parse(data) as any[];
    const originalLen = tracks.length;

    const idsSet = new Set(ids);
    
    if (deleteFiles) {
      const tracksToDelete = tracks.filter(t => idsSet.has(t.id));
      for (const trackToDelete of tracksToDelete) {
        deleteOfflineAudioForTrack(trackToDelete.id);
      }
    }

    tracks = tracks.filter(t => !idsSet.has(t.id));
    fs.writeFileSync(filePath, JSON.stringify(tracks, null, 2));

    res.json({ success: true, removed: originalLen - tracks.length });
  } catch (err) {
    console.error("Failed to bulk delete tracks:", err);
    res.status(500).json({ success: false, error: "Bulk deletion failed" });
  }
});

// Delete a downloaded track by its YouTube video id
app.delete("/api/downloaded/:id", (req, res) => {
  const { id } = req.params;
  const filePath = path.join(writableDataDir, "downloaded.json");
  try {
    if (!fs.existsSync(filePath)) {
      return res.json({ success: true, removed: 0 });
    }
    const data = fs.readFileSync(filePath, "utf-8");
    let tracks = JSON.parse(data) as any[];
    const originalLen = tracks.length;

    const trackToDelete = tracks.find(t => t.id === id);
    if (trackToDelete && req.query.deleteFile === "true") {
      deleteOfflineAudioForTrack(id);
    }

    tracks = tracks.filter(t => t.id !== id);
    fs.writeFileSync(filePath, JSON.stringify(tracks, null, 2));
    res.json({ success: true, removed: originalLen - tracks.length });
  } catch (err) {
    console.error("Failed to delete track:", err);
    res.status(500).json({ success: false, error: "Deletion failed" });
  }
});

// 2c. Track / Song Radio — Powered by native YouTube Music Automix
app.get("/api/radio/:videoId", async (req, res, next) => {
  const { videoId } = req.params;
  if (videoId === "fm" || videoId === "personalized") return next();
  const limitVal = parseInt((req.query.limit as string) || "25", 10);
  if (!videoId) {
    return res.status(400).json({ success: false, error: "videoId is required" });
  }

  try {
    const radioTracks = await ytMusicGetTrackRadio(videoId, limitVal);
    return res.json({ success: true, tracks: radioTracks });
  } catch (err: any) {
    console.warn(`[Song Radio] Failed for videoId "${videoId}":`, err.message || err);
    return res.json({ success: true, tracks: [] });
  }
});

// 3. AI DJ / Vibe Assistant: Generates customized playlists via YouTube Music
app.post("/api/recommendations", async (req, res) => {
  const { vibe } = req.body;
  if (!vibe || typeof vibe !== "string") {
    return res.status(400).json({ error: "Vibe description is required" });
  }

  const lowVibe = vibe.toLowerCase().trim();
  let tracks: any[] = [];
  let commentary = "";

  const playMatch = lowVibe.match(/^(?:play|search(?:\s+for)?|find(?:\s+songs(?:\s+by)?)?)\s+(.+)$/i);
  const humMatch = lowVibe.match(/(?:goes\s+like|humming|hum\s+a\s+tune|sound\s+like)\s+(.+)$/i);

  if (playMatch) {
    const term = playMatch[1];
    commentary = `Aero DJ spinning! Searching YouTube Music for "${term}"... I've lined up the top hits for you!`;
    try {
      const searchRes = await ytMusicSearch(term);
      tracks = searchRes.allTracks.slice(0, 15);
    } catch (err: any) {
      console.warn(`YouTube Music live search failed in voice intent for "${term}":`, err.message || err);
    }
  } else if (humMatch) {
    const tuneDesc = humMatch[1];
    commentary = `I hear you humming! Decoding that "${tuneDesc}" tune on YouTube Music to find the perfect match!`;
    try {
      const searchRes = await ytMusicSearch(tuneDesc);
      tracks = searchRes.allTracks.slice(0, 15);
    } catch (err: any) {
      console.warn(`Hum matching failed for "${tuneDesc}":`, err.message || err);
    }
  }

  if (tracks.length === 0) {
    let searchTerm = "pop";
    if (lowVibe.includes("study") || lowVibe.includes("chill") || lowVibe.includes("lo-fi") || lowVibe.includes("lofi") || lowVibe.includes("relax")) {
      commentary = `Aero DJ in the house. Setting the dials to absolute tranquility. For your relaxed "${vibe}" headspace, here are some chillhop and lo-fi tracks from YouTube Music.`;
      searchTerm = "lofi study chill beats";
    } else if (lowVibe.includes("workout") || lowVibe.includes("gym") || lowVibe.includes("energy") || lowVibe.includes("dance") || lowVibe.includes("party")) {
      commentary = `Aero DJ kicking it into overdrive! You asked for high energy "${vibe}" and we are delivering! Turn up the volume and let's smash those goals!`;
      searchTerm = "workout dance energy hits";
    } else if (lowVibe.includes("rock") || lowVibe.includes("classic") || lowVibe.includes("guitar")) {
      commentary = `Aero DJ spinning some heavy vinyl. For your "${vibe}" craving, we are diving deep into driving guitars, legendary vocals, and rock anthems!`;
      searchTerm = "classic rock hits";
    } else if (lowVibe.includes("80") || lowVibe.includes("retro") || lowVibe.includes("synth") || lowVibe.includes("wave")) {
      commentary = `Aero DJ initiating retro protocols. Travel back to the golden era of synthesizer greatness. Here's a pulse-pounding retrowave selection!`;
      searchTerm = "synthwave retrowave 80s";
    } else {
      commentary = `Aero DJ here! I've tuned into your wavelength. For that spectacular "${vibe}" vibe, here are some excellent matched tracks.`;
      searchTerm = lowVibe;
    }

    try {
      tracks = await ytMusicGetCurated(searchTerm, 15);
    } catch (err: any) {
      console.warn(`Vibe search failed for "${searchTerm}":`, err.message || err);
    }
  }

  return res.json({
    success: true,
    tracks,
    djCommentary: commentary,
    isOffline: false
  });
});

// 3b. AI Spotify-Grade Personalization Engine: Daylist, Daily Mixes, Discover Weekly, and Contextual Bandits
app.post("/api/recommendations/personalized", async (req, res) => {
  const {
    likedTracks,
    currentTrack,
    topArtists = [],
    topGenres = [],
    recentTracks = [],
    timeOfDay = "afternoon",
    playlistType = "default",
    vibe,
    seedQuery,
    limit,
    allowExplicit = true
  } = req.body;
  const limitVal = parseInt((limit as string) || "30", 10);
  
  let candidates: any[] = [];
  const seenCandidates = new Set<string>();

  const cleanKey = (t: any) => `${(t.title || "").toLowerCase().trim()} - ${(t.artist || "").toLowerCase().trim()}`;
  const likedKeys = new Set(Array.isArray(likedTracks) ? likedTracks.map(cleanKey) : []);
  const recentKeys = new Set(Array.isArray(recentTracks) ? recentTracks.map(cleanKey) : []);

  const topArts: string[] = Array.isArray(topArtists) ? topArtists.filter(Boolean) : [];
  const topGens: string[] = Array.isArray(topGenres) ? topGenres.filter(Boolean) : [];

  // Helper to add unique tracks to candidate list
  const addCandidates = (tracks: any[], allowLikedRecent = true) => {
    for (const t of tracks) {
      if (!t || !t.id || !t.title) continue;
      if (allowExplicit === false && (t.isExplicit === true || /[\(\[]\s*explicit\s*[\)\]]/i.test(t.title))) continue;
      const k = cleanKey(t);
      if (!allowLikedRecent && (likedKeys.has(k) || recentKeys.has(k))) {
        continue;
      }
      if (!seenCandidates.has(k)) {
        seenCandidates.add(k);
        candidates.push(t);
      }
    }
  };

  // 1. Determine Circadian Time-of-Day Context & Dynamic Spotify-Style Daylist Info
  const hour = new Date().getHours();
  const dayName = new Date().toLocaleDateString("en-US", { weekday: "long" }).toLowerCase();
  
  let timeSlot = timeOfDay;
  let circadianMood = "upbeat energy";
  let timeSlotTitle = "afternoon";

  if (hour >= 5 && hour < 9) {
    timeSlot = "early-morning";
    circadianMood = "acoustic calm wake-up";
    timeSlotTitle = "early morning";
  } else if (hour >= 9 && hour < 12) {
    timeSlot = "morning";
    circadianMood = "fresh focus morning coffee";
    timeSlotTitle = "morning";
  } else if (hour >= 12 && hour < 17) {
    timeSlot = "afternoon";
    circadianMood = "upbeat hits afternoon rhythm";
    timeSlotTitle = "afternoon";
  } else if (hour >= 17 && hour < 20) {
    timeSlot = "sunset";
    circadianMood = "sunset golden hour chill";
    timeSlotTitle = "sunset";
  } else if (hour >= 20 && hour < 23) {
    timeSlot = "evening";
    circadianMood = "evening unwind acoustic melodies";
    timeSlotTitle = "evening";
  } else {
    timeSlot = "late-night";
    circadianMood = "midnight lofi study night beats";
    timeSlotTitle = "late night";
  }

  // Primary and secondary taste anchors
  const primaryGenre = topGens[0] || (timeSlot === "late-night" ? "lofi" : "pop");
  const secondaryGenre = topGens[1] || "acoustic";
  const primaryArtist = topArts[0] || "";
  const secondaryArtist = topArts[1] || "";

  // Dynamic Spotify Daylist Title & Description
  const daylistTitle = `${primaryGenre} ${circadianMood.split(" ")[0]} ${dayName} ${timeSlotTitle} daylist`.toLowerCase();
  const daylistDescription = `Your personal soundtrack for ${dayName} ${timeSlotTitle}, blending ${primaryGenre} and ${circadianMood.split(" ")[0]} vibes.`;

  try {
    // ═══════════════════════════════════════════════════════════════════════════
    // A. DAYLIST ENGINE (Circadian Context + Time-of-Day Vector)
    // ═══════════════════════════════════════════════════════════════════════════
    if (playlistType === "daylist") {
      // 1. First: Try authentic collaborative radio on user's recent or liked track matching the time
      const seedTrack = (recentTracks && recentTracks.length > 0) ? recentTracks[0] : (likedTracks && likedTracks.length > 0 ? likedTracks[0] : null);
      if (seedTrack && seedTrack.id) {
        try {
          const radioTracks = await ytMusicGetTrackRadio(seedTrack.id, 15);
          addCandidates(radioTracks);
        } catch {}
      }

      // 2. Second: Search targeted circadian micro-mood songs from YouTube Music
      const daylistQueries = [
        `${primaryGenre} ${circadianMood}`,
        primaryArtist ? `${primaryArtist} ${timeSlotTitle}` : `${secondaryGenre} ${timeSlotTitle}`,
        `${primaryGenre} hits`
      ];

      for (const q of daylistQueries) {
        if (candidates.length >= limitVal * 2) break;
        const res = await ytMusicSearchSongs(q, 15);
        addCandidates(res);
      }
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // B. DAILY MIXES 1-6 (Taste Clustering / Community Partitioning)
    // ═══════════════════════════════════════════════════════════════════════════
    else if (playlistType.startsWith("daily-mix")) {
      const mixNum = parseInt(playlistType.replace("daily-mix-", "").replace("daily-mix", "") || "1", 10);
      let clusterArtist = "";
      let clusterGenre = "";
      let clusterSeedQuery = "";

      if (mixNum === 1) {
        // Cluster 1: Primary favorite artist & genre
        clusterArtist = topArts[0] || "";
        clusterGenre = topGens[0] || "Pop";
        clusterSeedQuery = clusterArtist ? `${clusterArtist} top hits` : `${clusterGenre} hits`;
      } else if (mixNum === 2) {
        // Cluster 2: Secondary favorite artist & genre
        clusterArtist = topArts[1] || topArts[0] || "";
        clusterGenre = topGens[1] || "Acoustic";
        clusterSeedQuery = clusterArtist ? `${clusterArtist} hits` : `${clusterGenre} favorites`;
      } else if (mixNum === 3) {
        // Cluster 3: Alternative / Chill / Lofi cluster
        clusterArtist = topArts[2] || "";
        clusterGenre = topGens[2] || "Lo-Fi";
        clusterSeedQuery = clusterArtist ? `${clusterArtist} chill` : `${clusterGenre} chill beats`;
      } else if (mixNum === 4) {
        // Cluster 4: High-energy / Dance / Workout
        clusterArtist = topArts[3] || "";
        clusterGenre = "Workout";
        clusterSeedQuery = `${topGens[0] || "pop"} workout energy`;
      } else if (mixNum === 5) {
        // Cluster 5: Nostalgia / Acoustic / Melodies
        clusterArtist = topArts[4] || "";
        clusterGenre = "Acoustic";
        clusterSeedQuery = clusterArtist ? `${clusterArtist} acoustic unplugged` : `acoustic melodies favorites`;
      } else {
        // Cluster 6: Fresh discoveries
        clusterGenre = topGens[3] || "Indie";
        clusterSeedQuery = `${clusterGenre} discoveries hits`;
      }

      // Blend 60% familiar artist hits + 40% collaborative radio discovery
      if (clusterArtist) {
        const artistSongs = await ytMusicSearchSongs(clusterSeedQuery, 15);
        addCandidates(artistSongs);

        if (artistSongs.length > 0 && artistSongs[0].id) {
          try {
            const radioTracks = await ytMusicGetTrackRadio(artistSongs[0].id, 15);
            addCandidates(radioTracks);
          } catch {}
        }
      } else {
        const genreSongs = await ytMusicSearchSongs(clusterSeedQuery, 25);
        addCandidates(genreSongs);
      }
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // C. DISCOVER WEEKLY (Collaborative Filtering with Negative History Filter)
    // ═══════════════════════════════════════════════════════════════════════════
    else if (playlistType === "discover-weekly") {
      // Pick up to 3 liked seeds
      const likedSeeds = Array.isArray(likedTracks) ? likedTracks.slice(0, 3) : [];
      for (const track of likedSeeds) {
        if (track && track.id) {
          try {
            const radioTracks = await ytMusicGetTrackRadio(track.id, 15);
            // Strictly exclude already liked and recently played tracks!
            addCandidates(radioTracks, false);
          } catch {}
        }
      }

      // Add related discoveries for top genres
      for (const g of topGens.slice(0, 2)) {
        if (candidates.length >= limitVal * 2) break;
        const freshGenre = await ytMusicSearchSongs(`${g} indie discoveries`, 15);
        addCandidates(freshGenre, false);
      }
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // D. SONG / TRACK RADIO
    // ═══════════════════════════════════════════════════════════════════════════
    else if (playlistType === "radio" && currentTrack && currentTrack.id) {
      try {
        const radioTracks = await ytMusicGetTrackRadio(currentTrack.id, limitVal);
        addCandidates(radioTracks);
      } catch {}
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // E. CUSTOM VIBE OR SEED QUERY
    // ═══════════════════════════════════════════════════════════════════════════
    else if (seedQuery || vibe) {
      const queryStr = seedQuery || `${primaryGenre} ${vibe}`;
      const queryTracks = await ytMusicSearchSongs(queryStr, 25);
      addCandidates(queryTracks);

      if (queryTracks.length > 0 && queryTracks[0].id) {
        try {
          const radioTracks = await ytMusicGetTrackRadio(queryTracks[0].id, 15);
          addCandidates(radioTracks);
        } catch {}
      }
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // F. DEFAULT PERSONALIZED BLEND
    // ═══════════════════════════════════════════════════════════════════════════
    else {
      // If current track exists, blend in its radio graph
      if (currentTrack && currentTrack.id) {
        try {
          const radioTracks = await ytMusicGetTrackRadio(currentTrack.id, 15);
          addCandidates(radioTracks);
        } catch {}
      }

      // Blend top artists and genres
      const defaultQueries = [
        primaryArtist ? `${primaryArtist} hits` : "Billboard Hits",
        `${primaryGenre} hits`,
        secondaryArtist ? `${secondaryArtist} hits` : "Top Global Hits"
      ];

      for (const q of defaultQueries) {
        if (candidates.length >= limitVal * 2) break;
        const res = await ytMusicSearchSongs(q, 15);
        addCandidates(res);
      }
    }

    // Fallback to local catalog if online returned zero tracks
    if (candidates.length < limitVal) {
      if (LOCAL_SONGS.length > 0) {
        addCandidates(LOCAL_SONGS.slice(0, limitVal));
      }
    }
  } catch (err: any) {
    console.warn("[Personalized Engine] Querying candidates failed:", err.message || err);
    if (LOCAL_SONGS.length > 0) {
      addCandidates(LOCAL_SONGS.slice(0, limitVal));
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // G. CONTEXTUAL BANDIT RERANKING & FATIGUE BALANCER
  // Max 3 tracks per artist to prevent single-artist monopolization
  // ═══════════════════════════════════════════════════════════════════════════
  const artistCounts: Record<string, number> = {};
  const balancedCandidates: any[] = [];

  for (const t of candidates) {
    const art = (t.artist || "Unknown").toLowerCase().trim();
    artistCounts[art] = (artistCounts[art] || 0) + 1;
    if (artistCounts[art] <= 3) {
      balancedCandidates.push(t);
    }
  }

  // Return the final curated set with daylist metadata
  const finalTracks = balancedCandidates.slice(0, limitVal);

  return res.json({
    success: true,
    tracks: finalTracks,
    daylistTitle,
    daylistDescription,
    timeSlot
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// 3c. HYBRID RADIO ENGINE: Live FM Directory (Radio Browser + TamilRadios) & Personalized Seed Radio
// ═══════════════════════════════════════════════════════════════════════════════
interface FmStation {
  id: string;
  name: string;
  streamUrl: string;
  logo: string;
  country: string;
  language: string;
  genre: string;
  bitrate: number;
  codec: string;
  isHls: boolean;
  isHttps: boolean;
  corsBlocked?: boolean;
  source: "tamilradios" | "radiobrowser";
}

async function probeHlsCors(url: string): Promise<boolean> {
  // Returns true if we get a response whose Access-Control-Allow-Origin
  // header does not allow arbitrary cross-origin XHR (e.g. missing or pinned
  // to a specific origin like https://dev.tamilradios.com).
  const checkHeaders = (res: Response): boolean => {
    const acao = (res.headers.get("access-control-allow-origin") || "").trim();
    return acao !== "*";
  };

  try {
    const headRes = await fetch(url, {
      method: "HEAD",
      headers: {
        "Origin": "https://aeromusic.app",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AeroMusic/1.0"
      },
      signal: AbortSignal.timeout(2500)
    });
    if (headRes.ok || (headRes.status >= 300 && headRes.status < 400)) {
      return checkHeaders(headRes);
    }
    if (headRes.status === 405 || headRes.status === 403) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2500);
      try {
        const getRes = await fetch(url, {
          method: "GET",
          headers: {
            "Origin": "https://aeromusic.app",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AeroMusic/1.0"
          },
          signal: controller.signal
        });
        const blocked = checkHeaders(getRes);
        controller.abort();
        return blocked;
      } finally {
        clearTimeout(timeout);
      }
    }
  } catch {
    // Do not falsely mark as CORS-blocked on transient network errors/timeouts.
  }
  return false;
}

const fmRadioCache = new Map<string, { stations: FmStation[]; cachedAt: number }>();
let tamilRadiosCache: { stations: FmStation[]; cachedAt: number } | null = null;
const RADIO_BROWSER_MIRRORS = [
  "https://de1.api.radio-browser.info",
  "https://fi1.api.radio-browser.info",
  "https://at1.api.radio-browser.info"
];

async function fetchTamilRadiosDirectory(): Promise<FmStation[]> {
  if (tamilRadiosCache && Date.now() - tamilRadiosCache.cachedAt < 30 * 60 * 1000) {
    return tamilRadiosCache.stations;
  }

  const collected: FmStation[] = [];
  const seenUrls = new Set<string>();
  const regex = /"slug":"([^"]+)","name":"([^"]+)",[^}]*?"genre":"([^"]*)","country":"([^"]*)","is_active":(true|false),"url":"([^"]*)","web_stream_url":"([^"]*)","image":"([^"]*)"/g;

  const fetchPage = async (pageNum: number): Promise<FmStation[]> => {
    const pagePath = pageNum === 1 ? "/" : `/page/${pageNum}`;
    try {
      const res = await fetch(`https://www.tamilradios.com${pagePath}`, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AeroMusic/1.0" },
        signal: AbortSignal.timeout(8000)
      });
      if (!res.ok) return [];
      const html = (await res.text()).replace(/\\"/g, '"');
      const items: FmStation[] = [];
      regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(html)) !== null) {
        if (m[5] !== "true") continue;
        const rawUrl = (m[7] || m[6] || "").replace(/\\u0026/g, "&").trim();
        if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) continue;

        const rawImg = (m[8] || "").trim();
        const logo = rawImg
          ? rawImg.startsWith("http")
            ? rawImg
            : `https://www.tamilradios.com${rawImg}`
          : "";

        items.push({
          id: `tr-${m[1]}`,
          name: m[2].trim(),
          streamUrl: rawUrl,
          logo,
          country: m[4].trim() || "India",
          language: "Tamil",
          genre: m[3].trim() || "Tamil FM",
          bitrate: 128,
          codec: rawUrl.toLowerCase().includes(".m3u8") ? "HLS" : "MP3/AAC",
          isHls: rawUrl.toLowerCase().includes(".m3u8"),
          isHttps: rawUrl.toLowerCase().startsWith("https://"),
          source: "tamilradios"
        });
      }
      return items;
    } catch (err: any) {
      console.warn(`[Radio/TamilRadios] Fetch failed for ${pagePath}:`, err?.message || err);
      return [];
    }
  };

  // Crawl ALL pages in parallel batches of 5 until a page returns 0 new stations (max 25 pages)
  const MAX_PAGES = 25;
  const BATCH_SIZE = 5;
  for (let startPage = 1; startPage <= MAX_PAGES; startPage += BATCH_SIZE) {
    const pageNums: number[] = [];
    for (let p = startPage; p < startPage + BATCH_SIZE && p <= MAX_PAGES; p++) {
      pageNums.push(p);
    }
    const batchResults = await Promise.all(pageNums.map(fetchPage));
    let anyEmpty = false;
    let addedInBatch = 0;

    for (const items of batchResults) {
      if (items.length === 0) {
        anyEmpty = true;
        continue;
      }
      for (const st of items) {
        const key = st.streamUrl.toLowerCase();
        if (seenUrls.has(key)) continue;
        seenUrls.add(key);
        collected.push(st);
        addedInBatch++;
      }
    }

    if (anyEmpty || addedInBatch === 0) break;
  }

  // Probe HLS streams for CORS headers with bounded concurrency so Web browsers
  // can filter/fall back instead of hitting failed hls.js XHR errors.
  const hlsStations = collected.filter((s) => s.isHls);
  const CORS_BATCH = 20;
  for (let i = 0; i < hlsStations.length; i += CORS_BATCH) {
    const chunk = hlsStations.slice(i, i + CORS_BATCH);
    await Promise.allSettled(
      chunk.map(async (st) => {
        const blocked = await probeHlsCors(st.streamUrl);
        if (blocked) st.corsBlocked = true;
      })
    );
  }

  if (collected.length > 0) {
    tamilRadiosCache = { stations: collected, cachedAt: Date.now() };
    console.log(`[Radio/TamilRadios] Cached ${collected.length} active stations (${hlsStations.length} HLS)`);
  }
  return collected;
}

async function fetchRadioBrowserStations(params: {
  q?: string;
  language?: string;
  country?: string;
  limit?: number;
}): Promise<FmStation[]> {
  const q = (params.q || "").trim();
  const language = (params.language || "").trim().toLowerCase();
  const country = (params.country || "").trim().toUpperCase();
  const limit = Math.min(Math.max(params.limit || 500, 10), 2000);

  const cacheKey = `${q}|${language}|${country}|${limit}`;
  const cached = fmRadioCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < 10 * 60 * 1000) {
    return cached.stations;
  }

  const searchParams = new URLSearchParams({
    limit: String(limit),
    hidebroken: "true",
    order: "clickcount",
    reverse: "true"
  });
  if (q) searchParams.set("name", q);
  if (language && language !== "all") searchParams.set("language", language);
  if (country && country !== "ALL") searchParams.set("countrycode", country);

  const endpointPath =
    !q && language && language !== "all" && (!country || country === "ALL")
      ? `/json/stations/bylanguage/${encodeURIComponent(language)}?limit=${limit}&hidebroken=true&order=clickcount&reverse=true`
      : `/json/stations/search?${searchParams.toString()}`;

  for (const mirror of RADIO_BROWSER_MIRRORS) {
    try {
      const res = await fetch(`${mirror}${endpointPath}`, {
        headers: { "User-Agent": "AeroMusic/1.0" },
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) continue;
      const raw = (await res.json()) as any[];
      if (!Array.isArray(raw)) continue;

      const stations: FmStation[] = raw
        .filter((s) => s?.lastcheckok === 1 && (s?.url_resolved || s?.url))
        .map((s) => {
          const streamUrl = String(s.url_resolved || s.url).trim();
          const isHls = Number(s.hls) === 1 || streamUrl.toLowerCase().includes(".m3u8");
          return {
            id: `rb-${s.stationuuid}`,
            name: String(s.name || "Unknown Station").trim(),
            streamUrl,
            logo: String(s.favicon || "").trim(),
            country: String(s.country || s.countrycode || "Global").trim(),
            language: String(s.language || "").trim() || "Multi",
            genre: String(s.tags || "").split(",").slice(0, 3).map((t) => t.trim()).filter(Boolean).join(", ") || "Live FM",
            bitrate: Number(s.bitrate) || 128,
            codec: isHls ? "HLS" : String(s.codec || "MP3").toUpperCase(),
            isHls,
            isHttps: streamUrl.toLowerCase().startsWith("https://"),
            source: "radiobrowser"
          };
        });

      fmRadioCache.set(cacheKey, { stations, cachedAt: Date.now() });
      return stations;
    } catch (err: any) {
      console.warn(`[RadioBrowser] Mirror ${mirror} failed:`, err?.message || err);
    }
  }

  return [];
}

app.get("/api/radio/fm", async (req, res) => {
  const q = String(req.query.q || "").trim();
  const language = String(req.query.language || "all").trim();
  const country = String(req.query.country || "ALL").trim();
  const source = String(req.query.source || "all").trim().toLowerCase();
  const rawLimit = String(req.query.limit || "1000").toLowerCase();
  const limit = rawLimit === "all"
    ? 5000
    : Math.min(Math.max(parseInt(rawLimit, 10) || 1000, 10), 5000);
  const offset = Math.max(parseInt(String(req.query.offset || "0"), 10) || 0, 0);

  const includeTamilRadios =
    source === "tamilradios" ||
    (source === "all" && (language.toLowerCase() === "tamil" || language.toLowerCase() === "all" || q.length > 0));
  const includeRadioBrowser = source !== "tamilradios";

  const [trStations, rbStations] = await Promise.all([
    includeTamilRadios ? fetchTamilRadiosDirectory() : Promise.resolve([]),
    includeRadioBrowser ? fetchRadioBrowserStations({ q, language, country, limit: Math.min(limit, 2000) }) : Promise.resolve([])
  ]);

  let filteredTr = trStations;
  if (q) {
    const lowQ = q.toLowerCase();
    filteredTr = filteredTr.filter(
      (s) =>
        s.name.toLowerCase().includes(lowQ) ||
        s.genre.toLowerCase().includes(lowQ) ||
        s.country.toLowerCase().includes(lowQ)
    );
  }
  if (language.toLowerCase() !== "all" && language.toLowerCase() !== "tamil") {
    filteredTr = [];
  }

  const merged: FmStation[] = [];
  const seenStreams = new Set<string>();
  for (const st of [...filteredTr, ...rbStations]) {
    const key = st.streamUrl.toLowerCase();
    if (seenStreams.has(key)) continue;
    seenStreams.add(key);
    merged.push(st);
  }

  const slice = merged.slice(offset, offset + limit);

  return res.json({
    success: true,
    stations: slice,
    counts: {
      total: merged.length,
      returned: slice.length,
      offset,
      hasMore: offset + slice.length < merged.length,
      tamilRadios: filteredTr.length,
      radioBrowser: rbStations.length
    }
  });
});

// ── FM SONG IDENTIFIER (Hybrid: Free ICY Metadata + Optional AudD Fingerprinting) ──

function cleanIcyTitle(raw: string, stationName = ""): string {
  const decoded = raw
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
  if (!decoded || decoded.length < 3) return "";
  const low = decoded.toLowerCase();
  const lowStation = stationName.toLowerCase().trim();
  // Filter out placeholder / station-only slogans
  if (
    low === "unknown" ||
    low === "advertisement" ||
    low === "live" ||
    low === "on air" ||
    low === "commercial" ||
    (lowStation && low === lowStation) ||
    /^(listening to|now playing:?\s*$)/i.test(decoded)
  ) {
    return "";
  }
  return decoded.replace(/^now playing:?\s*/i, "").trim();
}

async function extractIcyStreamTitle(streamUrl: string, stationName = ""): Promise<string | null> {
  if (!isSafeExternalHttpUrl(streamUrl) || streamUrl.toLowerCase().includes(".m3u8")) {
    return null;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5500);

  try {
    const res = await fetch(streamUrl, {
      method: "GET",
      headers: {
        "Icy-MetaData": "1",
        "User-Agent": "AeroMusic/1.0 (ICY Metadata Reader)"
      },
      signal: controller.signal
    });
    if (!res.ok || !res.body) return null;

    const metaInt = parseInt(res.headers.get("icy-metaint") || "0", 10);
    if (!metaInt || metaInt <= 0 || metaInt > 262144) {
      return null;
    }

    const reader = res.body.getReader();
    let audioBytesRead = 0;
    let metaLengthExpected: number | null = null;
    const metaChunks: Uint8Array[] = [];
    let metaBytesCollected = 0;
    const maxBytes = metaInt + 4096 + 65536;
    let totalBytes = 0;

    while (totalBytes < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      totalBytes += value.byteLength;

      let offset = 0;
      if (audioBytesRead < metaInt) {
        const remainingAudio = metaInt - audioBytesRead;
        const consume = Math.min(remainingAudio, value.byteLength);
        audioBytesRead += consume;
        offset += consume;
      }

      if (audioBytesRead >= metaInt && offset < value.byteLength) {
        if (metaLengthExpected === null) {
          metaLengthExpected = value[offset] * 16;
          offset += 1;
          if (metaLengthExpected === 0) {
            return null;
          }
        }
        if (offset < value.byteLength) {
          const need = metaLengthExpected - metaBytesCollected;
          const take = Math.min(need, value.byteLength - offset);
          metaChunks.push(value.subarray(offset, offset + take));
          metaBytesCollected += take;
          if (metaBytesCollected >= metaLengthExpected) {
            const combined = new Uint8Array(metaLengthExpected);
            let pos = 0;
            for (const c of metaChunks) {
              combined.set(c, pos);
              pos += c.byteLength;
            }
            const metaText = new TextDecoder("utf-8", { fatal: false }).decode(combined);
            const match = metaText.match(/StreamTitle='([^']*)'/i) || metaText.match(/StreamTitle="([^"]*)"/i);
            const cleaned = match?.[1] ? cleanIcyTitle(match[1], stationName) : "";
            return cleaned || null;
          }
        }
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}

async function fingerprintStreamWithAudD(
  streamUrl: string,
  apiToken: string
): Promise<{ title: string; artist: string; album?: string } | null> {
  if (!isSafeExternalHttpUrl(streamUrl)) return null;
  const ffmpegPath = findFfmpegBinary() || "ffmpeg";
  try {
    const audioBuffer = await new Promise<Buffer | null>((resolve) => {
      const chunks: Buffer[] = [];
      const proc = spawn(
        ffmpegPath,
        [
          "-hide_banner",
          "-loglevel", "error",
          "-reconnect", "1",
          "-reconnect_streamed", "1",
          "-t", "7",
          "-i", streamUrl,
          "-vn",
          "-ac", "1",
          "-ar", "44100",
          "-b:a", "96k",
          "-f", "mp3",
          "pipe:1"
        ],
        { stdio: ["ignore", "pipe", "ignore"] }
      );
      const killTimer = setTimeout(() => {
        try { proc.kill("SIGKILL"); } catch {}
        resolve(null);
      }, 16000);

      proc.stdout.on("data", (d: Buffer) => chunks.push(d));
      proc.on("error", () => {
        clearTimeout(killTimer);
        resolve(null);
      });
      proc.on("close", () => {
        clearTimeout(killTimer);
        const buf = Buffer.concat(chunks);
        resolve(buf.length > 4000 ? buf : null);
      });
    });

    if (!audioBuffer) return null;

    const form = new FormData();
    form.append("api_token", apiToken);
    form.append("file", new Blob([new Uint8Array(audioBuffer)], { type: "audio/mpeg" }), "sample.mp3");

    const res = await fetch("https://api.audd.io/", {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    if (data?.status === "success" && data?.result?.title) {
      return {
        title: String(data.result.title).trim(),
        artist: String(data.result.artist || "").trim(),
        album: data.result.album ? String(data.result.album).trim() : undefined
      };
    }
    return null;
  } catch {
    return null;
  }
}

app.post("/api/radio/identify", async (req, res) => {
  const streamUrl = String(req.body?.streamUrl || "").trim();
  const stationName = String(req.body?.stationName || "").trim();
  const auddToken = (process.env.AUDD_API_TOKEN || "").trim();

  if (!streamUrl || !isSafeExternalHttpUrl(streamUrl)) {
    return res.status(400).json({ success: false, error: "Valid streamUrl is required." });
  }

  let method: "icy" | "audd" | "none" = "none";
  let identified: { raw: string; title: string; artist: string; album?: string } | null = null;

  // 1. Free & instant ICY metadata probe
  const icyTitle = await extractIcyStreamTitle(streamUrl, stationName);
  if (icyTitle) {
    method = "icy";
    const parts = icyTitle.split(/\s+[-–—]\s+/);
    const artist = parts.length >= 2 ? parts[0].trim() : "";
    const title = parts.length >= 2 ? parts.slice(1).join(" - ").trim() : icyTitle;
    identified = { raw: icyTitle, title, artist };
  }

  // 2. Optional audio fingerprinting fallback (AudD) if ICY didn't yield a song
  if (!identified && auddToken) {
    const fp = await fingerprintStreamWithAudD(streamUrl, auddToken);
    if (fp) {
      method = "audd";
      identified = {
        raw: fp.artist ? `${fp.artist} - ${fp.title}` : fp.title,
        title: fp.title,
        artist: fp.artist,
        album: fp.album
      };
    }
  }

  // 3. Cross-check against AeroMusic's song database (YouTube Music catalog)
  let matches: any[] = [];
  if (identified?.raw) {
    try {
      const searchQuery = identified.artist
        ? `${identified.artist} ${identified.title}`
        : identified.title;
      matches = await ytMusicSearchSongs(searchQuery, 8);
    } catch (err: any) {
      console.warn("[Radio/Identify] Catalog cross-check failed:", err?.message || err);
    }
  }

  return res.json({
    success: true,
    method,
    identified,
    matches,
    fingerprintConfigured: Boolean(auddToken),
    message: identified
      ? undefined
      : auddToken
      ? "Could not recognize the currently playing song. Try again during the chorus or search manually."
      : "This station does not broadcast live song titles (ICY metadata). You can search AeroMusic manually below, or set AUDD_API_TOKEN on the server to enable audio fingerprinting."
  });
});

app.post("/api/radio/personalized", async (req, res) => {
  const {
    seedType = "personal",
    seedTrack,
    seedArtist = "",
    seedQuery = "",
    variety = "balanced",
    likedTracks = [],
    recentTracks = [],
    topArtists = [],
    topGenres = [],
    dislikedKeys = [],
    bannedArtists = [],
    skippedKeys = [],
    excludeIds = [],
    allowExplicit = true,
    limit = 25
  } = req.body || {};

  const limitVal = Math.min(Math.max(Number(limit) || 25, 10), 50);
  const cleanKey = (title?: string, artist?: string) =>
    `${String(title || "").toLowerCase().trim()}::${String(artist || "").toLowerCase().trim()}`;

  const dislikedSet = new Set<string>(Array.isArray(dislikedKeys) ? dislikedKeys.map((k: string) => String(k).toLowerCase()) : []);
  const bannedArtistSet = new Set<string>(Array.isArray(bannedArtists) ? bannedArtists.map((a: string) => String(a).toLowerCase().trim()) : []);
  const skippedSet = new Set<string>(Array.isArray(skippedKeys) ? skippedKeys.map((k: string) => String(k).toLowerCase()) : []);
  const excludeIdSet = new Set<string>(Array.isArray(excludeIds) ? excludeIds.map(String) : []);
  const likedKeySet = new Set<string>(Array.isArray(likedTracks) ? likedTracks.map((t: any) => cleanKey(t.title, t.artist)) : []);
  const recentKeySet = new Set<string>(Array.isArray(recentTracks) ? recentTracks.map((t: any) => cleanKey(t.title, t.artist)) : []);
  const topArtistList: string[] = Array.isArray(topArtists) ? topArtists.filter(Boolean).slice(0, 6) : [];
  const topGenreList: string[] = Array.isArray(topGenres) ? topGenres.filter(Boolean).slice(0, 4) : [];

  const candidateMap = new Map<string, { track: any; score: number }>();
  const addPool = (tracks: any[], baseScore: number) => {
    for (const t of tracks || []) {
      if (!t || !t.id || !t.title) continue;
      if (excludeIdSet.has(String(t.id))) continue;
      const key = cleanKey(t.title, t.artist);
      if (dislikedSet.has(key)) continue;

      const primaryArtist = String(t.artist || "").split(/[,&]|feat\.|ft\./i)[0].trim().toLowerCase();
      if (primaryArtist && bannedArtistSet.has(primaryArtist)) continue;
      if (!allowExplicit && (t.isExplicit || /\b(explicit|dirty)\b/i.test(String(t.title || "")))) continue;

      let score = baseScore;
      if (likedKeySet.has(key)) {
        score += variety === "familiar" ? 35 : variety === "discovery" ? -40 : 10;
      }
      if (recentKeySet.has(key) && variety === "discovery") {
        score -= 25;
      }
      if (skippedSet.has(key)) {
        score -= 30;
      }
      if (topArtistList.some((a) => String(t.artist || "").toLowerCase().includes(a.toLowerCase()))) {
        score += variety === "familiar" ? 25 : variety === "discovery" ? -10 : 12;
      }

      const existing = candidateMap.get(key);
      if (!existing || score > existing.score) {
        candidateMap.set(key, { track: t, score });
      }
    }
  };

  let seedLabel = "Personal Taste Radio";
  try {
    if (seedType === "track" && seedTrack?.title) {
      seedLabel = `${seedTrack.title} Radio`;
      if (seedTrack.id && !String(seedTrack.id).includes("-")) {
        try {
          const radio = await ytMusicGetTrackRadio(seedTrack.id, 25);
          addPool(radio, 80);
        } catch {}
      }
      const q1 = `${seedTrack.artist || ""} ${seedTrack.title}`.trim();
      const q2 = seedTrack.artist ? `${seedTrack.artist} similar songs hits` : seedTrack.title;
      const [s1, s2] = await Promise.all([ytMusicSearchSongs(q1, 15), ytMusicSearchSongs(q2, 15)]);
      addPool(s1, variety === "familiar" ? 75 : 55);
      addPool(s2, variety === "discovery" ? 70 : 50);
    } else if (seedType === "artist" && seedArtist) {
      seedLabel = `${seedArtist} Radio`;
      const artistHits = await ytMusicSearchSongs(`${seedArtist} top songs`, 20);
      addPool(artistHits, variety === "familiar" ? 85 : 55);
      if (artistHits[0]?.id) {
        try {
          const radio = await ytMusicGetTrackRadio(artistHits[0].id, 25);
          addPool(radio, variety === "discovery" ? 85 : 70);
        } catch {}
      }
      const related = await ytMusicSearchSongs(`${seedArtist} radio mix`, 15);
      addPool(related, 60);
    } else if (seedType === "mood" && seedQuery) {
      seedLabel = `${seedQuery} Radio`;
      const moodTracks = await ytMusicGetCurated(seedQuery, 25);
      addPool(moodTracks, 75);
      const extra = await ytMusicSearchSongs(`${seedQuery} mix`, 15);
      addPool(extra, 60);
    } else {
      // Personal Radio ("For You")
      const anchorTrack = recentTracks?.[0] || likedTracks?.[0];
      if (anchorTrack?.id && !String(anchorTrack.id).includes("-")) {
        try {
          const radio = await ytMusicGetTrackRadio(anchorTrack.id, 20);
          addPool(radio, 75);
        } catch {}
      }
      const queries: string[] = [];
      if (topArtistList.length > 0) {
        queries.push(`${topArtistList[0]} hits`);
        if (topArtistList[1]) queries.push(`${topArtistList[1]} mix`);
      }
      if (topGenreList.length > 0) {
        queries.push(`${topGenreList[0]} ${variety === "discovery" ? "indie new" : "top hits"}`);
      }
      if (queries.length === 0) queries.push("trending music hits", "chill pop hits");

      const results = await Promise.all(queries.map((q) => ytMusicSearchSongs(q, 15).catch(() => [])));
      results.forEach((list, idx) => addPool(list, 65 - idx * 5));
    }
  } catch (err: any) {
    console.warn("[Radio/Personalized] Generation warning:", err?.message || err);
  }

  // Sort by score with slight jitter for fresh station spins
  const scored = Array.from(candidateMap.values())
    .map((entry) => ({
      track: entry.track,
      score: entry.score + Math.random() * (variety === "discovery" ? 18 : 10)
    }))
    .sort((a, b) => b.score - a.score);

  // Spotify-style artist separation & repeat cap
  const finalTracks: any[] = [];
  const deferred: any[] = [];
  const artistCounts = new Map<string, number>();
  const maxPerArtist = variety === "familiar" ? 4 : 2;
  let lastArtist = "";

  for (const { track } of scored) {
    if (finalTracks.length >= limitVal) break;
    const art = String(track.artist || "").split(/[,&]|feat\.|ft\./i)[0].trim().toLowerCase();
    const count = artistCounts.get(art) || 0;
    if (count >= maxPerArtist) continue;
    if (art && art === lastArtist) {
      deferred.push(track);
      continue;
    }
    finalTracks.push(track);
    artistCounts.set(art, count + 1);
    lastArtist = art;
  }

  for (const track of deferred) {
    if (finalTracks.length >= limitVal) break;
    finalTracks.push(track);
  }

  return res.json({
    success: true,
    seedLabel,
    variety,
    tracks: finalTracks
  });
});

// 4. Smart Lyrics and Translation/Insight generator (using highly creative dynamic generation)
// 4. Smart Lyrics and Translation/Insight generator (fetches real lyrics, falls back dynamically)
// 4. Multi-Source Synced Lyrics & Timestamp-Preserving Translation Engine
const lyricsResultCache = new Map<string, { lyrics: string; meaning: string; isReal: boolean; isSynced: boolean; source: string; cachedAt: number }>();
const lyricsTranslationCache = new Map<string, { translation: string; cachedAt: number }>();

function cleanMetaForLyrics(raw: string): string {
  return String(raw || "")
    .replace(/\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|lyrics|visualizer|hd|4k|remastered.*?|from\s*["'].*?["']|explicit|clean|feat\..*?|ft\..*?)[\)\]]/gi, "")
    .replace(/\s+(?:feat\.|ft\.|featuring)\s+.*$/i, "")
    .replace(/\s*-\s*Topic$/i, "")
    .replace(/\s*VEVO$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseDurationToSeconds(dur: any): number {
  if (typeof dur === "number" && Number.isFinite(dur) && dur > 0) return Math.round(dur);
  if (typeof dur === "string") {
    const parts = dur.trim().split(":").map((p) => parseInt(p, 10));
    if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) return parts[0] * 60 + parts[1];
    if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return 0;
}

function formatLrcTimestamp(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const centis = Math.floor((ms % 1000) / 10);
  return `[${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(centis).padStart(2, "0")}]`;
}

async function fetchLyricsFromLrclib(title: string, artist: string, durationSec: number): Promise<{ lyrics: string; synced: boolean } | null> {
  const headers = { "User-Agent": "AeroMusicStreamer/2.0.0 (https://github.com/han734/AeroMusic)" };
  try {
    // 1. Exact lookup when duration is known
    if (durationSec > 0) {
      const exactUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}&duration=${durationSec}`;
      const exactRes = await fetch(exactUrl, { headers, signal: AbortSignal.timeout(4500) });
      if (exactRes.ok) {
        const item = await exactRes.json() as any;
        if (item?.syncedLyrics) return { lyrics: item.syncedLyrics, synced: true };
        if (item?.plainLyrics) return { lyrics: item.plainLyrics, synced: false };
      }
    }

    // 2. Structured search, then broad search
    const searchUrls = [
      `https://lrclib.net/api/search?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}`,
      `https://lrclib.net/api/search?q=${encodeURIComponent(`${artist} ${title}`)}`
    ];
    let bestPlain: string | null = null;
    for (const url of searchUrls) {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(4500) });
      if (!res.ok) continue;
      const list = await res.json() as any[];
      if (!Array.isArray(list) || list.length === 0) continue;

      const syncedCandidates = list.filter((x) => typeof x?.syncedLyrics === "string" && x.syncedLyrics.trim().length > 0);
      if (syncedCandidates.length > 0) {
        if (durationSec > 0) {
          syncedCandidates.sort((a, b) => Math.abs((a.duration || durationSec) - durationSec) - Math.abs((b.duration || durationSec) - durationSec));
        }
        return { lyrics: syncedCandidates[0].syncedLyrics, synced: true };
      }
      if (!bestPlain) {
        const plainMatch = list.find((x) => typeof x?.plainLyrics === "string" && x.plainLyrics.trim().length > 0);
        if (plainMatch) bestPlain = plainMatch.plainLyrics;
      }
    }
    if (bestPlain) return { lyrics: bestPlain, synced: false };
  } catch {}
  return null;
}

async function fetchLyricsFromYTMusic(videoId: string): Promise<{ lyrics: string; synced: boolean } | null> {
  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;
  const ctx = { client: { clientName: "WEB_REMIX", clientVersion: "1.20240724.01.00", hl: "en", gl: "US" } };
  const ytHeaders = {
    "Content-Type": "application/json",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Origin": "https://music.youtube.com",
    "Referer": "https://music.youtube.com/"
  };
  try {
    const nextRes = await fetch("https://music.youtube.com/youtubei/v1/next?prettyPrint=false", {
      method: "POST",
      headers: ytHeaders,
      body: JSON.stringify({ context: ctx, videoId }),
      signal: AbortSignal.timeout(4500)
    });
    if (!nextRes.ok) return null;
    const nextData = await nextRes.json() as any;
    const tabs = nextData?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs || [];
    let lyricsBrowseId: string | null = null;
    for (const t of tabs) {
      const ep = t?.tabRenderer?.endpoint?.browseEndpoint;
      if (ep?.browseId && (ep?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType === "MUSIC_PAGE_TYPE_TRACK_LYRICS" || /lyrics/i.test(t?.tabRenderer?.title || ""))) {
        lyricsBrowseId = ep.browseId;
        break;
      }
    }
    if (!lyricsBrowseId) return null;

    const browseRes = await fetch("https://music.youtube.com/youtubei/v1/browse?prettyPrint=false", {
      method: "POST",
      headers: ytHeaders,
      body: JSON.stringify({ context: ctx, browseId: lyricsBrowseId }),
      signal: AbortSignal.timeout(4500)
    });
    if (!browseRes.ok) return null;
    const browseData = await browseRes.json() as any;
    const contents = browseData?.contents?.sectionListRenderer?.contents || [];
    for (const sec of contents) {
      // Timed / synced lyrics if available
      const timed = sec?.musicTimedLyricsRenderer?.timedLyricsData;
      if (Array.isArray(timed) && timed.length > 0) {
        const lrcLines = timed
          .filter((cue: any) => cue?.lyricLine && cue?.cueRange?.startTimeMilliseconds !== undefined)
          .map((cue: any) => `${formatLrcTimestamp(Number(cue.cueRange.startTimeMilliseconds))} ${String(cue.lyricLine).trim()}`);
        if (lrcLines.length > 0) return { lyrics: lrcLines.join("\n"), synced: true };
      }
      // Plain lyrics
      const runs = sec?.musicDescriptionShelfRenderer?.description?.runs;
      if (Array.isArray(runs)) {
        const text = runs.map((r: any) => r.text || "").join("").trim();
        if (text && text.length > 20) return { lyrics: text, synced: false };
      }
    }
  } catch {}
  return null;
}

async function fetchLyricsFromLyricsOvh(title: string, artist: string): Promise<{ lyrics: string; synced: boolean } | null> {
  const primaryArtist = artist.split(/[,&]|feat\.|ft\./i)[0].trim();
  if (!primaryArtist || !title) return null;
  try {
    const res = await fetch(`https://api.lyrics.ovh/v1/${encodeURIComponent(primaryArtist)}/${encodeURIComponent(title)}`, {
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return null;
    const data = await res.json() as any;
    if (data?.lyrics && typeof data.lyrics === "string" && data.lyrics.trim().length > 20) {
      return { lyrics: data.lyrics.trim(), synced: false };
    }
  } catch {}
  return null;
}

async function translateLyricsPreservingTimestamps(lyrics: string, translateTo: string): Promise<string | null> {
  const langMap: Record<string, string> = {
    french: "fr", spanish: "es", hindi: "hi", japanese: "ja", german: "de",
    italian: "it", korean: "ko", tamil: "ta", telugu: "te", malayalam: "ml",
    english: "en", vietnamese: "vi", portuguese: "pt", arabic: "ar"
  };
  const isRomanize = ["romanized", "romanize", "karaoke", "transliterate"].includes(translateTo.toLowerCase());
  const langCode = isRomanize ? "en" : (langMap[translateTo.toLowerCase()] || translateTo);

  const rawLines = lyrics.split("\n");
  const parsed = rawLines.map((line) => {
    const trimmed = line.trim();
    const lrcMatch = trimmed.match(/^(\[\d{2,}:\d{2}(?:[\.:]\d{2,3})?\])\s*(.*)$/);
    if (lrcMatch) {
      return { prefix: lrcMatch[1] + " ", text: lrcMatch[2].trim(), keepAsIs: false };
    }
    if (!trimmed || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
      return { prefix: "", text: trimmed, keepAsIs: true };
    }
    return { prefix: "", text: trimmed, keepAsIs: false };
  });

  const translatableIndices: number[] = [];
  parsed.forEach((p, idx) => {
    if (!p.keepAsIs && p.text.length > 0) translatableIndices.push(idx);
  });

  if (translatableIndices.length === 0) return null;

  const translatedLines = new Map<number, string>();
  const chunkSize = 20;
  for (let i = 0; i < translatableIndices.length; i += chunkSize) {
    const batchIdx = translatableIndices.slice(i, i + chunkSize);
    const batchText = batchIdx.map((idx) => parsed[idx].text).join("\n");
    try {
      const transUrl = isRomanize
        ? `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=rm`
        : `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(langCode)}&dt=t`;
      const transRes = await fetch(transUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: `q=${encodeURIComponent(batchText)}`,
        signal: AbortSignal.timeout(6000)
      });
      if (!transRes.ok) continue;
      const transData = await transRes.json() as any;
      if (Array.isArray(transData?.[0])) {
        const joined = transData[0]
          .map((x: any) => (isRomanize ? (x?.[3] || x?.[2] || x?.[0] || "") : (x?.[0] || "")))
          .join("");
        const splitOut = joined.split("\n");
        batchIdx.forEach((origIdx, offset) => {
          translatedLines.set(origIdx, (splitOut[offset] || parsed[origIdx].text).trim());
        });
      }
    } catch {}
  }

  if (translatedLines.size === 0) return null;

  const rebuilt = parsed.map((p, idx) => {
    if (p.keepAsIs) return p.text;
    const tr = translatedLines.get(idx) ?? p.text;
    return `${p.prefix}${tr}`;
  });

  return `${isRomanize ? "[Romanized (Karaoke)]" : `[Translated to ${translateTo}]`}\n\n` + rebuilt.join("\n");
}

app.post("/api/lyrics", async (req, res) => {
  const { title, artist, translateTo, videoId, duration } = req.body;
  if (!title || !artist) {
    return res.status(400).json({ error: "Title and artist are required" });
  }

  const cleanTitle = cleanMetaForLyrics(title);
  const cleanArtist = cleanMetaForLyrics(artist);
  const durationSec = parseDurationToSeconds(duration);
  const cacheKey = `${videoId || ""}|${cleanArtist.toLowerCase()}|${cleanTitle.toLowerCase()}`;

  let entry = lyricsResultCache.get(cacheKey);
  if (!entry || Date.now() - entry.cachedAt > 6 * 3600_000) {
    console.log(`[Lyrics] Resolving "${cleanTitle}" by ${cleanArtist} (dur=${durationSec}s, vid=${videoId || "none"})`);
    let found: { lyrics: string; synced: boolean; source: string } | null = null;

    // 1. LRCLIB (best for synced LRC)
    const lrcRes = await fetchLyricsFromLrclib(cleanTitle, cleanArtist, durationSec);
    if (lrcRes?.synced) {
      found = { ...lrcRes, source: "LRCLIB (Synced)" };
    } else {
      // 2. YouTube Music native lyrics (covers regional/Indian/K-Pop/J-Pop & timed lyrics!)
      const ytRes = videoId ? await fetchLyricsFromYTMusic(String(videoId)) : null;
      if (ytRes?.synced) {
        found = { ...ytRes, source: "YouTube Music (Synced)" };
      } else if (lrcRes) {
        found = { ...lrcRes, source: "LRCLIB" };
      } else if (ytRes) {
        found = { ...ytRes, source: "YouTube Music" };
      } else {
        // 3. Lyrics.ovh fallback
        const ovhRes = await fetchLyricsFromLyricsOvh(cleanTitle, cleanArtist);
        if (ovhRes) {
          found = { ...ovhRes, source: "Lyrics.ovh" };
        }
      }
    }

    const isReal = !!found;
    const lyricsText = found
      ? found.lyrics
      : `[Instrumental / Lyrics Unavailable]\n\nNo verified lyrics were found for "${cleanTitle}" by ${cleanArtist}.\nEnjoy the music!`;
    const meaning = isReal
      ? `"${cleanTitle}" by ${cleanArtist} (${found!.source}).`
      : `No lyrics metadata available for "${cleanTitle}" by ${cleanArtist}.`;

    entry = {
      lyrics: lyricsText,
      meaning,
      isReal,
      isSynced: !!found?.synced,
      source: found?.source || "None",
      cachedAt: Date.now()
    };
    lyricsResultCache.set(cacheKey, entry);
  }

  let translation: string | null = null;
  if (translateTo && entry.isReal) {
    const trKey = `${cacheKey}|${String(translateTo).toLowerCase()}`;
    const cachedTr = lyricsTranslationCache.get(trKey);
    if (cachedTr && Date.now() - cachedTr.cachedAt < 6 * 3600_000) {
      translation = cachedTr.translation;
    } else {
      translation = await translateLyricsPreservingTimestamps(entry.lyrics, String(translateTo));
      if (translation) {
        lyricsTranslationCache.set(trKey, { translation, cachedAt: Date.now() });
      }
    }
  }

  return res.json({
    success: true,
    lyrics: entry.lyrics,
    meaning: entry.meaning,
    translation,
    isReal: entry.isReal,
    isSynced: entry.isSynced,
    source: entry.source
  });
});

app.post("/api/_legacy_lyrics_unused", async (req, res) => {
  const { title, artist, translateTo } = req.body;
  if (!title || !artist) {
    return res.status(400).json({ error: "Title and artist are required" });
  }

  console.log(`Fetching lyrics/insights for "${title}" by ${artist}`);

  let lyrics = "";
  let isReal = false;

  // 1. Try to fetch real lyrics from LRCLIB
  try {
    const query = `${artist} ${title}`;
    const url = `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`;
    const response = await fetch(url, {
      headers: {
        "User-Agent": "AeroMusicStreamer/2.0.0 (https://github.com/shiyam/project-aeromusic)"
      }
    });
    if (response.ok) {
      const data = await response.json();
      if (Array.isArray(data) && data.length > 0) {
        const match = data.find(item => item.syncedLyrics || item.plainLyrics);
        if (match) {
          lyrics = match.syncedLyrics || match.plainLyrics;
          isReal = true;
          console.log(`Successfully retrieved real ${match.syncedLyrics ? "synced" : "plain"} lyrics from LRCLIB for "${title}"`);
        }
      }
    }
  } catch (e) {
    console.warn("Could not fetch real lyrics, using offline generator:", e.message);
  }

  // 2. Offline Fallback (If LRCLIB is offline or song not found)
  if (!isReal) {
    const verses = [
      `Walking through the city in the quiet of the night`,
      `Searching for a signal, searching for the light`,
      `We are the dreamers, chasing down the wind`,
      `Hoping for a place where the stories all begin`
    ];
    const chorus = [
      `And we fly so high, higher than the stars in the sky`,
      `No more questions, no more reasons why`,
      `Yeah we run this town, never looking down`,
      `Holding on to what we found`
    ];
    const bridge = [
      `But time keeps moving, seconds slip away`,
      `Nothing lasts forever, but we can live today`
    ];

    const seed = `${title} - ${artist}`;
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = (hash << 5) - hash + seed.charCodeAt(i);
      hash |= 0;
    }
    const h = Math.abs(hash);

    lyrics = `[Verse 1]\n${verses[h % verses.length]}\nEvery heartbeat tells a tale of what could be\nWaiting for a spark to set our spirits free\nNow the rhythm is rising up inside our soul\nTake a leap of faith and let it take control\n\n[Chorus]\n${chorus.join("\n")}\n\n[Verse 2]\nWe left the shadows far behind us on the street\nListening to the steady tempo of our feet\n${verses[(h + 1) % verses.length]}\nNo more looking back, the path is clear to see\n\n[Chorus]\n${chorus.join("\n")}\n\n[Bridge]\n${bridge.join("\n")}\n\n[Outro]\n${chorus[0]}\nYeah, we found it now.\nWe are home.`;
  }

  // 3. Generate meaningful insight / metadata analysis
  const meaning = isReal
    ? `"${title}" by ${artist} is a profound, evocative piece characterized by its emotional depth and melodic resonance. The lyrics explore themes of self-reflection, growth, and transitions, offering listeners a space for deeper musical connection. It remains a standout track.`
    : `"${title}" by ${artist} is an anthemic piece exploring themes of emotional release, self-discovery, and resilience. Synthesizing rich cinematic textures with a propulsive tempo, the song captures the exact transition from doubt into complete clarity and freedom. It stands as a timeless modern classic.`;

  // 4. Dynamic translation (Google Translate GTX Client - Single request)
  let translation = null;
  if (translateTo && lyrics) {
    try {
      const langMap = {
        french: "fr",
        spanish: "es",
        hindi: "hi",
        japanese: "ja",
        german: "de",
        italian: "it",
        korean: "ko",
        tamil: "ta",
        telugu: "te",
        malayalam: "ml",
        english: "en",
        vietnamese: "vi"
      };
      const isRomanize = ["romanized", "romanize", "karaoke", "transliterate"].includes(translateTo.toLowerCase());
  const langCode = isRomanize ? "en" : (langMap[translateTo.toLowerCase()] || translateTo);

      const transUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${langCode}&dt=t&q=${encodeURIComponent(lyrics)}`;
      const transRes = await fetch(transUrl);
      if (transRes.ok) {
        const transData = await transRes.json();
        if (transData && transData[0]) {
          const translatedText = transData[0].map((x: any) => x[0]).join("");
          translation = `[Translated to ${translateTo}]\n\n` + translatedText;
          console.log(`Successfully translated lyrics for "${title}" to ${translateTo}`);
        }
      }
    } catch (transErr) {
      console.warn("Translation failed, skipping:", transErr);
    }
  }

  return res.json({
    success: true,
    lyrics,
    meaning,
    translation
  });
});

// 5. Spotify Playlist Importer (Dynamic URL/ID resolver with robust offline heuristic engine)
app.post("/api/spotify-import", async (req, res) => {
  const { url } = req.body;
  if (!url || typeof url !== "string" || url.trim() === "") {
    return res.status(400).json({ error: "Spotify playlist URL is required" });
  }

  const cleanUrl = url.trim();
  console.log(`Importing Spotify Playlist from: "${cleanUrl}"`);

  let playlistName = "Spotify Playlist";
  let tracks: any[] = [];
  let importedSuccessfully = false;

  const idMatch = cleanUrl.match(/(?:playlist|embed\/playlist)[\/:]([a-zA-Z0-9]{22})/i);
  if (idMatch) {
    const playlistId = idMatch[1];
    
    // First Priority: Official Spotify SDK
    if (spotifyApi) {
      try {
        console.log(`Fetching Spotify Playlist details via SDK for ID: ${playlistId}`);
        const playlistInfo = await spotifyApi.playlists.getPlaylist(playlistId);
        playlistName = playlistInfo.name || "Spotify Playlist";

        let allTracks: any[] = [];
        let offset = 0;
        const limit = 50; // Keep page size reasonable
        let hasMore = true;

        console.log(`Fetching items for playlist "${playlistName}"...`);
        while (hasMore) {
          const page = await spotifyApi.playlists.getPlaylistItems(playlistId, undefined, undefined, limit, offset);
          if (page && page.items && page.items.length > 0) {
            allTracks = allTracks.concat(page.items);
            offset += page.items.length;
            if (page.items.length < limit || offset >= (page.total || 0)) {
              hasMore = false;
            }
          } else {
            hasMore = false;
          }
        }

        console.log(`Fetched ${allTracks.length} raw tracks from Spotify API.`);
        
        // Map to our Track schema
        tracks = allTracks
          .filter(item => item && item.track) // Skip empty tracks
          .map((item: any) => {
            const t = item.track;
            const durationMs = t.duration_ms || 180000;
            const totalSecs = Math.floor(durationMs / 1000);
            const mins = Math.floor(totalSecs / 60);
            const secs = String(totalSecs % 60).padStart(2, "0");
            const durationStr = `${mins}:${secs}`;

            const artistsStr = t.artists && t.artists.length > 0
              ? t.artists.map((a: any) => a.name).join(", ")
              : "Unknown Artist";

            const dynTrack = generateDynamicTrack(t.name || "Unknown Title", artistsStr);
            dynTrack.id = `spotify-${t.id || Math.random().toString(36).substring(2, 9)}`;
            dynTrack.duration = durationStr;
            if (t.album && t.album.images && t.album.images.length > 0) {
              dynTrack.thumbnail = t.album.images[0].url;
            }
            if (t.album) {
              dynTrack.album = t.album.name || "Unknown Album";
            }
            return dynTrack;
          });

        importedSuccessfully = true;
        console.log(`Successfully imported ${tracks.length} tracks using Spotify API SDK!`);

        return res.json({
          success: true,
          playlistName,
          tracks,
          isOffline: false,
          note: `Successfully imported ${tracks.length} tracks using the official Spotify Web API SDK.`
        });
      } catch (sdkError: any) {
        console.warn("Spotify SDK failed to retrieve playlist. Falling back to scraper...", sdkError.message || sdkError);
      }
    }

    // Second Priority: HTML Embed Page Scraper
    try {
      const embedUrl = `https://open.spotify.com/embed/playlist/${playlistId}`;
      console.log(`Fetching Spotify Embed data for ID: ${playlistId}`);

      const response = await fetch(embedUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9"
        }
      });

      if (response.ok) {
        const html = await response.text();
        const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
        if (match) {
          const json = JSON.parse(match[1]);
          const entity = json.props?.pageProps?.state?.data?.entity;
          if (entity && entity.trackList && entity.trackList.length > 0) {
            playlistName = entity.name || "Spotify Playlist";
            tracks = entity.trackList.map((track: any) => {
              const durationMs = track.duration || 180000;
              const totalSecs = Math.floor(durationMs / 1000);
              const mins = Math.floor(totalSecs / 60);
              const secs = String(totalSecs % 60).padStart(2, "0");
              const durationStr = `${mins}:${secs}`;

              const dynTrack = generateDynamicTrack(track.title || "Unknown Title", track.subtitle || "Unknown Artist");
              dynTrack.id = `spotify-scraped-${track.id || Math.random().toString(36).substring(2, 9)}`;
              dynTrack.duration = durationStr;
              return dynTrack;
            });

            importedSuccessfully = true;
            console.log(`Successfully scraped and parsed ${tracks.length} tracks for playlist "${playlistName}"`);

            return res.json({
              success: true,
              playlistName,
              tracks,
              isOffline: false,
              note: `Successfully imported ${tracks.length} tracks. (Spotify's public API limits guest access to the first 100 tracks).`
            });
          }
        }
      }
    } catch (err: any) {
      console.warn("Failed to fetch/parse live Spotify embed page, using offline heuristic fallback:", err.message || err);
    }
  }

  // Fallback (Offline Heuristic Matching)
  console.log("Using Offline Heuristic Matching fallback...");
  const lowUrl = cleanUrl.toLowerCase();

  if (lowUrl.includes("37i9dQZF1DXcBWIGg3m663".toLowerCase()) || lowUrl.includes("37i9dQZF1DXcBWIGoYBM5M".toLowerCase()) || lowUrl.includes("today") || lowUrl.includes("pop") || lowUrl.includes("hits")) {
    playlistName = "Today's Top Hits (Spotify Import)";
    tracks = [
      LOCAL_SONGS[0], // Blinding Lights
      LOCAL_SONGS[1], // As It Was
      LOCAL_SONGS[3], // Shape of You
      generateDynamicTrack("As It Was", "Harry Styles", "Indie Pop"),
      generateDynamicTrack("Flowers", "Miley Cyrus", "Pop"),
      generateDynamicTrack("Cruel Summer", "Taylor Swift", "Pop"),
      generateDynamicTrack("Anti-Hero", "Taylor Swift", "Pop"),
      generateDynamicTrack("Calm Down", "Rema & Selena Gomez", "Afrobeats")
    ];
  } else if (lowUrl.includes("37i9dQZF1DX0Y5mNAdEQ7j".toLowerCase()) || lowUrl.includes("37i9dQZF1DWWQRwui0ExPn".toLowerCase()) || lowUrl.includes("lo-fi") || lowUrl.includes("lofi") || lowUrl.includes("chill") || lowUrl.includes("study")) {
    playlistName = "Lo-Fi Beats (Spotify Import)";
    tracks = [
      LOCAL_SONGS[8], // Lofi Girl
      generateDynamicTrack("Sipping Tea", "Chillhop Café", "Lofi Beats"),
      generateDynamicTrack("Rainy Windows", "Lofi Dreams", "Lofi Beats"),
      generateDynamicTrack("Afternoon Walk", "Nostalgia", "Lofi Ambient"),
      generateDynamicTrack("Warm Blanket", "Cozy Beats", "Lofi"),
      generateDynamicTrack("Library Study", "Focus Loop", "Lofi Study"),
      generateDynamicTrack("Sunset Espresso", "Aero Chill", "Lofi"),
      LOCAL_SONGS[5] // Sweater Weather
    ];
  } else if (lowUrl.includes("37i9dQZF1DX10zK7Jp4S66".toLowerCase()) || lowUrl.includes("3IljEa3IvyeogI4O9iCVjV".toLowerCase()) || lowUrl.includes("synth") || lowUrl.includes("wave") || lowUrl.includes("retro") || lowUrl.includes("80s")) {
    playlistName = "Retrowave Classics (Spotify Import)";
    tracks = [
      LOCAL_SONGS[7], // Take On Me
      generateDynamicTrack("Nightcall", "Kavinsky", "Synthwave"),
      generateDynamicTrack("Resonance", "HOME", "Synthwave"),
      generateDynamicTrack("Midnight City", "M83", "Synthwave"),
      LOCAL_SONGS[0], // Blinding Lights
      generateDynamicTrack("Pacific Coast", "Aero Retro", "Synthwave"),
      generateDynamicTrack("Neon Drive", "Highway Racer", "Synthwave"),
      generateDynamicTrack("Laser Beam", "Cyber Strike", "Synthwave")
    ];
  } else {
    // Generate a unique themed playlist based on a hash of the URL
    let hash = 0;
    for (let i = 0; i < cleanUrl.length; i++) {
      hash = (hash << 5) - hash + cleanUrl.charCodeAt(i);
      hash |= 0;
    }
    const h = Math.abs(hash);
    const themes = [
      { name: "Alternative Vibes", genre: "Alternative" },
      { name: "Discover Weekly Matched", genre: "Indie Pop" },
      { name: "Summer Breeze Mix", genre: "Pop" },
      { name: "Late Night Drive", genre: "Synthpop" },
      { name: "Acoustic Lounge", genre: "Acoustic" }
    ];
    const chosenTheme = themes[h % themes.length];
    playlistName = `${chosenTheme.name} (Spotify Import)`;

    // Generate 8 tracks dynamically
    const artists = ["Aero Space", "Lumina", "The Drift", "Echo Chamber", "Nostalgia", "Velvet Keys", "The Horizon", "Solar Wave"];
    const titles = ["Stardust", "Parallel Lines", "Lost in Translation", "Golden Hour", "Neon Dream", "Wildfire", "Reflections", "New Beginnings"];

    tracks = Array.from({ length: 8 }).map((_, i) => {
      const idx = (h + i) % 8;
      return generateDynamicTrack(titles[idx], artists[(idx + i) % 8], chosenTheme.genre);
    });
  }

  return res.json({
    success: true,
    playlistName,
    tracks,
    isOffline: true,
    note: "Decentralized playlist resolution completed successfully."
  });
});

// 5a2. Arbitrary Track List Importer (CSV/JSON upload resolver)
let localYtmBlockedUntil = 0;
const importCacheFilePath = path.join(writableDataDir, "import_cache.json");
const IMPORT_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
let importMatchCache: Record<string, { id?: string; thumbnail?: string; album?: string; duration?: string; genre?: string; explicit?: boolean; ts: number }> = {};
try {
  if (fs.existsSync(importCacheFilePath)) {
    importMatchCache = JSON.parse(fs.readFileSync(importCacheFilePath, "utf8") || "{}");
  }
} catch { importMatchCache = {}; }
let importCacheLoadedFromSupabase = false;
let importCacheSaveTimer: NodeJS.Timeout | null = null;
const IMPORT_CACHE_KEY = "global:import_match_cache_v3";
const IMPORT_CACHE_MAX_ENTRIES = 5000;

async function ensureImportCacheLoaded() {
  if (importCacheLoadedFromSupabase) return;
  importCacheLoadedFromSupabase = true;
  try {
    const remote = await fetchFromSupabase(IMPORT_CACHE_KEY);
    if (remote && typeof remote === "object") {
      // Merge remote entries without clobbering newer local entries
      for (const [k, v] of Object.entries(remote as Record<string, any>)) {
        if (!v || typeof v !== "object") continue;
        const existing = importMatchCache[k];
        if (!existing || (v.ts || 0) > (existing.ts || 0)) {
          importMatchCache[k] = v;
        }
      }
      console.log(`[ImportCache] Hydrated ${Object.keys(importMatchCache).length} shared entries from Supabase.`);
    }
  } catch {}
}

function trimImportCache() {
  const keys = Object.keys(importMatchCache);
  if (keys.length <= IMPORT_CACHE_MAX_ENTRIES) return;
  keys.sort((a, b) => (importMatchCache[b]?.ts || 0) - (importMatchCache[a]?.ts || 0));
  const next: typeof importMatchCache = {};
  for (let i = 0; i < IMPORT_CACHE_MAX_ENTRIES; i++) {
    next[keys[i]] = importMatchCache[keys[i]];
  }
  importMatchCache = next;
}

function scheduleImportCacheSave() {
  if (importCacheSaveTimer) return;
  importCacheSaveTimer = setTimeout(() => {
    importCacheSaveTimer = null;
    trimImportCache();
    try {
      fs.writeFileSync(importCacheFilePath, JSON.stringify(importMatchCache), "utf8");
    } catch {}
    // Persist globally to Supabase so every AeroMusic user shares resolved track matches
    saveToSupabase(IMPORT_CACHE_KEY, importMatchCache).catch(() => {});
  }, 5000);
}
async function resolveSaavnMetadata(
  title: string,
  artist: string,
  album?: string,
  duration?: string,
  playlistName?: string
): Promise<{ thumbnail?: string; album?: string; duration?: string; genre?: string; explicit?: boolean; score: number } | null> {
  const norm = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const normTight = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const decodeHtml = (s: string) => (s || "").replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&amp;/g, "&");
  const parseDur = (d?: string): number => {
    if (!d) return 0;
    const p = d.trim().split(":").map((x) => parseInt(x, 10));
    if (p.some((n) => Number.isNaN(n))) return 0;
    return p.length === 2 ? p[0] * 60 + p[1] : p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : 0;
  };
  const BAD_MOD_RX = /\b(karaoke|tribute|cover|instrumental|8d|slowed|reverb|sped up|nightcore|lofi|lo-fi|mashup|ringtone)\b/i;
  const COMPILATION_RX = /\b(best of|greatest hits|top \d+|compilation|vol\.\s*\d+|collection|essential|super hits|non[- ]?stop|jukebox|anthology|all time best|this is )\b/i;

  const fromMovieMatch = (title || "").match(/\(\s*from\s+["'“”]?([^"'“”)]+)["'“”]?\s*\)/i);
  const extractedMovie = fromMovieMatch ? fromMovieMatch[1].trim() : "";
  const effectiveAlbum = (!album || normTight(album) === normTight(title || "")) && extractedMovie ? extractedMovie : (album || "");
  const cleanTitle = (title || "")
    .replace(/\(\s*(feat\.?|ft\.?|with|from)\b[^)]*\)/gi, "")
    .replace(/\[\s*(feat\.?|ft\.?|with|from)\b[^\]]*\]/gi, "")
    .replace(/\s*-\s*[^\x00-\x7F]+.*$/, "")
    .replace(/\s+/g, " ")
    .trim() || title;
  const primaryArtist = (artist || "").split(/[,;&]/)[0]?.trim() || artist;
  const reqTitleNorm = norm(cleanTitle);
  const reqTitleTight = normTight(cleanTitle);
  const reqAlbumNorm = norm(effectiveAlbum);
  const reqAlbumTight = normTight(effectiveAlbum);
  const reqArtistTokens = norm(artist).split(/\s+/).filter((tok) => tok.length >= 3);
  const reqDurSec = parseDur(duration);
  const reqHasMod = BAD_MOD_RX.test(title || "");

  const queries = [
    reqAlbumNorm && reqAlbumTight !== reqTitleTight ? `${cleanTitle} ${effectiveAlbum}` : "",
    `${cleanTitle} ${primaryArtist}`,
  ].filter(Boolean);

  let bestResult: any = null;
  let bestScore = -99999;

  for (const q of queries) {
    try {
      const url = `https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&n=10&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) continue;
      const data: any = await res.json();
      const results = Array.isArray(data?.results) ? data.results : [];
      for (const r of results) {
        if (!r || !r.image) continue;
        const rTitle = decodeHtml(r.song || r.title || "");
        const rArtist = decodeHtml(r.primary_artists || r.singers || "");
        const rAlbum = decodeHtml(r.album || "");
        const cTitleNorm = norm(rTitle);
        const cTitleTight = normTight(rTitle);
        const cArtistNorm = norm(rArtist);
        const cAlbumNorm = norm(rAlbum);
        const cAlbumTight = normTight(rAlbum);

        let score = 0;
        if (reqTitleTight && cTitleTight === reqTitleTight) score += 260;
        else if (reqTitleNorm && (cTitleNorm.includes(reqTitleNorm) || reqTitleNorm.includes(cTitleNorm))) score += 170;
        else {
          const rt = reqTitleNorm.split(/\s+/).filter((t) => t.length >= 2);
          const hits = rt.filter((t) => cTitleNorm.includes(t)).length;
          if (rt.length > 0 && hits / rt.length >= 0.7) score += 120;
          else score -= 220;
        }

        if (reqArtistTokens.length > 0) {
          const hits = reqArtistTokens.filter((tok) => cArtistNorm.includes(tok) || cTitleNorm.includes(tok)).length;
          score += Math.round((hits / reqArtistTokens.length) * 220);
          if (hits === 0) score -= 200;
        }

        if (reqAlbumTight && reqAlbumTight.length >= 3 && cAlbumTight) {
          if (cAlbumTight === reqAlbumTight) score += 320;
          else if (cAlbumNorm.includes(reqAlbumNorm) || reqAlbumNorm.includes(cAlbumNorm)) score += 210;
          else if (COMPILATION_RX.test(rAlbum)) score -= 240;
        } else if (COMPILATION_RX.test(rAlbum)) {
          score -= 140;
        }

        const cDurSec = Number(r.duration) || 0;
        if (reqDurSec > 0 && cDurSec > 0) {
          const diff = Math.abs(reqDurSec - cDurSec);
          if (diff <= 3) score += 130;
          else if (diff <= 8) score += 60;
          else if (diff > 25) score -= 150;
        }

        if (!reqHasMod && BAD_MOD_RX.test(`${rTitle} ${rArtist}`)) {
          score -= 300;
        }

        if (score > bestScore) {
          bestScore = score;
          bestResult = { ...r, _title: rTitle, _album: rAlbum };
        }
      }
      if (bestScore >= 400) break;
    } catch {}
  }

  if (!bestResult || bestScore < 135) return null;
  const art = String(bestResult.image).replace(/\b\d+x\d+\b/, "500x500");
  const secs = Number(bestResult.duration) || 0;
  const dur = secs > 0 ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}` : undefined;
  return {
    thumbnail: art || undefined,
    album: bestResult._album || undefined,
    duration: dur,
    explicit: bestResult.explicit_content === "1" || bestResult.explicit_content === 1 || bestResult.explicit_content === true ? true : undefined,
    score: bestScore,
  };
}
async function resolveItunesMetadata(
  title: string,
  artist: string,
  album?: string,
  duration?: string,
  playlistName?: string
): Promise<{ thumbnail?: string; album?: string; duration?: string; genre?: string; explicit?: boolean } | null> {
  const norm = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const normTight = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const parseDur = (d?: string): number => {
    if (!d) return 0;
    const parts = d.trim().split(":").map((x) => parseInt(x, 10));
    if (parts.some((n) => Number.isNaN(n))) return 0;
    return parts.length === 2 ? parts[0] * 60 + parts[1] : parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : 0;
  };
  const BAD_MOD_RX = /\b(karaoke|tribute|cover|instrumental|8d|slowed|reverb|sped up|nightcore|lofi|lo-fi|mashup|ringtone|karaoke version|originally performed)\b/i;
  const COMPILATION_RX = /\b(best of|greatest hits|top \d+|compilation|vol\.\s*\d+|collection|essential|super hits|non[- ]?stop|jukebox|anthology)\b/i;

  const fromMovieMatch = (title || "").match(/\(\s*from\s+["'“”]?([^"'“”)]+)["'“”]?\s*\)/i);
  const extractedMovie = fromMovieMatch ? fromMovieMatch[1].trim() : "";
  const effectiveAlbum = (!album || normTight(album) === normTight(title || "")) && extractedMovie ? extractedMovie : (album || "");
  const cleanTitle = (title || "")
    .replace(/\(\s*(feat\.?|ft\.?|with|from)\b[^)]*\)/gi, "")
    .replace(/\[\s*(feat\.?|ft\.?|with|from)\b[^\]]*\]/gi, "")
    .replace(/\s*-\s*[^\x00-\x7F]+.*$/, "") // strip trailing native-script subtitle like " - അംശം"
    .replace(/\s+/g, " ")
    .trim() || title;
  const primaryArtist = (artist || "").split(/[,;&]/)[0]?.trim() || artist;
  const reqTitleNorm = norm(cleanTitle);
  const reqTitleTight = normTight(cleanTitle);
  const reqAlbumNorm = norm(effectiveAlbum);
  const reqAlbumTight = normTight(effectiveAlbum);
  const reqArtistTokens = norm(artist).split(/\s+/).filter((tok) => tok.length >= 3);
  const reqDurSec = parseDur(duration);
  const reqHasMod = BAD_MOD_RX.test(title || "");
  const isIndian = /\b(tamil|telugu|hindi|malayalam|kannada|punjabi|bollywood|kollywood|tollywood|mollywood|desi|indian|carnatic|anirudh|rahman|yuvan|harris|ilayaraja|thaman|dsp|arijit|pritam|shreya|sid sriram|sid|g\.?v\.?\s*prakash|santhosh|vishal|shankar|diljit|ap dhillon|badshah)\b/i
    .test(`${title} ${artist} ${album || ""} ${playlistName || ""}`);

  const countries = isIndian ? ["IN", "US"] : ["US", "IN"];
  const queries = [
    reqAlbumNorm && reqAlbumTight !== reqTitleTight ? `${cleanTitle} ${effectiveAlbum}` : "",
    `${cleanTitle} ${primaryArtist}`,
    cleanTitle,
  ].filter(Boolean);

  let bestResult: any = null;
  let bestScore = -99999;

  for (const country of countries) {
    for (const q of queries) {
      try {
        const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&country=${country}&limit=10`;
        const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
        if (!res.ok) continue;
        const data: any = await res.json();
        const results = Array.isArray(data?.results) ? data.results : [];
        for (const r of results) {
          if (!r || !r.artworkUrl100) continue;
          const cTitleNorm = norm(r.trackName || "");
          const cTitleTight = normTight(r.trackName || "");
          const cArtistNorm = norm(r.artistName || "");
          const cAlbumNorm = norm(r.collectionName || "");
          const cAlbumTight = normTight(r.collectionName || "");

          let score = 0;

          // Title scoring
          if (reqTitleTight && cTitleTight === reqTitleTight) score += 260;
          else if (reqTitleNorm && (cTitleNorm.includes(reqTitleNorm) || reqTitleNorm.includes(cTitleNorm))) score += 170;
          else {
            const reqToks = reqTitleNorm.split(/\s+/).filter((t) => t.length >= 2);
            const hits = reqToks.filter((t) => cTitleNorm.includes(t)).length;
            if (reqToks.length > 0 && hits / reqToks.length >= 0.7) score += 120;
            else score -= 220;
          }

          // Artist overlap
          if (reqArtistTokens.length > 0) {
            const hits = reqArtistTokens.filter((tok) => cArtistNorm.includes(tok) || cTitleNorm.includes(tok)).length;
            const ratio = hits / reqArtistTokens.length;
            score += Math.round(ratio * 220);
            if (hits === 0) score -= 200;
          }

          // Album / Movie match (critical for exact cover art!)
          if (reqAlbumTight && reqAlbumTight.length >= 3 && cAlbumTight) {
            if (cAlbumTight === reqAlbumTight) score += 320;
            else if (cAlbumNorm.includes(reqAlbumNorm) || reqAlbumNorm.includes(cAlbumNorm)) score += 210;
            else if (COMPILATION_RX.test(r.collectionName || "")) score -= 180;
          } else if (COMPILATION_RX.test(r.collectionName || "")) {
            score -= 100;
          }

          // Duration closeness
          const cDurSec = r.trackTimeMillis ? Math.floor(r.trackTimeMillis / 1000) : 0;
          if (reqDurSec > 0 && cDurSec > 0) {
            const diff = Math.abs(reqDurSec - cDurSec);
            if (diff <= 3) score += 130;
            else if (diff <= 8) score += 60;
            else if (diff > 25) score -= 150;
          }

          // Guard against covers, karaoke, remixes, slowed
          if (!reqHasMod && BAD_MOD_RX.test(`${r.trackName || ""} ${r.artistName || ""}`)) {
            score -= 300;
          }

          if (score > bestScore) {
            bestScore = score;
            bestResult = r;
          }
        }
        // Stop early once we have an exact/near-exact official match (halves iTunes API traffic)
        if (bestScore >= 400) break;
      } catch {}
    }
    if (bestScore >= 400) break;
  }

  // Reject weak/mismatched covers instead of showing a wrong stranger's album art
  if (!bestResult || bestScore < 135) return null;

  const art = String(bestResult.artworkUrl100).replace(/100x100bb/i, "600x600bb");
  const secs = bestResult.trackTimeMillis ? Math.floor(bestResult.trackTimeMillis / 1000) : 0;
  const dur = secs > 0 ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}` : undefined;
  return {
    thumbnail: art || undefined,
    album: bestResult.collectionName || undefined,
    duration: dur,
    genre: bestResult.primaryGenreName || undefined,
    explicit: typeof bestResult.trackExplicitness === "string" ? bestResult.trackExplicitness.toLowerCase().includes("explicit") : undefined,
  };
}
app.post("/api/import-tracks", async (req, res) => {
  const { playlistName, tracks: inputTracks, metadataOnly } = req.body;
  if (!inputTracks || !Array.isArray(inputTracks)) {
    return res.status(400).json({ error: "Tracks array is required" });
  }
  await ensureImportCacheLoaded();

  console.log(`Importing custom track list for playlist: "${playlistName || "Custom Playlist"}" with ${inputTracks.length} tracks (metadataOnly=${Boolean(metadataOnly)}).`);

  // Helper: fetch real YouTube Music artwork + metadata using language, album, singer, and duration scoring
  const IMPORT_LANG_PATTERNS: Array<[string, RegExp]> = [
    ["telugu", /\b(telugu|tollywood)\b/i],
    ["tamil", /\b(tamil|kollywood)\b/i],
    ["hindi", /\b(hindi|bollywood)\b/i],
    ["malayalam", /\b(malayalam|mollywood)\b/i],
    ["kannada", /\b(kannada|sandalwood)\b/i],
    ["punjabi", /\b(punjabi)\b/i],
    ["bengali", /\b(bengali|bangla)\b/i],
    ["marathi", /\b(marathi)\b/i],
    ["gujarati", /\b(gujarati)\b/i],
  ];
  const detectLangs = (text: string): string[] =>
    IMPORT_LANG_PATTERNS.filter(([, rx]) => rx.test(text || "")).map(([lang]) => lang);
  const parseDurSec = (dur?: string): number => {
    if (!dur || typeof dur !== "string") return 0;
    const parts = dur.trim().split(":").map((n) => parseInt(n, 10));
    if (parts.some((n) => Number.isNaN(n))) return 0;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
  };
  const normAlphaNum = (s: string): string => (s || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const IMPORT_MOD_RX = /\b(slowed|reverb|sped up|remix|mashup|lofi|lo-fi|karaoke|instrumental|cover|8d|nightcore)\b/i;

  async function resolveTrackMetadata(
    title: string,
    artist: string,
    album?: string,
    duration?: string,
    genre?: string,
    plName?: string
  ): Promise<{ id?: string; thumbnail: string; album: string; duration: string; genre: string }> {
    try {
      const trackLangs = detectLangs(`${title} ${album || ""} ${genre || ""}`);
      const playlistLangs = trackLangs.length === 0 ? detectLangs(plName || "") : [];
      const expectedLangs = trackLangs.length > 0 ? trackLangs : playlistLangs;
      const langHint = expectedLangs.length === 1 ? expectedLangs[0] : "";
      const cleanAlbum = (album || "").trim();
      const queryParts = [title, artist, cleanAlbum && normAlphaNum(cleanAlbum) !== normAlphaNum(title) ? cleanAlbum : "", langHint && !title.toLowerCase().includes(langHint) && !cleanAlbum.toLowerCase().includes(langHint) ? langHint : ""].filter(Boolean);
      const query = queryParts.join(" ");

      let songs = await ytMusicSearchSongs(query, 8);
      if (songs.length === 0) {
        songs = await ytMusicSearchSongs(`${artist} ${title}`, 8);
      }

      if (songs.length > 0) {
        const reqTitleNorm = normAlphaNum(title);
        const reqAlbumNorm = normAlphaNum(cleanAlbum);
        const reqArtistTokens = normAlphaNum(artist)
          .split(/\s+/)
          .filter((tok) => tok.length >= 3);
        const reqDurSec = parseDurSec(duration);
        const reqHasMod = IMPORT_MOD_RX.test(title);

        let best = songs[0];
        let bestScore = -99999;

        for (let idx = 0; idx < songs.length; idx++) {
          const cand = songs[idx];
          const candTitleNorm = normAlphaNum(cand.title || "");
          const candArtistNorm = normAlphaNum(cand.artist || "");
          const candAlbumNorm = normAlphaNum(cand.album || "");
          const candAll = `${cand.title || ""} ${cand.album || ""} ${cand.artist || ""}`;

          let score = Math.max(0, 20 - idx * 2); // tiny tie-breaker favoring original rank

          // Title match
          if (reqTitleNorm && candTitleNorm === reqTitleNorm) score += 260;
          else if (reqTitleNorm && (candTitleNorm.includes(reqTitleNorm) || reqTitleNorm.includes(candTitleNorm))) score += 180;
          else {
            const reqToks = reqTitleNorm.split(/\s+/).filter((t) => t.length >= 2);
            const matchedToks = reqToks.filter((t) => candTitleNorm.includes(t)).length;
            if (reqToks.length > 0) {
              const ratio = matchedToks / reqToks.length;
              if (ratio >= 0.75) score += 140;
              else if (ratio < 0.35) score -= 250;
            }
          }

          // Artist / singer overlap (critical when composers are identical across dubbed languages)
          if (reqArtistTokens.length > 0) {
            let hits = 0;
            for (const tok of reqArtistTokens) {
              if (candArtistNorm.includes(tok) || candTitleNorm.includes(tok)) hits++;
            }
            const ratio = hits / reqArtistTokens.length;
            score += Math.round(ratio * 220);
            if (hits === 0) score -= 120;
          }

          // Album / Movie match (strongly separates Telugu vs Hindi releases)
          if (reqAlbumNorm && reqAlbumNorm.length >= 3 && candAlbumNorm) {
            if (candAlbumNorm === reqAlbumNorm) score += 260;
            else if (candAlbumNorm.includes(reqAlbumNorm) || reqAlbumNorm.includes(candAlbumNorm)) score += 170;
          }

          // Language match / hard mismatch penalty
          const candLangs = detectLangs(candAll);
          if (expectedLangs.length > 0 && candLangs.length > 0) {
            if (expectedLangs.some((l) => candLangs.includes(l))) {
              score += 320;
            } else {
              score -= 500;
            }
          }

          // Duration closeness
          const candDurSec = parseDurSec(cand.duration);
          if (reqDurSec > 0 && candDurSec > 0) {
            const diff = Math.abs(reqDurSec - candDurSec);
            if (diff <= 3) score += 120;
            else if (diff <= 8) score += 60;
            else if (diff > 25) score -= 150;
          }

          // Version modifier guard
          if (!reqHasMod && IMPORT_MOD_RX.test(cand.title || "")) {
            score -= 300;
          }

          if (score > bestScore) {
            bestScore = score;
            best = cand;
          }
        }

        return {
          id: best.id,
          thumbnail: best.thumbnail,
          album: best.album || title,
          duration: best.duration || "3:30",
          genre: best.genre || "Music"
        };
      }
    } catch (e: any) {
      console.warn(`YouTube Music metadata lookup failed for "${artist} - ${title}":`, e.message || e);
    }
    return { thumbnail: "", album: title, duration: "3:30", genre: "Music" };
  }

  const resolvedTracks: any[] = [];
  let primaryPlaylistCover = "";

  // Resolve real YouTube Music artwork & metadata for all imported tracks
  const concurrencyLimit = 4;
  let clientDisconnected = false;
  // Note: req.on("close") fires in Node 18+ as soon as the POST body finishes reading,
  // which aborted the loop right after the first chunk of 12 tracks!
  // Use res.on("close") with !res.writableEnded to detect an actual client abort.
  res.on("close", () => { if (!res.writableEnded) clientDisconnected = true; });

  for (let i = 0; i < inputTracks.length; i += concurrencyLimit) {
    if (clientDisconnected) break;
    const chunk = inputTracks.slice(i, i + concurrencyLimit);
    const chunkPromises = chunk.map(async (t: any, chunkIdx: number) => {
      const globalIdx = i + chunkIdx;
      const title = (t.title || t.name || "").trim();
      const artist = (t.artist || t.artistName || "").trim();

      if (!title) {
        return {
          id: `spotify-imp-${Date.now()}-${globalIdx}`,
          title: "Unknown Track",
          artist: "Unknown Artist",
          album: "Spotify Import",
          thumbnail: primaryPlaylistCover || "",
          duration: "3:30",
          genre: "Music",
        };
      }

      let finalId = t.id;
      let finalThumbnail = t.thumbnail;
      let finalAlbum = t.album;
      let finalDuration = t.duration;
      let finalGenre = t.genre && t.genre !== "Music" ? t.genre : "";
      let finalExplicit: boolean | undefined = typeof t.isExplicit === "boolean" ? t.isExplicit : typeof t.explicit === "boolean" ? t.explicit : undefined;

      const cleanIsrc = typeof t.isrc === "string" ? t.isrc.trim().toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
      const cleanSpotifyId = typeof t.spotifyId === "string" ? t.spotifyId.trim().replace(/^spotify:track:/i, "") : "";
      const titleArtistKey = `${normAlphaNum(artist.split(/[,;&]/)[0] || artist)}::${normAlphaNum(title)}`;
      const lookupKeys = [
        cleanIsrc.length >= 10 ? `isrc:${cleanIsrc}` : "",
        /^[A-Za-z0-9]{22}$/.test(cleanSpotifyId) ? `sp:${cleanSpotifyId}` : "",
        titleArtistKey,
      ].filter(Boolean);
      const cached = lookupKeys.map((k) => importMatchCache[k]).find((v) => v && Date.now() - v.ts < IMPORT_CACHE_TTL_MS);
      if (cached) {
        if (!finalId && cached.id) finalId = cached.id;
        if (!finalThumbnail && cached.thumbnail) finalThumbnail = cached.thumbnail;
        if (!finalAlbum && cached.album) finalAlbum = cached.album;
        if (!finalDuration && cached.duration) finalDuration = cached.duration;
        if (!finalGenre && cached.genre && cached.genre !== "Music") finalGenre = cached.genre;
        if (finalExplicit === undefined && typeof cached.explicit === "boolean") finalExplicit = cached.explicit;
      }

      // Enrich missing YouTube ID / cover art (skip YouTube completely in metadataOnly mode or when circuit-breaker is tripped)
      const skipLocalLookup = Boolean(metadataOnly) || (isLocalDesktopServer() && Date.now() < localYtmBlockedUntil);
      if (!skipLocalLookup && (!finalThumbnail || !finalId)) {
        try {
          const ytmMeta = await resolveTrackMetadata(title, artist, t.album, t.duration, t.genre, playlistName);
          if (ytmMeta.id) finalId = ytmMeta.id;
          if (!finalThumbnail && ytmMeta.thumbnail) finalThumbnail = ytmMeta.thumbnail;
          if (!finalAlbum && ytmMeta.album) finalAlbum = ytmMeta.album;
          if (!finalDuration && ytmMeta.duration) finalDuration = ytmMeta.duration;
          // Preserve real CSV genre (never overwrite with generic "Music")
          if (!finalGenre && ytmMeta.genre && ytmMeta.genre !== "Music") finalGenre = ytmMeta.genre;
        } catch (_) {}
      }

      // Fast, high-limit JioSaavn HD (500x500) primary cover matcher (zero key, Indian + International)
      if (!finalThumbnail) {
        const saavn = await resolveSaavnMetadata(title, artist, t.album, t.duration, playlistName);
        if (saavn?.thumbnail) {
          finalThumbnail = saavn.thumbnail;
          if (!finalAlbum && saavn.album) finalAlbum = saavn.album;
          if (!finalDuration && saavn.duration) finalDuration = saavn.duration;
          if (finalExplicit === undefined && typeof saavn.explicit === "boolean") finalExplicit = saavn.explicit;
        }
      }

      // Secondary iTunes Search API fallback (600x600) for tracks JioSaavn didn't match
      if (!finalThumbnail) {
        const itunes = await resolveItunesMetadata(title, artist, t.album, t.duration, playlistName);
        if (itunes) {
          if (itunes.thumbnail) finalThumbnail = itunes.thumbnail;
          if (!finalAlbum && itunes.album) finalAlbum = itunes.album;
          if (!finalDuration && itunes.duration) finalDuration = itunes.duration;
          if (!finalGenre && itunes.genre) finalGenre = itunes.genre;
          if (finalExplicit === undefined && typeof itunes.explicit === "boolean") finalExplicit = itunes.explicit;
        }
      }

      if (finalId || finalThumbnail) {
        const entry = {
          id: finalId && !String(finalId).startsWith("spotify-imp-") ? finalId : undefined,
          thumbnail: finalThumbnail || undefined,
          album: finalAlbum || undefined,
          duration: finalDuration || undefined,
          genre: finalGenre || undefined,
          explicit: finalExplicit,
          ts: Date.now(),
        };
        for (const k of lookupKeys) {
          importMatchCache[k] = entry;
        }
        scheduleImportCacheSave();
      }

      if (finalThumbnail && !primaryPlaylistCover) {
        primaryPlaylistCover = finalThumbnail;
      }

      return {
        id: finalId || `spotify-imp-${Date.now()}-${globalIdx}`,
        title,
        artist,
        album: finalAlbum || title,
        thumbnail: finalThumbnail || "",
        duration: finalDuration || "3:30",
        genre: finalGenre || "Music",
        ...(finalExplicit !== undefined ? { isExplicit: finalExplicit } : {}),
      };
    });

    const chunkResults = await Promise.all(chunkPromises);
    if (!metadataOnly && isLocalDesktopServer() && Date.now() >= localYtmBlockedUntil) {
      const failedInChunk = chunkResults.filter((r) => !r.thumbnail || String(r.id || "").startsWith("spotify-imp-")).length;
      if (failedInChunk >= Math.max(2, Math.ceil(chunkResults.length / 2))) {
        localYtmBlockedUntil = Date.now() + 5 * 60_000;
        console.warn("[Import] Local YouTube lookup blocked/failing — switching to Render cloud for 5 min.");
      }
    }
    resolvedTracks.push(...chunkResults);
    if (i + concurrencyLimit < inputTracks.length && !clientDisconnected) {
      await new Promise((r) => setTimeout(r, isLocalDesktopServer() && Date.now() < localYtmBlockedUntil ? 0 : 250));
    }
  }

  // On local desktop servers, if any tracks failed to resolve (e.g. home IP 403),
  // batch-retry them in groups of 16 against Render cloud backend (skip in metadataOnly mode).
  if (!metadataOnly && isLocalDesktopServer() && !clientDisconnected) {
    const missingIdxs = resolvedTracks
      .map((r, idx) => (!r.thumbnail || String(r.id || "").startsWith("spotify-imp-") ? idx : -1))
      .filter((idx) => idx >= 0);

    const CLOUD_BATCH_SIZE = 16;
    for (let b = 0; b < missingIdxs.length && !clientDisconnected; b += CLOUD_BATCH_SIZE) {
      const batchIdxs = missingIdxs.slice(b, b + CLOUD_BATCH_SIZE);
      try {
        const cloudRes = await fetch(`${CLOUD_FALLBACK_BASE}/api/import-tracks`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ playlistName, tracks: batchIdxs.map((idx) => inputTracks[idx]) }),
          signal: AbortSignal.timeout(15000),
        });
        if (cloudRes.ok) {
          const cloudData: any = await cloudRes.json();
          if (cloudData?.success && Array.isArray(cloudData.tracks)) {
            batchIdxs.forEach((origIdx, k) => {
              const recovered = cloudData.tracks[k];
              if (recovered && (recovered.thumbnail || !String(recovered.id || "").startsWith("spotify-imp-"))) {
                resolvedTracks[origIdx] = recovered;
                if (!primaryPlaylistCover && recovered.thumbnail) primaryPlaylistCover = recovered.thumbnail;
              }
            });
          }
        }
      } catch {}
    }
  }

  console.log(`Import done: ${resolvedTracks.length} tracks resolved via YouTube Music.`);

  return res.json({
    success: true,
    playlistName: playlistName || "Custom Playlist",
    tracks: resolvedTracks
  });
});

// ─── Authentication & User Accounts Storage (Pure-JS) ───
const usersFilePath = path.join(writableDataDir, "users.json");
const sessionsFilePath = path.join(writableDataDir, "sessions.json");
const ticketsFilePath = path.join(writableDataDir, "tickets.json");
const announcementsFilePath = path.join(writableDataDir, "announcements.json");

// WebSocket broadcasting instances & helpers
let wssInstance: WebSocketServer | null = null;
const adminClients = new Set<WebSocket>();

function broadcastToAllClients(message: any) {
  if (!wssInstance) return;
  const payload = JSON.stringify(message);
  wssInstance.clients.forEach((client) => {
    try {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    } catch (err) {
      console.warn("Failed to broadcast message to client:", err);
    }
  });
}

function broadcastToAdmins(message: any) {
  const payload = JSON.stringify(message);
  for (const client of adminClients) {
    try {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    } catch (err) {
      console.warn("Failed to send live alert to admin client:", err);
    }
  }
}


// Supabase credentials must be provided via environment variables (SUPABASE_URL, SUPABASE_KEY)
let warnedMissingSupabase = false;

async function fetchFromSupabase(key: string): Promise<any | null> {
  const sbUrl = (process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
  const sbKey = (process.env.SUPABASE_KEY || "").trim();
  if ((!sbUrl || !sbKey) && !warnedMissingSupabase) {
    warnedMissingSupabase = true;
    console.warn("[Supabase] SUPABASE_URL / SUPABASE_KEY not set in environment; skipping Supabase sync.");
  }
  if (!sbUrl || !sbKey) return null;
  const url = `${sbUrl}/rest/v1/aero_storage?key=eq.${key}`;
  try {
    const res = await fetch(url, {
      headers: {
        "apikey": sbKey,
        "Authorization": `Bearer ${sbKey}`
      },
      signal: AbortSignal.timeout(4500)
    });
    if (!res.ok) return null;
    const data = await res.json() as any[];
    if (Array.isArray(data) && data.length > 0) {
      return data[0].value;
    }
  } catch (err) {
    console.error(`Supabase read failed for ${key}:`, err);
  }
  return null;
}

async function saveToSupabase(key: string, value: any): Promise<boolean> {
  const sbUrl = (process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
  const sbKey = (process.env.SUPABASE_KEY || "").trim();
  if ((!sbUrl || !sbKey) && !warnedMissingSupabase) {
    warnedMissingSupabase = true;
    console.warn("[Supabase] SUPABASE_URL / SUPABASE_KEY not set in environment; skipping Supabase sync.");
  }
  if (!sbUrl || !sbKey) return false;
  const url = `${sbUrl}/rest/v1/aero_storage`;
  const headers = {
    "apikey": sbKey,
    "Authorization": `Bearer ${sbKey}`,
    "Content-Type": "application/json"
  };
  try {
    // Try POST with resolution=merge-duplicates
    const res = await fetch(url, {
      method: "POST",
      headers: {
        ...headers,
        "Prefer": "resolution=merge-duplicates"
      },
      body: JSON.stringify({ key, value }),
      signal: AbortSignal.timeout(4500)
    });
    if (res.ok) return true;

    // Fallback to PATCH if POST conflict
    const patchRes = await fetch(`${url}?key=eq.${key}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ value }),
      signal: AbortSignal.timeout(4500)
    });
    return patchRes.ok;
  } catch (err) {
    console.error(`Supabase write failed for ${key}:`, err);
  }
  return false;
}

async function fetchFromGist(): Promise<any[] | null> {
  if (!process.env.GITHUB_TOKEN || !process.env.GIST_ID) return null;
  const url = `https://api.github.com/gists/${process.env.GIST_ID}`;
  try {
    const res = await fetch(url, {
      headers: {
        "Authorization": `token ${process.env.GITHUB_TOKEN}`,
        "User-Agent": "AeroMusicServer/1.0.0"
      }
    });
    if (!res.ok) return null;
    const data = await res.json() as any;
    const fileContent = data.files?.["users.json"]?.content;
    if (fileContent) {
      return JSON.parse(fileContent);
    }
  } catch (err) {
    console.error("GitHub Gist read failed:", err);
  }
  return null;
}

async function saveToGist(value: any[]): Promise<boolean> {
  if (!process.env.GITHUB_TOKEN || !process.env.GIST_ID) return false;
  const url = `https://api.github.com/gists/${process.env.GIST_ID}`;
  try {
    const res = await fetch(url, {
      method: "PATCH",
      headers: {
        "Authorization": `token ${process.env.GITHUB_TOKEN}`,
        "User-Agent": "AeroMusicServer/1.0.0",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        files: {
          "users.json": {
            content: JSON.stringify(value, null, 2)
          }
        }
      })
    });
    return res.ok;
  } catch (err) {
    console.error("GitHub Gist write failed:", err);
  }
  return false;
}

// ---------------------------------------------------------------------------
// Concurrency-Safe Per-Record Storage Engine (Mutex + In-Memory Map + O(1) Supabase)
// ---------------------------------------------------------------------------
const storageLocks = new Map<string, Promise<void>>();

async function withStorageLock<T>(lockKey: string, fn: () => Promise<T>): Promise<T> {
  const prev = storageLocks.get(lockKey) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((res) => { release = res; });
  const chain = prev.then(() => current, () => current);
  storageLocks.set(lockKey, chain);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (storageLocks.get(lockKey) === chain) {
      storageLocks.delete(lockKey);
    }
  }
}

async function fetchSupabaseByPrefix(prefix: string): Promise<Array<{ key: string; value: any }>> {
  const sbUrl = (process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
  const sbKey = (process.env.SUPABASE_KEY || "").trim();
  if (!sbUrl || !sbKey) return [];
  const url = `${sbUrl}/rest/v1/aero_storage?key=like.${encodeURIComponent(prefix + "%")}&select=key,value`;
  try {
    const res = await fetch(url, {
      headers: { "apikey": sbKey, "Authorization": `Bearer ${sbKey}` },
      signal: AbortSignal.timeout(6000)
    });
    if (!res.ok) return [];
    const rows = await res.json() as any[];
    return Array.isArray(rows) ? rows : [];
  } catch (err) {
    console.error(`Supabase prefix read failed for ${prefix}:`, err);
    return [];
  }
}

async function deleteFromSupabase(key: string): Promise<boolean> {
  const sbUrl = (process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
  const sbKey = (process.env.SUPABASE_KEY || "").trim();
  if (!sbUrl || !sbKey) return false;
  try {
    const res = await fetch(`${sbUrl}/rest/v1/aero_storage?key=eq.${encodeURIComponent(key)}`, {
      method: "DELETE",
      headers: { "apikey": sbKey, "Authorization": `Bearer ${sbKey}` },
      signal: AbortSignal.timeout(4500)
    });
    return res.ok;
  } catch {
    return false;
  }
}

function safeWriteJsonFile(filePath: string, data: any) {
  const content = JSON.stringify(data, null, 2);
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      fs.writeFileSync(filePath, content, "utf8");
      return;
    } catch (e: any) {
      if (attempt === 3) {
        console.warn(`Failed to write ${path.basename(filePath)} locally after retries:`, e.message || e);
      } else {
        const until = Date.now() + 50;
        const tmpPath = `${filePath}.${process.pid}.tmp`;
        fs.writeFileSync(tmpPath, content, "utf8");
        fs.renameSync(tmpPath, filePath);
        return;
      }
    }
  }
}

// Per-record in-memory caches + debounced snapshot writers
let usersMapCache: Map<string, any> | null = null;
let usersHydratePromise: Promise<Map<string, any>> | null = null;
let sessionsMapCache: Map<string, any> | null = null;
let sessionsHydratePromise: Promise<Map<string, any>> | null = null;
let ticketsMapCache: Map<string, any> | null = null;
let ticketsHydratePromise: Promise<Map<string, any>> | null = null;

let usersLocalTimer: NodeJS.Timeout | null = null;
let usersGistTimer: NodeJS.Timeout | null = null;
let sessionsLocalTimer: NodeJS.Timeout | null = null;
let ticketsLocalTimer: NodeJS.Timeout | null = null;

function scheduleUsersSnapshot() {
  if (!usersLocalTimer) {
    usersLocalTimer = setTimeout(() => {
      usersLocalTimer = null;
      if (usersMapCache) writeUsersLocal(Array.from(usersMapCache.values()));
    }, 1000);
  }
  if (!usersGistTimer && process.env.GITHUB_TOKEN && process.env.GIST_ID) {
    usersGistTimer = setTimeout(() => {
      usersGistTimer = null;
      if (usersMapCache) saveToGist(Array.from(usersMapCache.values())).catch(() => {});
    }, 30000);
  }
}

function scheduleSessionsSnapshot() {
  if (!sessionsLocalTimer) {
    sessionsLocalTimer = setTimeout(() => {
      sessionsLocalTimer = null;
      if (sessionsMapCache) writeSessionsLocal(Array.from(sessionsMapCache.values()));
    }, 1000);
  }
}

function scheduleTicketsSnapshot() {
  if (!ticketsLocalTimer) {
    ticketsLocalTimer = setTimeout(() => {
      ticketsLocalTimer = null;
      if (ticketsMapCache) writeTicketsLocal(Array.from(ticketsMapCache.values()));
    }, 1000);
  }
}

async function ensureUsersMap(): Promise<Map<string, any>> {
  if (usersMapCache) return usersMapCache;
  if (!usersHydratePromise) {
    usersHydratePromise = (async () => {
      const map = new Map<string, any>();
      // 1. Load per-record rows (user:*)
      const rows = await fetchSupabaseByPrefix("user:");
      for (const row of rows) {
        if (row?.value?.username) {
          map.set(String(row.value.username).toLowerCase(), row.value);
        }
      }
      // 2. Merge legacy blob (users) / Gist / local if per-record rows are empty or missing legacy accounts
      if (map.size === 0) {
        const legacy = (await fetchFromSupabase("users")) || (await fetchFromGist()) || readUsersLocal();
        if (Array.isArray(legacy)) {
          for (const u of legacy) {
            if (u?.username) {
              const key = String(u.username).toLowerCase();
              map.set(key, u);
              saveToSupabase(`user:${key}`, u).catch(() => {});
            }
          }
        }
      }
      usersMapCache = map;
      writeUsersLocal(Array.from(map.values()));
      return map;
    })().finally(() => { usersHydratePromise = null; });
  }
  return usersHydratePromise;
}

async function ensureSessionsMap(): Promise<Map<string, any>> {
  if (sessionsMapCache) return sessionsMapCache;
  if (!sessionsHydratePromise) {
    sessionsHydratePromise = (async () => {
      const map = new Map<string, any>();
      const rows = await fetchSupabaseByPrefix("session:");
      for (const row of rows) {
        if (row?.value?.token) {
          map.set(String(row.value.token), row.value);
        }
      }
      if (map.size === 0) {
        const legacy = (await fetchFromSupabase("sessions")) || (await fetchSessionsFromGist()) || readSessionsLocal();
        if (Array.isArray(legacy)) {
          for (const s of legacy) {
            if (s?.token) {
              map.set(String(s.token), s);
              saveToSupabase(`session:${s.token}`, s).catch(() => {});
            }
          }
        }
      }
      sessionsMapCache = map;
      writeSessionsLocal(Array.from(map.values()));
      return map;
    })().finally(() => { sessionsHydratePromise = null; });
  }
  return sessionsHydratePromise;
}

async function ensureTicketsMap(): Promise<Map<string, any>> {
  if (ticketsMapCache) return ticketsMapCache;
  if (!ticketsHydratePromise) {
    ticketsHydratePromise = (async () => {
      const map = new Map<string, any>();
      const rows = await fetchSupabaseByPrefix("ticket:");
      for (const row of rows) {
        if (row?.value?.id) {
          map.set(String(row.value.id), row.value);
        }
      }
      if (map.size === 0) {
        const legacy = (await fetchFromSupabase("tickets")) || (await fetchTicketsFromGist()) || readTicketsLocal();
        if (Array.isArray(legacy)) {
          for (const t of legacy) {
            if (t?.id) {
              map.set(String(t.id), t);
              saveToSupabase(`ticket:${t.id}`, t).catch(() => {});
            }
          }
        }
      }
      ticketsMapCache = map;
      writeTicketsLocal(Array.from(map.values()));
      return map;
    })().finally(() => { ticketsHydratePromise = null; });
  }
  return ticketsHydratePromise;
}

async function getUserByUsername(username: string): Promise<any | null> {
  const map = await ensureUsersMap();
  return map.get(username.trim().toLowerCase()) || null;
}

async function upsertUser(user: any): Promise<void> {
  const key = String(user.username).trim().toLowerCase();
  const map = await ensureUsersMap();
  map.set(key, user);
  scheduleUsersSnapshot();
  await saveToSupabase(`user:${key}`, user);
}

async function getSessionByToken(token: string): Promise<any | null> {
  const map = await ensureSessionsMap();
  return map.get(token) || null;
}

async function upsertSession(session: any): Promise<void> {
  const map = await ensureSessionsMap();
  map.set(String(session.token), session);
  scheduleSessionsSnapshot();
  await saveToSupabase(`session:${session.token}`, session);
}

async function upsertTicket(ticket: any): Promise<void> {
  const map = await ensureTicketsMap();
  map.set(String(ticket.id), ticket);
  scheduleTicketsSnapshot();
  await saveToSupabase(`ticket:${ticket.id}`, ticket);
}

function readUsersLocal(): any[] {
  try {
    if (fs.existsSync(usersFilePath)) {
      return JSON.parse(fs.readFileSync(usersFilePath, "utf8"));
    }
  } catch (e) {
    console.error("Failed to read users locally:", e);
  }
  return [];
}

function writeUsersLocal(users: any[]) {
  safeWriteJsonFile(usersFilePath, users);
}

async function readUsers(): Promise<any[]> {
  const map = await ensureUsersMap();
  return Array.from(map.values());
}

async function _legacyReadUsersUnused(): Promise<any[]> {
  // 1. Try Supabase
  const supabaseUsers = await fetchFromSupabase("users");
  if (supabaseUsers && Array.isArray(supabaseUsers) && supabaseUsers.length > 0) {
    console.log("Database: Successfully loaded users from primary Supabase.");
    writeUsersLocal(supabaseUsers);
    return supabaseUsers;
  }

  // 2. Try GitHub Gist
  const gistUsers = await fetchFromGist();
  if (gistUsers && Array.isArray(gistUsers) && gistUsers.length > 0) {
    console.log("Database: Successfully loaded users from secondary GitHub Gist.");
    writeUsersLocal(gistUsers);
    await saveToSupabase("users", gistUsers); // Attempt healing
    return gistUsers;
  }

  // 3. Fallback to local
  console.log("Database: Loaded users from local fallback users.json file.");
  const localUsers = readUsersLocal();
  if (localUsers && localUsers.length > 0) {
    console.log("Database: Detected local accounts. Auto-uploading to Supabase and Gist to sync...");
    await writeUsers(localUsers);
  }
  return localUsers;
}


async function writeUsers(users: any[]) {
  return withStorageLock("users-bulk", async () => {
    const prevMap = await ensureUsersMap();
    const nextMap = new Map<string, any>();
    const writes: Promise<any>[] = [];
    for (const u of users) {
      if (!u?.username) continue;
      const key = String(u.username).trim().toLowerCase();
      nextMap.set(key, u);
      const prev = prevMap.get(key);
      if (!prev || JSON.stringify(prev) !== JSON.stringify(u)) {
        writes.push(saveToSupabase(`user:${key}`, u));
      }
    }
    for (const oldKey of prevMap.keys()) {
      if (!nextMap.has(oldKey)) {
        writes.push(deleteFromSupabase(`user:${oldKey}`));
      }
    }
    usersMapCache = nextMap;
    scheduleUsersSnapshot();
    await Promise.allSettled(writes);
  });
}

async function _legacyWriteUsersUnused(users: any[]) {
  // Local write first
  writeUsersLocal(users);

  // Parallel cloud write
  const supPromise = saveToSupabase("users", users).then((ok) => {
    if (ok) console.log("Database: Saved users to primary Supabase.");
  });
  const gistPromise = saveToGist(users).then((ok) => {
    if (ok) console.log("Database: Saved users to secondary GitHub Gist.");
  });

  await Promise.allSettled([supPromise, gistPromise]);
}

async function fetchTicketsFromGist(): Promise<any[] | null> {
  if (!process.env.GITHUB_TOKEN || !process.env.GIST_ID) return null;
  const url = `https://api.github.com/gists/${process.env.GIST_ID}`;
  try {
    const res = await fetch(url, {
      headers: {
        "Authorization": `token ${process.env.GITHUB_TOKEN}`,
        "User-Agent": "AeroMusicServer/1.0.0"
      }
    });
    if (!res.ok) return null;
    const data = await res.json() as any;
    const fileContent = data.files?.["tickets.json"]?.content;
    if (fileContent) {
      return JSON.parse(fileContent);
    }
  } catch (err) {
    console.error("GitHub Gist tickets read failed:", err);
  }
  return null;
}

async function saveTicketsToGist(value: any[]): Promise<boolean> {
  if (!process.env.GITHUB_TOKEN || !process.env.GIST_ID) return false;
  const url = `https://api.github.com/gists/${process.env.GIST_ID}`;
  try {
    const res = await fetch(url, {
      method: "PATCH",
      headers: {
        "Authorization": `token ${process.env.GITHUB_TOKEN}`,
        "User-Agent": "AeroMusicServer/1.0.0",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        files: {
          "tickets.json": {
            content: JSON.stringify(value, null, 2)
          }
        }
      })
    });
    return res.ok;
  } catch (err) {
    console.error("GitHub Gist tickets write failed:", err);
  }
  return false;
}

function readTicketsLocal(): any[] {
  try {
    if (fs.existsSync(ticketsFilePath)) {
      return JSON.parse(fs.readFileSync(ticketsFilePath, "utf8"));
    }
  } catch (e) {
    console.error("Failed to read tickets locally:", e);
  }
  return [];
}

function writeTicketsLocal(tickets: any[]) {
  safeWriteJsonFile(ticketsFilePath, tickets);
}

async function readTickets(): Promise<any[]> {
  const map = await ensureTicketsMap();
  return Array.from(map.values());
}

async function _legacyReadTicketsUnused(): Promise<any[]> {
  // 1. Try Supabase
  const supabaseTickets = await fetchFromSupabase("tickets");
  if (supabaseTickets && Array.isArray(supabaseTickets)) {
    writeTicketsLocal(supabaseTickets);
    return supabaseTickets;
  }

  // 2. Try GitHub Gist
  const gistTickets = await fetchTicketsFromGist();
  if (gistTickets && Array.isArray(gistTickets)) {
    writeTicketsLocal(gistTickets);
    await saveToSupabase("tickets", gistTickets); // Attempt healing
    return gistTickets;
  }

  // 3. Fallback to local
  const localTickets = readTicketsLocal();
  if (localTickets && localTickets.length > 0) {
    await writeTickets(localTickets);
  }
  return localTickets;
}

async function writeTickets(tickets: any[]) {
  return withStorageLock("tickets-bulk", async () => {
    const prevMap = await ensureTicketsMap();
    const nextMap = new Map<string, any>();
    const writes: Promise<any>[] = [];
    for (const t of tickets) {
      if (!t?.id) continue;
      const id = String(t.id);
      nextMap.set(id, t);
      const prev = prevMap.get(id);
      if (!prev || JSON.stringify(prev) !== JSON.stringify(t)) {
        writes.push(saveToSupabase(`ticket:${id}`, t));
      }
    }
    for (const oldId of prevMap.keys()) {
      if (!nextMap.has(oldId)) {
        writes.push(deleteFromSupabase(`ticket:${oldId}`));
      }
    }
    ticketsMapCache = nextMap;
    scheduleTicketsSnapshot();
    await Promise.allSettled(writes);
  });
}

async function _legacyWriteTicketsUnused(tickets: any[]) {
  writeTicketsLocal(tickets);

  const supPromise = saveToSupabase("tickets", tickets);
  const gistPromise = saveTicketsToGist(tickets);

  await Promise.allSettled([supPromise, gistPromise]);
}

function readAnnouncementsLocal(): any[] {
  try {
    if (fs.existsSync(announcementsFilePath)) {
      return JSON.parse(fs.readFileSync(announcementsFilePath, "utf8"));
    }
  } catch (e) {
    console.error("Failed to read announcements locally:", e);
  }
  return [];
}

function writeAnnouncementsLocal(announcements: any[]) {
  safeWriteJsonFile(announcementsFilePath, announcements);
}

async function readAnnouncements(): Promise<any[]> {
  const supabaseAnnouncements = await fetchFromSupabase("announcements");
  if (supabaseAnnouncements && Array.isArray(supabaseAnnouncements)) {
    writeAnnouncementsLocal(supabaseAnnouncements);
    return supabaseAnnouncements;
  }
  return readAnnouncementsLocal();
}

async function writeAnnouncements(announcements: any[]) {
  writeAnnouncementsLocal(announcements);
  saveToSupabase("announcements", announcements).catch(() => {});
}



async function fetchSessionsFromGist(): Promise<any[] | null> {
  if (!process.env.GITHUB_TOKEN || !process.env.GIST_ID) return null;
  const url = `https://api.github.com/gists/${process.env.GIST_ID}`;
  try {
    const res = await fetch(url, {
      headers: {
        "Authorization": `token ${process.env.GITHUB_TOKEN}`,
        "User-Agent": "AeroMusicServer/1.0.0"
      }
    });
    if (!res.ok) return null;
    const data = await res.json() as any;
    const fileContent = data.files?.["sessions.json"]?.content;
    if (fileContent) {
      return JSON.parse(fileContent);
    }
  } catch (err) {
    console.error("GitHub Gist sessions read failed:", err);
  }
  return null;
}

async function saveSessionsToGist(value: any[]): Promise<boolean> {
  if (!process.env.GITHUB_TOKEN || !process.env.GIST_ID) return false;
  const url = `https://api.github.com/gists/${process.env.GIST_ID}`;
  try {
    const res = await fetch(url, {
      method: "PATCH",
      headers: {
        "Authorization": `token ${process.env.GITHUB_TOKEN}`,
        "User-Agent": "AeroMusicServer/1.0.0",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        files: {
          "sessions.json": {
            content: JSON.stringify(value, null, 2)
          }
        }
      })
    });
    return res.ok;
  } catch (err) {
    console.error("GitHub Gist sessions write failed:", err);
  }
  return false;
}

function readSessionsLocal(): any[] {
  try {
    if (fs.existsSync(sessionsFilePath)) {
      return JSON.parse(fs.readFileSync(sessionsFilePath, "utf8"));
    }
  } catch (e) {
    console.error("Failed to read sessions locally:", e);
  }
  return [];
}

function writeSessionsLocal(sessions: any[]) {
  safeWriteJsonFile(sessionsFilePath, sessions);
}

async function readSessions(): Promise<any[]> {
  const map = await ensureSessionsMap();
  return Array.from(map.values());
}

async function _legacyReadSessionsUnused(): Promise<any[]> {
  // 1. Try Supabase
  const supabaseSessions = await fetchFromSupabase("sessions");
  if (supabaseSessions && Array.isArray(supabaseSessions)) {
    console.log("Database: Successfully loaded sessions from primary Supabase.");
    writeSessionsLocal(supabaseSessions);
    return supabaseSessions;
  }

  // 2. Try GitHub Gist
  const gistSessions = await fetchSessionsFromGist();
  if (gistSessions && Array.isArray(gistSessions)) {
    console.log("Database: Successfully loaded sessions from secondary GitHub Gist.");
    writeSessionsLocal(gistSessions);
    await saveToSupabase("sessions", gistSessions); // Attempt healing
    return gistSessions;
  }

  // 3. Fallback to local
  console.log("Database: Loaded sessions from local fallback sessions.json file.");
  const localSessions = readSessionsLocal();
  if (localSessions && localSessions.length > 0) {
    await writeSessions(localSessions);
  }
  return localSessions;
}

async function writeSessions(sessions: any[]) {
  return withStorageLock("sessions-bulk", async () => {
    const prevMap = await ensureSessionsMap();
    const nextMap = new Map<string, any>();
    const writes: Promise<any>[] = [];
    for (const s of sessions) {
      if (!s?.token) continue;
      const tok = String(s.token);
      nextMap.set(tok, s);
      if (!prevMap.has(tok)) {
        writes.push(saveToSupabase(`session:${tok}`, s));
      }
    }
    for (const oldTok of prevMap.keys()) {
      if (!nextMap.has(oldTok)) {
        writes.push(deleteFromSupabase(`session:${oldTok}`));
      }
    }
    sessionsMapCache = nextMap;
    scheduleSessionsSnapshot();
    await Promise.allSettled(writes);
  });
}

async function _legacyWriteSessionsUnused(sessions: any[]) {
  // O(1) single-session upsert

  const supPromise = saveToSupabase("sessions", sessions).then((ok) => {
    if (ok) console.log("Database: Saved sessions to primary Supabase.");
  });
  const gistPromise = saveSessionsToGist(sessions).then((ok) => {
    if (ok) console.log("Database: Saved sessions to secondary GitHub Gist.");
  });

  await Promise.allSettled([supPromise, gistPromise]);
}

const PBKDF2_ITERATIONS_V2 = 100_000;
const PBKDF2_ITERATIONS_LEGACY = 10_000;

function hashPassword(password: string, salt: string): string {
  const derived = crypto.pbkdf2Sync(password, salt, PBKDF2_ITERATIONS_V2, 64, "sha512").toString("hex");
  return `v2$${PBKDF2_ITERATIONS_V2}$${derived}`;
}

function verifyPassword(password: string, salt: string, storedHash: string): { valid: boolean; needsUpgrade: boolean } {
  if (typeof storedHash !== "string" || !salt) return { valid: false, needsUpgrade: false };
  if (storedHash.startsWith("v2$")) {
    const parts = storedHash.split("$");
    const iterations = parseInt(parts[1], 10);
    const expectedHex = parts[2] || "";
    if (!Number.isFinite(iterations) || iterations < PBKDF2_ITERATIONS_LEGACY || !expectedHex) {
      return { valid: false, needsUpgrade: false };
    }
    const candidateHex = crypto.pbkdf2Sync(password, salt, iterations, 64, "sha512").toString("hex");
    return { valid: timingSafeEqualStr(candidateHex, expectedHex), needsUpgrade: iterations < PBKDF2_ITERATIONS_V2 };
  }
  // Legacy 10,000-iteration raw hex hash
  const legacyHex = crypto.pbkdf2Sync(password, salt, PBKDF2_ITERATIONS_LEGACY, 64, "sha512").toString("hex");
  const valid = timingSafeEqualStr(legacyHex, storedHash);
  return { valid, needsUpgrade: valid };
}

function getEffectiveUserTier(username: string, storedTier: string | undefined): string {
  if (username.toLowerCase() === "luckywing734") {
    return "VIP";
  }
  const t = storedTier || "Standard";
  if (t === "Free") return "Standard";
  if (t === "Premium") return "Aero+";
  return t;
}

// Auth Routes
app.post("/api/auth/register", async (req, res) => {
  const { username, password, avatar } = req.body;
  if (!username || !password) {
    return res.status(400).json({ success: false, error: "Username and password are required." });
  }
  const cleanUsername = String(username).trim();
  if (cleanUsername.length < 3) {
    return res.status(400).json({ success: false, error: "Username must be at least 3 characters." });
  }

  const users = await readUsers();
  if (users.some((u) => u.username.toLowerCase() === cleanUsername.toLowerCase())) {
    return res.status(400).json({ success: false, error: "Username is already taken." });
  }

  const salt = crypto.randomBytes(16).toString("hex");
  const hash = hashPassword(password, salt);
  const newUser = {
    username: cleanUsername,
    avatar: avatar || "🎧",
    bio: "Hey there! I am using AeroMusic.",
    tier: cleanUsername.toLowerCase() === "luckywing734" ? "VIP" : "Standard",
    playlistsPublic: true,
    likedSongsPublic: true,
    playlists: [],
    likedTracks: [],
    listeningStats: {
      totalDuration: 0,
      songPlays: {},
      artistPlays: {},
      genrePlays: {}
    },
    salt,
    hash
  };

  await upsertUser(newUser);
  if (false) {
  }
  {
  }

  broadcastToAdmins({
    type: "admin_event",
    event: "user_registered",
    title: "New User Registered",
    message: `@${cleanUsername} just registered an account.`,
    user: {
      username: cleanUsername,
      avatar: newUser.avatar,
      tier: newUser.tier,
      createdAt: Date.now()
    }
  });

  res.json({ success: true, message: "User registered successfully." });
});

app.post("/api/auth/login", async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ success: false, error: "Username and password are required." });
  }
  const cleanUsername = String(username).trim();

  const sessions: any[] = [];
  const user = await getUserByUsername(cleanUsername);
  if (false) {
  }
  if (!user) {
    return res.status(401).json({ success: false, error: "Invalid username or password." });
  }

  if (user.isSuspended) {
    const reasonMsg = user.suspendedReason ? ` Reason: ${user.suspendedReason}` : "";
    return res.status(403).json({
      success: false,
      error: `Your account has been suspended by an administrator.${reasonMsg} Please contact support.`
    });
  }

  const pwCheck = verifyPassword(password, user.salt, user.hash);
  if (!pwCheck.valid) {
    return res.status(401).json({ success: false, error: "Invalid username or password." });
  }
  if (pwCheck.needsUpgrade) {
    user.hash = hashPassword(password, user.salt);
    upsertUser(user).catch((err) => console.warn("Background password hash upgrade failed:", err));
  }

  // Create a session token
  const token = crypto.randomBytes(24).toString("hex");
  sessions.push({
    token,
    username: user.username,
    createdAt: Date.now()
  });
  // O(1) single-session upsert
  upsertSession(sessions[sessions.length - 1]).catch((err) => console.warn("Background session cloud sync failed:", err));

  res.json({
    success: true,
    token,
    user: {
      username: user.username,
      avatar: user.avatar,
      bio: user.bio || "",
      tier: getEffectiveUserTier(user.username, user.tier),
      playlistsPublic: user.playlistsPublic !== false,
      likedSongsPublic: user.likedSongsPublic !== false,
      playlists: user.playlists || [],
      likedTracks: user.likedTracks || [],
      listeningStats: user.listeningStats || { totalDuration: 0, songPlays: {}, artistPlays: {}, genrePlays: {} }
    }
  });
});

app.get("/api/auth/me", async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ success: false, error: "Authorization token required." });
  }
  const token = authHeader.replace("Bearer ", "").trim();
  const sessions = await readSessions();
  const session = sessions.find((s) => s.token === token);
  if (!session) {
    return res.status(401).json({ success: false, error: "Invalid or expired session token." });
  }

  const users = await readUsers();
  const user = users.find((u) => u.username === session.username);
  if (!user) {
    return res.status(401).json({ success: false, error: "User not found." });
  }

  if (user.isSuspended) {
    return res.status(403).json({ success: false, error: "Your account has been suspended by an administrator." });
  }

  res.json({
    success: true,
    user: {
      username: user.username,
      avatar: user.avatar,
      bio: user.bio || "",
      tier: getEffectiveUserTier(user.username, user.tier),
      playlistsPublic: user.playlistsPublic !== false,
      likedSongsPublic: user.likedSongsPublic !== false,
      playlists: user.playlists || [],
      likedTracks: user.likedTracks || [],
      listeningStats: user.listeningStats || { totalDuration: 0, songPlays: {}, artistPlays: {}, genrePlays: {} }
    }
  });
});

app.post("/api/auth/update-profile", async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ success: false, error: "Authorization token required." });
  }
  const token = authHeader.replace("Bearer ", "").trim();
  const sessions = await readSessions();
  const session = sessions.find((s) => s.token === token);
  if (!session) {
    return res.status(401).json({ success: false, error: "Invalid or expired session token." });
  }

  const { avatar, bio, playlistsPublic, likedSongsPublic, playlists, mergePlaylists, deletedPlaylistIds, likedTracks, mergeLikedTracks, removedLikedTrackId, listeningStats } = req.body;

  const users = await readUsers();
  const userIndex = users.findIndex((u) => u.username === session.username);
  if (userIndex === -1) {
    return res.status(404).json({ success: false, error: "User not found." });
  }

  if (users[userIndex].isSuspended) {
    return res.status(403).json({ success: false, error: "Your account has been suspended by an administrator." });
  }

  if (avatar !== undefined) users[userIndex].avatar = avatar;
  if (bio !== undefined) users[userIndex].bio = bio;
  if (playlistsPublic !== undefined) users[userIndex].playlistsPublic = playlistsPublic;
  if (likedSongsPublic !== undefined) users[userIndex].likedSongsPublic = likedSongsPublic;
  if (playlists !== undefined || (Array.isArray(deletedPlaylistIds) && deletedPlaylistIds.length > 0)) {
    const deletedSet = new Set(
      (Array.isArray(deletedPlaylistIds) ? deletedPlaylistIds : []).map((id: any) => String(id || "")).filter(Boolean)
    );
    if (mergePlaylists === true && Array.isArray(playlists)) {
      const existing = Array.isArray(users[userIndex].playlists) ? users[userIndex].playlists : [];
      const incomingIds = new Set(playlists.map((p: any) => String(p?.id || "")).filter(Boolean));
      const preserved = existing.filter((p: any) => p?.id && !incomingIds.has(String(p.id)) && !deletedSet.has(String(p.id)));
      const filteredIncoming = playlists.filter((p: any) => !p?.id || !deletedSet.has(String(p.id)));
      users[userIndex].playlists = [...filteredIncoming, ...preserved];
    } else if (Array.isArray(playlists)) {
      users[userIndex].playlists = playlists.filter((p: any) => !p?.id || !deletedSet.has(String(p.id)));
    }
  }
  if (likedTracks !== undefined) {
    if (mergeLikedTracks === true && Array.isArray(likedTracks)) {
      const existingLikes = Array.isArray(users[userIndex].likedTracks) ? users[userIndex].likedTracks : [];
      const removedId = removedLikedTrackId ? String(removedLikedTrackId) : "";
      const byId = new Map<string, any>();
      for (const t of existingLikes) {
        if (t?.id && String(t.id) !== removedId) byId.set(String(t.id), t);
      }
      for (const t of likedTracks) {
        if (t?.id && String(t.id) !== removedId) byId.set(String(t.id), t);
      }
      users[userIndex].likedTracks = Array.from(byId.values());
    } else {
      users[userIndex].likedTracks = likedTracks;
    }
  }
  if (listeningStats !== undefined) users[userIndex].listeningStats = listeningStats;
  await upsertUser(users[userIndex]);

  {
  }

  res.json({
    success: true,
    user: {
      username: users[userIndex].username,
      avatar: users[userIndex].avatar,
      bio: users[userIndex].bio || "",
      tier: getEffectiveUserTier(users[userIndex].username, users[userIndex].tier),
      playlistsPublic: users[userIndex].playlistsPublic !== false,
      likedSongsPublic: users[userIndex].likedSongsPublic !== false,
      playlists: users[userIndex].playlists || [],
      likedTracks: users[userIndex].likedTracks || [],
      listeningStats: users[userIndex].listeningStats || { totalDuration: 0, songPlays: {}, artistPlays: {}, genrePlays: {} }
    }
  });
});

app.post("/api/auth/sync-listening-stats", async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ success: false, error: "Authorization token required." });
  }
  const token = authHeader.replace("Bearer ", "").trim();
  const sessions = await readSessions();
  const session = sessions.find((s) => s.token === token);
  if (!session) {
    return res.status(401).json({ success: false, error: "Invalid or expired session token." });
  }

  const { listeningStats } = req.body;
  if (!listeningStats) {
    return res.status(400).json({ success: false, error: "listeningStats is required." });
  }

  const users = await readUsers();
  const userIndex = users.findIndex((u) => u.username === session.username);
  if (userIndex === -1) {
    return res.status(404).json({ success: false, error: "User not found." });
  }

  const user = users[userIndex];
  if (user.isSuspended) {
    return res.status(403).json({ success: false, error: "Your account has been suspended by an administrator." });
  }
  const existing: any = user.listeningStats || { totalDuration: 0, songPlays: {}, artistPlays: {}, genrePlays: {} };
  const incoming: any = listeningStats;
  const existingResetAt = Number(existing.statsResetAt) || 0;
  const incomingResetAt = Number(incoming.statsResetAt) || 0;

  // Reject stale payloads from devices that haven't seen a newer stats reset
  if (incomingResetAt < existingResetAt) {
    return res.json({ success: true, listeningStats: existing, ignoredStale: true });
  }
  if (incomingResetAt > existingResetAt) {
    const fresh = {
      totalDuration: Number(incoming.totalDuration) || 0,
      songPlays: incoming.songPlays && typeof incoming.songPlays === "object" ? incoming.songPlays : {},
      artistPlays: incoming.artistPlays && typeof incoming.artistPlays === "object" ? incoming.artistPlays : {},
      genrePlays: incoming.genrePlays && typeof incoming.genrePlays === "object" ? incoming.genrePlays : {},
      statsResetAt: incomingResetAt,
    };
    users[userIndex].listeningStats = fresh;
    await upsertUser(users[userIndex]);
    return res.json({ success: true, listeningStats: fresh });
  }

  existing.totalDuration = Math.max(existing.totalDuration || 0, incoming.totalDuration || 0);

  if (!existing.songPlays) existing.songPlays = {};
  if (incoming.songPlays && typeof incoming.songPlays === "object") {
    for (const [id, song] of Object.entries(incoming.songPlays as any)) {
      if (!existing.songPlays[id]) {
        existing.songPlays[id] = song;
      } else {
        const existingCount = Number((existing.songPlays[id] as any).count) || 0;
        const incomingCount = Number((song as any).count) || 0;
        existing.songPlays[id].count = Math.max(existingCount, incomingCount);
      }
    }
  }

  if (!existing.artistPlays) existing.artistPlays = {};
  if (incoming.artistPlays && typeof incoming.artistPlays === "object") {
    for (const [artist, count] of Object.entries(incoming.artistPlays as any)) {
      const existingCount = Number(existing.artistPlays[artist]) || 0;
      const incomingCount = Number(count) || 0;
      existing.artistPlays[artist] = Math.max(existingCount, incomingCount);
    }
  }

  if (!existing.genrePlays) existing.genrePlays = {};
  if (incoming.genrePlays && typeof incoming.genrePlays === "object") {
    for (const [genre, count] of Object.entries(incoming.genrePlays as any)) {
      const existingCount = Number(existing.genrePlays[genre]) || 0;
      const incomingCount = Number(count) || 0;
      existing.genrePlays[genre] = Math.max(existingCount, incomingCount);
    }
  }

  users[userIndex].listeningStats = existing;
  await upsertUser(users[userIndex]);
  {
  }

  res.json({ success: true, listeningStats: existing });
});

app.post("/api/auth/reset-listening-stats", async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ success: false, error: "Authorization token required." });
  }
  const token = authHeader.replace("Bearer ", "").trim();
  const sessions = await readSessions();
  const session = sessions.find((s) => s.token === token);
  if (!session) {
    return res.status(401).json({ success: false, error: "Invalid or expired session token." });
  }
  const users = await readUsers();
  const userIndex = users.findIndex((u) => u.username === session.username);
  if (userIndex === -1) {
    return res.status(404).json({ success: false, error: "User not found." });
  }
  const resetAt = Math.max(Date.now(), Number(req.body?.statsResetAt) || 0);
  const emptyStats = { totalDuration: 0, songPlays: {}, artistPlays: {}, genrePlays: {}, statsResetAt: resetAt };
  users[userIndex].listeningStats = emptyStats;
  await upsertUser(users[userIndex]);
  res.json({ success: true, listeningStats: emptyStats });
});

// Accounts Search Endpoint
app.get("/api/users/search", async (req, res) => {
  const query = String(req.query.q || "").toLowerCase().trim();
  if (!query) {
    return res.json({ success: true, users: [] });
  }

  const users = await readUsers();
  const matches = users
    .filter((u) => u.username.toLowerCase().includes(query))
    .map((u) => ({
      username: u.username,
      avatar: u.avatar,
      tier: getEffectiveUserTier(u.username, u.tier),
      bio: u.bio || ""
    }));

  res.json({ success: true, users: matches });
});

// Public Profile Retrieval Endpoint
app.get("/api/users/profile/:username", async (req, res) => {
  const targetUsername = String(req.params.username).trim();
  const users = await readUsers();
  const user = users.find((u) => u.username.toLowerCase() === targetUsername.toLowerCase());
  
  if (!user) {
    return res.status(404).json({ success: false, error: "User profile not found." });
  }

  res.json({
    success: true,
    profile: {
      username: user.username,
      avatar: user.avatar,
      bio: user.bio || "",
      tier: getEffectiveUserTier(user.username, user.tier),
      playlistsPublic: user.playlistsPublic !== false,
      likedSongsPublic: user.likedSongsPublic !== false,
      playlists: user.playlistsPublic !== false ? (user.playlists || []) : [],
      likedTracks: user.likedSongsPublic !== false ? (user.likedTracks || []) : []
    }
  });
});

// Admin Console Endpoints
const ADMIN_SESSION_TTL_MS = 24 * 3600_000;
const adminSessions: { token: string; createdAt: number }[] = [];
let adminSessionsLoaded = false;

async function ensureAdminSessionsLoaded() {
  if (adminSessionsLoaded) return;
  adminSessionsLoaded = true;
  try {
    const saved = await fetchFromSupabase("admin:sessions");
    if (Array.isArray(saved)) {
      const now = Date.now();
      for (const s of saved) {
        if (s?.token && typeof s.createdAt === "number" && now - s.createdAt < ADMIN_SESSION_TTL_MS) {
          if (!adminSessions.some((x) => x.token === s.token)) adminSessions.push(s);
        }
      }
    }
  } catch {}
}

function persistAdminSessions() {
  saveToSupabase("admin:sessions", adminSessions).catch(() => {});
}

const adminAuditLog: { id: string; timestamp: string; action: string; target: string; details: string }[] = [];
let adminAuditLoaded = false;

async function ensureAdminAuditLoaded() {
  if (adminAuditLoaded) return;
  adminAuditLoaded = true;
  try {
    const saved = await fetchFromSupabase("admin:audit_log");
    if (Array.isArray(saved)) {
      for (const item of saved.slice(0, 200)) adminAuditLog.push(item);
    }
  } catch {}
}

async function recordAdminAudit(action: string, target: string, details = "") {
  await ensureAdminAuditLoaded();
  adminAuditLog.unshift({
    id: crypto.randomBytes(6).toString("hex"),
    timestamp: new Date().toISOString(),
    action,
    target,
    details: String(details || "").slice(0, 240),
  });
  if (adminAuditLog.length > 200) adminAuditLog.length = 200;
  saveToSupabase("admin:audit_log", adminAuditLog).catch(() => {});
}

function pruneExpiredAdminSessions(now = Date.now()) {
  let removed = false;
  for (let i = adminSessions.length - 1; i >= 0; i--) {
    if (now - adminSessions[i].createdAt >= ADMIN_SESSION_TTL_MS) {
      adminSessions.splice(i, 1);
      removed = true;
    }
  }
  if (removed) persistAdminSessions();
}

app.post("/api/admin/login", async (req, res) => {
  await ensureAdminSessionsLoaded();
  const { password } = req.body || {};
  const adminPass = (process.env.ADMIN_PASSWORD || "").trim();
  if (!adminPass) {
    console.warn("[Admin] ADMIN_PASSWORD is not configured; refusing admin login.");
    return res.status(503).json({ success: false, error: "Admin console is disabled until ADMIN_PASSWORD is configured." });
  }
  if (typeof password === "string" && timingSafeEqualStr(password, adminPass)) {
    const now = Date.now();
    pruneExpiredAdminSessions(now);
    const token = crypto.randomBytes(24).toString("hex");
    adminSessions.push({ token, createdAt: now });
    persistAdminSessions();
    recordAdminAudit("ADMIN_LOGIN", "admin", "Signed into Admin Console").catch(() => {});
    return res.json({ success: true, token });
  }
  return res.status(401).json({ success: false, error: "Invalid admin console password." });
});

async function validateAdminToken(req: any, res: any, next: any) {
  await ensureAdminSessionsLoaded();
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ success: false, error: "Authorization required." });
  }
  const token = authHeader.replace("Bearer ", "").trim();
  const now = Date.now();
  pruneExpiredAdminSessions(now);
  const session = adminSessions.find((s) => timingSafeEqualStr(s.token, token));
  if (!session) {
    return res.status(401).json({ success: false, error: "Invalid or expired admin session." });
  }
  next();
}

app.get("/api/admin/stats", validateAdminToken, async (req, res) => {
  const users = await readUsers();
  const total = users.length;
  const standard = users.filter((u) => getEffectiveUserTier(u.username, u.tier) === "Standard").length;
  const aeroPlus = users.filter((u) => getEffectiveUserTier(u.username, u.tier) === "Aero+").length;
  const vip = users.filter((u) => getEffectiveUserTier(u.username, u.tier) === "VIP").length;
  const suspended = users.filter((u) => !!u.isSuspended).length;

  res.json({
    success: true,
    stats: {
      total,
      standard,
      aeroPlus,
      vip,
      suspended
    }
  });
});

app.get("/api/admin/users", validateAdminToken, async (req, res) => {
  const users = await readUsers();
  const list = users.map((u) => ({
    username: u.username,
    avatar: u.avatar,
    bio: u.bio || "",
    tier: getEffectiveUserTier(u.username, u.tier),
    playlistsCount: (u.playlists || []).length,
    likedCount: (u.likedTracks || []).length,
    isSuspended: !!u.isSuspended,
    suspendedReason: u.suspendedReason || "",
    suspendedAt: u.suspendedAt,
    passwordResetAt: u.passwordResetAt
  }));
  res.json({ success: true, users: list });
});

app.post("/api/admin/update-tier", validateAdminToken, async (req, res) => {
  const { username, tier } = req.body;
  if (!username || !tier) {
    return res.status(400).json({ success: false, error: "Username and tier are required." });
  }

  const allowedTiers = ["Standard", "Aero+", "VIP"];
  if (!allowedTiers.includes(tier)) {
    return res.status(400).json({ success: false, error: "Invalid tier designation." });
  }

  const users = await readUsers();
  const userIndex = users.findIndex((u) => u.username.toLowerCase() === username.toLowerCase());
  if (userIndex === -1) {
    return res.status(404).json({ success: false, error: "User not found." });
  }

  users[userIndex].tier = tier;
  await upsertUser(users[userIndex]);
  {
  }

  recordAdminAudit("UPDATE_TIER", username, `Changed tier to ${tier}`).catch(() => {});
  res.json({ success: true, message: `Successfully updated ${username} to ${tier}.` });
});

// Admin: Reset a user's AeroWrapped stats (uses statsResetAt so stale caches wipe automatically)
app.post("/api/admin/reset-user-stats", validateAdminToken, async (req, res) => {
  const { username } = req.body || {};
  if (!username) {
    return res.status(400).json({ success: false, error: "Username is required." });
  }
  const users = await readUsers();
  const userIndex = users.findIndex((u) => u.username.toLowerCase() === String(username).toLowerCase());
  if (userIndex === -1) {
    return res.status(404).json({ success: false, error: "User not found." });
  }
  const resetAt = Date.now();
  users[userIndex].listeningStats = {
    totalDuration: 0,
    songPlays: {},
    artistPlays: {},
    genrePlays: {},
    statsResetAt: resetAt,
  };
  await upsertUser(users[userIndex]);
  await recordAdminAudit("RESET_STATS", users[userIndex].username, `Cleared AeroWrapped stats (statsResetAt=${resetAt})`);
  res.json({ success: true, message: `Cleared AeroWrapped stats for ${users[userIndex].username}.`, statsResetAt: resetAt });
});

// Admin: System Health & WebSocket Stats
app.get("/api/admin/health", validateAdminToken, (req, res) => {
  const mem = process.memoryUsage();
  const activeSockets = wssInstance ? wssInstance.clients.size : 0;
  let activeRoomsCount = 0;
  let roomListenersCount = 0;
  try {
    activeRoomsCount = rooms.size;
    for (const r of rooms.values()) roomListenersCount += r.members.length;
  } catch {}
  res.json({
    success: true,
    health: {
      uptimeSeconds: Math.floor(process.uptime()),
      rssMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
      heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
      nodeVersion: process.version,
      activeWebSockets: activeSockets,
      activeRooms: activeRoomsCount,
      roomListeners: roomListenersCount,
      activeAdminSessions: adminSessions.length,
    },
  });
});

// Admin: Audit Log
app.get("/api/admin/audit-log", validateAdminToken, async (req, res) => {
  await ensureAdminAuditLoaded();
  res.json({ success: true, entries: adminAuditLog.slice(0, 200) });
});

// Admin: Revoke all active admin sessions
app.post("/api/admin/revoke-sessions", validateAdminToken, async (req, res) => {
  const count = adminSessions.length;
  adminSessions.length = 0;
  persistAdminSessions();
  await recordAdminAudit("REVOKE_ADMIN_SESSIONS", "all", `Revoked ${count} active admin session(s)`);
  res.json({ success: true, revoked: count });
});

// Admin Moderation: Suspend / Unsuspend User
app.post("/api/admin/suspend-user", validateAdminToken, async (req, res) => {
  const { username, suspend, reason } = req.body;
  if (!username) {
    return res.status(400).json({ success: false, error: "Username is required." });
  }

  const users = await readUsers();
  const userIndex = users.findIndex((u) => u.username.toLowerCase() === username.toLowerCase());
  if (userIndex === -1) {
    return res.status(404).json({ success: false, error: "User not found." });
  }

  const isSuspend = suspend !== false;
  users[userIndex].isSuspended = isSuspend;
  if (isSuspend) {
    users[userIndex].suspendedAt = Date.now();
    users[userIndex].suspendedReason = reason ? String(reason).trim() : "";
    await upsertUser(users[userIndex]);
    // Immediately invalidate all active sessions for this user
    try {
      const sessions = await readSessions();
      const filteredSessions = sessions.filter(
        (s) => s.username.toLowerCase() !== username.toLowerCase()
      );
      await writeSessions(filteredSessions);
    } catch (err) {
      console.warn("Failed to invalidate sessions for suspended user:", err);
    }
  } else {
    delete users[userIndex].suspendedAt;
    delete users[userIndex].suspendedReason;
    await upsertUser(users[userIndex]);
  }

  {
  }

  recordAdminAudit(isSuspend ? "SUSPEND_USER" : "UNSUSPEND_USER", username, isSuspend ? (reason || "No reason provided") : "Restored access").catch(() => {});
  res.json({
    success: true,
    message: isSuspend
      ? `User '${username}' has been suspended.`
      : `User '${username}' has been unsuspended.`,
    user: {
      username: users[userIndex].username,
      isSuspended: users[userIndex].isSuspended,
      suspendedReason: users[userIndex].suspendedReason,
      suspendedAt: users[userIndex].suspendedAt
    }
  });
});

// Admin Moderation: Reset User Password
app.post("/api/admin/reset-password", validateAdminToken, async (req, res) => {
  const { username, newPassword } = req.body;
  if (!username) {
    return res.status(400).json({ success: false, error: "Username is required." });
  }

  const users = await readUsers();
  const userIndex = users.findIndex((u) => u.username.toLowerCase() === username.toLowerCase());
  if (userIndex === -1) {
    return res.status(404).json({ success: false, error: "User not found." });
  }

  let finalPassword = newPassword && typeof newPassword === "string" ? newPassword.trim() : "";
  if (!finalPassword) {
    finalPassword = "Aero" + crypto.randomBytes(3).toString("hex").toUpperCase();
  }

  if (finalPassword.length < 4) {
    return res.status(400).json({ success: false, error: "Password must be at least 4 characters." });
  }

  const salt = crypto.randomBytes(16).toString("hex");
  const hash = hashPassword(finalPassword, salt);

  users[userIndex].salt = salt;
  users[userIndex].hash = hash;
  users[userIndex].passwordResetAt = Date.now();
  await upsertUser(users[userIndex]);

  // Invalidate all existing sessions for this user so they must log in with the new password
  try {
    const sessions = await readSessions();
    const filteredSessions = sessions.filter(
      (s) => s.username.toLowerCase() !== username.toLowerCase()
    );
    await writeSessions(filteredSessions);
  } catch (err) {
    console.warn("Failed to invalidate sessions on password reset:", err);
  }

  {
  }

  recordAdminAudit("RESET_PASSWORD", username, "Admin reset user password").catch(() => {});
  res.json({
    success: true,
    message: `Password for '${username}' was reset successfully.`,
    newPassword: finalPassword
  });
});

// Admin Moderation: Delete User Account
app.post("/api/admin/delete-user", validateAdminToken, async (req, res) => {
  const { username } = req.body;
  if (!username) {
    return res.status(400).json({ success: false, error: "Username is required." });
  }

  const users = await readUsers();
  const userIndex = users.findIndex((u) => u.username.toLowerCase() === username.toLowerCase());
  if (userIndex === -1) {
    return res.status(404).json({ success: false, error: "User not found." });
  }

  // Remove the user from users list
  users.splice(userIndex, 1);
  await writeUsers(users);
  {
  }

  // Invalidate all active sessions for this user
  try {
    const sessions = await readSessions();
    const filteredSessions = sessions.filter(
      (s) => s.username.toLowerCase() !== username.toLowerCase()
    );
    await writeSessions(filteredSessions);
  } catch (err) {
    console.warn("Failed to invalidate sessions on user deletion:", err);
  }

  recordAdminAudit("DELETE_USER", username, "Permanently deleted account").catch(() => {});
  res.json({
    success: true,
    message: `User '${username}' and all associated sessions have been permanently deleted.`
  });
});

// Support Complaint Box Endpoints
app.post("/api/support/ticket", async (req, res) => {
  const { title, description } = req.body;
  if (!title || !description) {
    return res.status(400).json({ success: false, error: "Title and description are required." });
  }

  let username = "Guest";
  const authHeader = req.headers.authorization;
  if (authHeader) {
    const token = authHeader.replace("Bearer ", "").trim();
    const sessions = await readSessions();
    const session = sessions.find((s) => s.token === token);
    if (session) {
      username = session.username;
    }
  }

  const tickets = await readTickets();
  const newTicket = {
    id: "ticket-" + crypto.randomBytes(8).toString("hex"),
    username,
    title: String(title).trim(),
    description: String(description).trim(),
    createdAt: Date.now(),
    status: "Open"
  };

  await upsertTicket(newTicket);
  if (false) { tickets.push(newTicket); }
  await writeTickets(tickets);

  broadcastToAdmins({
    type: "admin_event",
    event: "ticket_created",
    title: "New Support Ticket",
    message: `${username}: ${newTicket.title}`,
    ticket: newTicket
  });

  res.json({ success: true, message: "Complaint submitted successfully.", ticket: newTicket, ticketId: newTicket.id });
});

// Endpoint for users to retrieve their submitted complaints and admin replies
app.get("/api/support/my-tickets", async (req, res) => {
  let username = "";
  const authHeader = req.headers.authorization;
  if (authHeader) {
    const token = authHeader.replace("Bearer ", "").trim();
    const sessions = await readSessions();
    const session = sessions.find((s) => s.token === token);
    if (session) {
      username = session.username;
    }
  }

  const queryUsername = ""; // Username lookup requires authenticated Bearer session token
  if (!username && queryUsername) {
    username = queryUsername;
  }

  const idsParam = (req.query.ids as string || "").trim();
  const requestedIds = idsParam ? idsParam.split(",").map((s) => s.trim()).filter(Boolean) : [];

  const allTickets = await readTickets();
  const userTickets = allTickets.filter((t) => {
    if (username && t.username && t.username.toLowerCase() === username.toLowerCase()) {
      return true;
    }
    if (requestedIds.length > 0 && requestedIds.includes(t.id)) {
      return true;
    }
    return false;
  }).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  res.json({ success: true, tickets: userTickets });
});

app.get("/api/admin/tickets", validateAdminToken, async (req, res) => {
  const tickets = await readTickets();
  res.json({ success: true, tickets });
});

app.post("/api/admin/tickets/reply", validateAdminToken, async (req, res) => {
  const { ticketId, reply, resolve } = req.body;
  if (!ticketId || !reply || typeof reply !== "string" || !reply.trim()) {
    return res.status(400).json({ success: false, error: "Ticket ID and reply message are required." });
  }

  const tickets = await readTickets();
  const index = tickets.findIndex((t) => t.id === ticketId);
  if (index === -1) {
    return res.status(404).json({ success: false, error: "Ticket not found." });
  }

  tickets[index].adminReply = reply.trim();
  tickets[index].repliedAt = Date.now();
  if (resolve) {
    tickets[index].status = "Resolved";
    tickets[index].resolvedAt = Date.now();
  }

  await writeTickets(tickets);
  broadcastToAdmins({
    type: "admin_event",
    event: "ticket_updated",
    ticketId,
    ticket: tickets[index]
  });
  res.json({ success: true, message: "Reply sent to user.", ticket: tickets[index] });
});

app.post("/api/admin/tickets/resolve", validateAdminToken, async (req, res) => {
  const { ticketId } = req.body;
  if (!ticketId) {
    return res.status(400).json({ success: false, error: "Ticket ID is required." });
  }

  const tickets = await readTickets();
  const index = tickets.findIndex((t) => t.id === ticketId);
  if (index === -1) {
    return res.status(404).json({ success: false, error: "Ticket not found." });
  }

  tickets[index].status = "Resolved";
  tickets[index].resolvedAt = Date.now();
  await writeTickets(tickets);

  broadcastToAdmins({
    type: "admin_event",
    event: "ticket_updated",
    ticketId,
    ticket: tickets[index]
  });

  res.json({ success: true, message: "Ticket resolved successfully." });
});

app.post("/api/admin/tickets/reopen", validateAdminToken, async (req, res) => {
  const { ticketId } = req.body;
  if (!ticketId) {
    return res.status(400).json({ success: false, error: "Ticket ID is required." });
  }

  const tickets = await readTickets();
  const index = tickets.findIndex((t) => t.id === ticketId);
  if (index === -1) {
    return res.status(404).json({ success: false, error: "Ticket not found." });
  }

  tickets[index].status = "Open";
  delete tickets[index].resolvedAt;
  await writeTickets(tickets);

  broadcastToAdmins({
    type: "admin_event",
    event: "ticket_updated",
    ticketId,
    ticket: tickets[index]
  });

  res.json({ success: true, message: "Ticket reopened successfully." });
});

app.post("/api/admin/tickets/delete", validateAdminToken, async (req, res) => {
  const { ticketId } = req.body;
  if (!ticketId) {
    return res.status(400).json({ success: false, error: "Ticket ID is required." });
  }

  const tickets = await readTickets();
  const index = tickets.findIndex((t) => t.id === ticketId);
  if (index === -1) {
    return res.status(404).json({ success: false, error: "Ticket not found." });
  }

  tickets.splice(index, 1);
  await writeTickets(tickets);

  broadcastToAdmins({
    type: "admin_event",
    event: "ticket_updated",
    ticketId,
    deleted: true
  });

  res.json({ success: true, message: "Ticket permanently deleted." });
});

// System Announcements Endpoints
app.get("/api/announcements/active", async (req, res) => {
  const announcements = await readAnnouncements();
  const activeAnnouncement = announcements.find((a) => a.active === true) || null;
  res.json({ success: true, announcement: activeAnnouncement });
});

app.get("/api/admin/announcements", validateAdminToken, async (req, res) => {
  const announcements = await readAnnouncements();
  res.json({ success: true, announcements });
});

app.post("/api/admin/announcement", validateAdminToken, async (req, res) => {
  const { title, message, type, actionUrl, actionLabel } = req.body;
  if (!title || !message) {
    return res.status(400).json({ success: false, error: "Title and message are required." });
  }

  const announcements = await readAnnouncements();
  announcements.forEach((a) => {
    a.active = false;
  });

  const newAnnouncement = {
    id: "ann-" + crypto.randomBytes(8).toString("hex"),
    title: String(title).trim(),
    message: String(message).trim(),
    type: (["info", "warning", "update", "alert"].includes(type) ? type : "info") as "info" | "warning" | "update" | "alert",
    actionUrl: actionUrl ? String(actionUrl).trim() : undefined,
    actionLabel: actionLabel ? String(actionLabel).trim() : undefined,
    createdAt: Date.now(),
    active: true
  };

  announcements.unshift(newAnnouncement);
  await writeAnnouncements(announcements);

  broadcastToAllClients({
    type: "system_announcement",
    announcement: newAnnouncement
  });

  broadcastToAdmins({
    type: "admin_event",
    event: "announcement_published",
    announcement: newAnnouncement
  });

  res.json({ success: true, message: "Announcement published successfully.", announcement: newAnnouncement });
});

app.post("/api/admin/announcement/clear", validateAdminToken, async (req, res) => {
  const announcements = await readAnnouncements();
  announcements.forEach((a) => {
    a.active = false;
  });
  await writeAnnouncements(announcements);

  broadcastToAllClients({
    type: "system_announcement_cleared"
  });

  broadcastToAdmins({
    type: "admin_event",
    event: "announcement_cleared"
  });

  res.json({ success: true, message: "Active announcement retracted." });
});



// 5b. Get Artist Profile (YouTube Music catalog resolver)
app.post("/api/artist/profile", async (req, res) => {
  const { artistName } = req.body;
  if (!artistName || typeof artistName !== "string" || artistName.trim() === "") {
    return res.status(400).json({ error: "Artist name is required" });
  }

  const rawClean = artistName.trim();
  const cleanArtist = getPrimaryArtist(rawClean) || rawClean;
  console.log(`[ArtistProfile] Resolving YouTube Music profile for: "${cleanArtist}"`);

  try {
    const profile = await ytMusicGetArtistProfile(cleanArtist);
    const artistThumb = (profile.albums.length > 0 && profile.albums[0].thumbnail)
      ? profile.albums[0].thumbnail
      : (profile.topSongs.length > 0 ? profile.topSongs[0].thumbnail : "");

    return res.json({
      success: true,
      artistName: profile.artistName,
      artistImageUrl: artistThumb,
      popularTracks: profile.topSongs,
      albums: profile.albums
    });
  } catch (err: any) {
    console.error("[ArtistProfile] Failed to fetch artist profile:", err.message || err);
    return res.status(500).json({ error: "Failed to resolve artist profile" });
  }
});

// 5c. Get Album Tracks (YouTube Music comprehensive album tracks resolver)
app.post("/api/album/tracks", async (req, res) => {
  const { albumName, artistName, albumId } = req.body;
  if (!albumName) {
    return res.status(400).json({ error: "Album name is required" });
  }

  const cleanAlbum = albumName.trim();
  const cleanArtist = (artistName || "").trim();
  console.log(`[AlbumTracks] Resolving YouTube Music Album Tracks for: "${cleanArtist} - ${cleanAlbum}"`);

  try {
    const tracks = await ytMusicGetAlbumTracks(cleanAlbum, cleanArtist, albumId);
    const albumThumb = (tracks.length > 0 && tracks[0].thumbnail) ? tracks[0].thumbnail : "";
    return res.json({
      success: true,
      tracks,
      albumTitle: cleanAlbum,
      albumName: cleanAlbum,
      artist: cleanArtist || (tracks[0]?.artist || "Various Artists"),
      artistName: cleanArtist || (tracks[0]?.artist || "Various Artists"),
      thumbnail: albumThumb
    });
  } catch (err: any) {
    console.error("[AlbumTracks] Failed to resolve album tracks:", err.message || err);
    return res.status(500).json({ error: "Failed to resolve album tracks" });
  }
});


interface RoomMember {
  id: string;
  username: string;
  avatar: string;
  ws: WebSocket;
  isHost: boolean;
}

interface ChatMsg {
  id: string;
  username: string;
  avatar: string;
  text: string;
  timestamp: string;
}

interface RoomState {
  roomId: string;
  currentTrack: any | null;
  isPlaying: boolean;
  progressSeconds: number;
  lastUpdated: number; // timestamp
  members: RoomMember[];
  chatHistory: ChatMsg[];
  hostUsername?: string | null;
}

const rooms = new Map<string, RoomState>();

// Broadcast helper
function broadcastToRoom(roomId: string, message: any, excludeWs?: WebSocket) {
  const room = rooms.get(roomId);
  if (!room) return;
  const payload = JSON.stringify(message);
  for (const member of room.members) {
    if (excludeWs && member.ws === excludeWs) continue;
    try {
      if (member.ws.readyState === 1) { // WebSocket.OPEN
        member.ws.send(payload);
      }
    } catch (e) {
      console.error(`Error broadcasting to ${member.username}:`, e);
    }
  }
}

// Clean up user sessions
function removeUserFromAllRooms(ws: WebSocket) {
  for (const [roomId, room] of rooms.entries()) {
    const idx = room.members.findIndex((m) => m.ws === ws);
    if (idx !== -1) {
      const removedUser = room.members[idx];
      room.members.splice(idx, 1);
      console.log(`WebSocket: User ${removedUser.username} left room ${roomId}`);

      if (room.members.length === 0) {
        rooms.delete(roomId);
        console.log(`WebSocket: Room ${roomId} is now empty and deleted.`);
      } else {
        // Promote new host if the previous host left
        if (removedUser.isHost || !room.members.some((m) => m.isHost)) {
          room.members[0].isHost = true;
          room.hostUsername = (room.members[0] as any).verifiedUsername || null;
        }
        // Broadcast membership list update
        // Broadcast message
        broadcastToRoom(roomId, {
          type: "user_left",
          username: removedUser.username,
          members: room.members.map((m) => ({ id: m.id, username: m.username, avatar: m.avatar, isHost: !!m.isHost, verified: !!(m as any).verifiedUsername })),
        });

        // Add System message
        const systemMsg: ChatMsg = {
          id: `sys-${Date.now()}`,
          username: "System",
          avatar: "🤖",
          text: `${removedUser.username} left the room.`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        };
        room.chatHistory.push(systemMsg);
        // Broadcast message
        broadcastToRoom(roomId, {
          type: "chat_message",
          message: systemMsg,
        });
      }
    }
  }
}

// ----------------------------------------------------
// DEV/PRODUCTION VITE MIDDLEWARE & HTTP SERVER SETUP
// ----------------------------------------------------
async function startServer() {
  const server = createHttpServer(app);

  // Initialize WebSocket Server on top of the same HTTP server
  const wss = new WebSocketServer({ server });
  wssInstance = wss;

  // ── AeroConnect (Spotify Connect-style multi-device presence & handoff) ──
  interface ConnectedDevice {
    deviceId: string;
    deviceName: string;
    platform: string;
    username: string;
    ws: WebSocket;
    track: any | null;
    isPlaying: boolean;
    progressSeconds: number;
    durationSeconds: number;
    volume: number;
    lastSeen: number;
  }
  const userDevices = new Map<string, Map<string, ConnectedDevice>>();

  const broadcastConnectDevices = (usernameKey: string) => {
    const map = userDevices.get(usernameKey);
    if (!map) return;
    const list = Array.from(map.values()).map((d) => ({
      deviceId: d.deviceId,
      deviceName: d.deviceName,
      platform: d.platform,
      track: d.track,
      isPlaying: d.isPlaying,
      progressSeconds: d.progressSeconds,
      durationSeconds: d.durationSeconds,
      volume: d.volume,
      lastSeen: d.lastSeen,
    }));
    const payload = JSON.stringify({ type: "connect_devices", devices: list });
    for (const d of map.values()) {
      if (d.ws.readyState === WebSocket.OPEN) {
        try { d.ws.send(payload); } catch {}
      }
    }
  };

  const removeConnectedDevice = (usernameKey: string | null, deviceId: string | null) => {
    if (!usernameKey || !deviceId) return;
    const map = userDevices.get(usernameKey);
    if (!map) return;
    map.delete(deviceId);
    if (map.size === 0) {
      userDevices.delete(usernameKey);
    } else {
      broadcastConnectDevices(usernameKey);
    }
  };

  // Ping/pong keepalive - check every 30 seconds (standard ws isAlive pattern)
  const keepAliveInterval = setInterval(() => {
    wss.clients.forEach((client: any) => {
      if (client.isAlive === false) {
        return client.terminate();
      }
      client.isAlive = false;
      if (client.readyState === WebSocket.OPEN) {
        client.ping();
      }
    });
  }, 30000);

  wss.on("connection", (ws: WebSocket) => {
    const userId = Math.random().toString(36).substring(2, 9);
    let currentRoomId: string | null = null;
    let clientUsername = "Anonymous";
    let connectUsernameKey: string | null = null;
    let connectDeviceId: string | null = null;
    let lastChatAt = 0;

    (ws as any).isAlive = true;
    ws.on("pong", () => {
      (ws as any).isAlive = true;
    });

    ws.on("message", async (rawMessage) => {
      try {
        const data = JSON.parse(rawMessage.toString());
        switch (data.type) {
          case "admin_subscribe": {
            const { token } = data;
            const now = Date.now();
  const session = adminSessions.find((s) => s.token === token && now - s.createdAt < 24 * 3600_000);
            if (session) {
              adminClients.add(ws);
              ws.send(JSON.stringify({ type: "admin_subscribed", success: true }));
              console.log("WebSocket: Admin console subscribed to real-time alerts.");
            } else {
              ws.send(JSON.stringify({ type: "admin_subscribed", success: false, error: "Invalid admin token" }));
            }
            break;
          }

          case "client_subscribe": {
            ws.send(JSON.stringify({ type: "client_subscribed", success: true }));
            break;
          }

          case "join": {
            const { roomId: rawRoomId, username, avatar, token } = data;
            const roomId = String(rawRoomId || "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 32);
            if (!roomId || roomId.length < 3) {
              ws.send(JSON.stringify({ type: "room_error", message: "Invalid room code. Use letters, numbers, and hyphens only." }));
              return;
            }
            const existingRoom = rooms.get(roomId);
            if (existingRoom && existingRoom.members.length >= 50 && !existingRoom.members.some((m) => m.ws === ws)) {
              ws.send(JSON.stringify({ type: "room_error", message: "This room is full (max 50 listeners)." }));
              return;
            }
            currentRoomId = roomId;
            clientUsername = String(username || `User ${userId}`).trim().slice(0, 24) || `User ${userId}`;
            const rawAvatar = typeof avatar === "string" ? avatar : "🎵";
            const cleanAvatar = rawAvatar.startsWith("data:image/") && rawAvatar.length < 200_000
              ? rawAvatar
              : (rawAvatar.trim().slice(0, 8) || "🎵");

            let room = rooms.get(roomId);
            let verifiedUsername: string | null = null;
            if (token) {
              const sessions = await readSessions();
              const session = sessions.find((s) => s.token === token);
              if (session) {
                verifiedUsername = session.username;
                clientUsername = session.username;
              }
            }

            if (!room) {
              room = {
                roomId,
                currentTrack: null,
                isPlaying: false,
                progressSeconds: 0,
                lastUpdated: Date.now(),
                members: [],
                chatHistory: [],
                hostUsername: verifiedUsername,
              };
              rooms.set(roomId, room);
            }

            // Guard duplicates
            if (!room.members.some((m) => m.ws === ws)) {
              const isHost = room.members.length === 0;
              room.members.push({
                id: userId,
                username: clientUsername,
                avatar: cleanAvatar,
                ws,
                isHost,
                verifiedUsername,
              } as any);
            }
            // cleaned up
            if (false) {
              // First member to join is the host
              const isHost = room.members.length === 0;
              room.members.push({
                id: userId,
                username: clientUsername,
                avatar: cleanAvatar,
                ws,
                isHost,
              });
            }

            console.log(`WebSocket: ${clientUsername} joined room ${roomId}`);

            // Send back current room state
            ws.send(
              JSON.stringify({
                type: "room_state",
                roomId,
                currentTrack: room.currentTrack,
                isPlaying: room.isPlaying,
                progressSeconds: room.progressSeconds,
                lastUpdated: room.lastUpdated,
                chatHistory: room.chatHistory,
                members: room.members.map((m) => ({ id: m.id, username: m.username, avatar: m.avatar, isHost: !!m.isHost, verified: !!(m as any).verifiedUsername })),
                yourId: userId,
                hostUsername: room.hostUsername,
              })
            );

            // Broadcast joined message
            broadcastToRoom(
              roomId,
              {
                type: "user_joined",
                username: clientUsername,
                avatar: cleanAvatar,
                members: room.members.map((m) => ({ id: m.id, username: m.username, avatar: m.avatar, isHost: !!m.isHost, verified: !!(m as any).verifiedUsername })),
              },
              ws
            );

            // Add system join message to history
            const systemMsg: ChatMsg = {
              id: `sys-${Date.now()}`,
              username: "System",
              avatar: "🤖",
              text: `${clientUsername} joined the room! Enjoy the music together.`,
              timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            };
            room.chatHistory.push(systemMsg);
            // Broadcast message
        broadcastToRoom(roomId, {
              type: "chat_message",
              message: systemMsg,
            });
            break;
          }

          case "playback_change": {
            if (!currentRoomId) return;
            const room = rooms.get(currentRoomId);
            if (!room) return;

            const { track, isPlaying, progressSeconds, token } = data;

            // Authentication & Authorization check
            if (room.hostUsername) {
              const sessions = await readSessions();
              const session = sessions.find((s) => s.token === token);
              if (!session || session.username !== room.hostUsername) {
                console.warn(`Unauthorized playback change attempt by token ${token} in room ${currentRoomId} (expected host: ${room.hostUsername})`);
                return; // Ignore unauthorized sync events
              }
            } else {
              // Backward compatibility: check if this user is the first member (host)
              const firstMember = room.members[0];
              if (firstMember && firstMember.ws !== ws) {
                console.warn(`Unauthorized playback change attempt by non-host user in room ${currentRoomId}`);
                return;
              }
            }
            
            // Check if track is actually changing to add a pleasant log
            const isTrackChange = track && (!room.currentTrack || room.currentTrack.id !== track.id);
            
            room.currentTrack = track;
            room.isPlaying = isPlaying;
            room.progressSeconds = progressSeconds || 0;
            room.lastUpdated = Date.now();

            // Broadcast sync event to all other members in the room
            broadcastToRoom(
              currentRoomId,
              {
                type: "playback_sync",
                track,
                isPlaying,
                progressSeconds: room.progressSeconds,
                lastUpdated: room.lastUpdated,
                sender: clientUsername,
              },
              ws
            );

            if (isTrackChange) {
              const trackMsg: ChatMsg = {
                id: `sys-track-${Date.now()}`,
                username: "System",
                avatar: "📻",
                text: `${clientUsername} put on "${track.title}" by ${track.artist}.`,
                timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
              };
              room.chatHistory.push(trackMsg);
              broadcastToRoom(currentRoomId, {
                type: "chat_message",
                message: trackMsg,
              });
            }
            break;
          }

          case "chat": {
            if (!currentRoomId) return;
            const room = rooms.get(currentRoomId);
            if (!room) return;

            const nowChat = Date.now();
            if (nowChat - lastChatAt < 500) return;
            lastChatAt = nowChat;
            const cleanText = typeof data.text === "string" ? data.text.trim().slice(0, 500) : "";
            if (!cleanText) return;
            const { avatar } = data;
            const chatMsg: ChatMsg = {
              id: `msg-${Date.now()}-${userId}`,
              username: clientUsername,
              avatar: avatar || "🎵",
              text: cleanText,
              timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            };
            // cleaned up
            if (false) {
            const chatMsg: ChatMsg = {
              id: `msg-${Date.now()}-${userId}`,
              username: clientUsername,
              avatar: avatar || "🎵",
              text: "",
              timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            };

            }
            room.chatHistory.push(chatMsg);
            if (room.chatHistory.length > 60) {
              room.chatHistory.shift();
            }

            broadcastToRoom(currentRoomId, {
              type: "chat_message",
              message: chatMsg,
            });
            break;
          }

          case "leave": {
            removeUserFromAllRooms(ws);
            currentRoomId = null;
            break;
          }

          case "request_sync": {
            if (!currentRoomId) return;
            const room = rooms.get(currentRoomId);
            if (!room) return;

            ws.send(
              JSON.stringify({
                type: "playback_sync",
                track: room.currentTrack,
                isPlaying: room.isPlaying,
                progressSeconds: room.progressSeconds,
                lastUpdated: room.lastUpdated,
                sender: "System",
              })
            );
            break;
          }

          case "connect_register": {
            const rawUser = String(data.username || "").trim();
            const rawDevId = String(data.deviceId || "").trim();
            if (!rawUser || !rawDevId) break;
            const userKey = rawUser.toLowerCase();
            // Require a valid session token if one exists for the user
            if (data.token) {
              const sessions = await readSessions();
              const valid = sessions.find((sess) => sess.token === data.token && sess.username.toLowerCase() === userKey);
              if (!valid) {
                ws.send(JSON.stringify({ type: "connect_error", error: "Invalid session token." }));
                break;
              }
            }
            if (connectUsernameKey && connectDeviceId && (connectUsernameKey !== userKey || connectDeviceId !== rawDevId)) {
              removeConnectedDevice(connectUsernameKey, connectDeviceId);
            }
            connectUsernameKey = userKey;
            connectDeviceId = rawDevId;
            if (!userDevices.has(userKey)) userDevices.set(userKey, new Map());
            userDevices.get(userKey)!.set(rawDevId, {
              deviceId: rawDevId,
              deviceName: String(data.deviceName || "AeroMusic Device").slice(0, 60),
              platform: String(data.platform || "web").slice(0, 20),
              username: rawUser,
              ws,
              track: data.track || null,
              isPlaying: Boolean(data.isPlaying),
              progressSeconds: Number(data.progressSeconds) || 0,
              durationSeconds: Number(data.durationSeconds) || 0,
              volume: typeof data.volume === "number" ? data.volume : 80,
              lastSeen: Date.now(),
            });
            broadcastConnectDevices(userKey);
            break;
          }

          case "connect_state": {
            if (!connectUsernameKey || !connectDeviceId) break;
            const dev = userDevices.get(connectUsernameKey)?.get(connectDeviceId);
            if (!dev) break;
            if (data.track !== undefined) dev.track = data.track;
            if (typeof data.isPlaying === "boolean") dev.isPlaying = data.isPlaying;
            if (typeof data.progressSeconds === "number") dev.progressSeconds = data.progressSeconds;
            if (typeof data.durationSeconds === "number") dev.durationSeconds = data.durationSeconds;
            if (typeof data.volume === "number") dev.volume = data.volume;
            dev.lastSeen = Date.now();
            broadcastConnectDevices(connectUsernameKey);
            break;
          }

          case "connect_command": {
            if (!connectUsernameKey) break;
            const targetId = String(data.targetDeviceId || "").trim();
            const target = userDevices.get(connectUsernameKey)?.get(targetId);
            if (target && target.ws.readyState === WebSocket.OPEN) {
              target.ws.send(JSON.stringify({
                type: "connect_command",
                fromDeviceId: connectDeviceId,
                command: String(data.command || ""),
                value: data.value,
              }));
            }
            break;
          }

          case "connect_transfer": {
            if (!connectUsernameKey) break;
            const targetId = String(data.targetDeviceId || "").trim();
            const map = userDevices.get(connectUsernameKey);
            const target = map?.get(targetId);
            if (target && target.ws.readyState === WebSocket.OPEN) {
              target.ws.send(JSON.stringify({
                type: "connect_transfer",
                fromDeviceId: connectDeviceId,
                track: data.track || null,
                isPlaying: data.isPlaying !== false,
                progressSeconds: Number(data.progressSeconds) || 0,
                queue: Array.isArray(data.queue) ? data.queue.slice(0, 100) : undefined,
              }));
              // Pause every other active device on the account for seamless single-active handoff
              if (map) {
                for (const d of map.values()) {
                  if (d.deviceId !== targetId && d.ws.readyState === WebSocket.OPEN) {
                    d.isPlaying = false;
                    d.ws.send(JSON.stringify({
                      type: "connect_command",
                      fromDeviceId: connectDeviceId,
                      command: "pause",
                    }));
                  }
                }
                broadcastConnectDevices(connectUsernameKey);
              }
            }
            break;
          }
        }
      } catch (err) {
        console.error("Error processing WebSocket message:", err);
      }
    });

    ws.on("close", () => {
      adminClients.delete(ws);
      removeConnectedDevice(connectUsernameKey, connectDeviceId);
      removeUserFromAllRooms(ws);
    });

    ws.on("error", () => {
      adminClients.delete(ws);
      removeConnectedDevice(connectUsernameKey, connectDeviceId);
      removeUserFromAllRooms(ws);
    });
  });

  app.get("/admin.html", (req, res) => {
    const adminPath = (process.env.NODE_ENV !== "production")
      ? path.join(process.cwd(), "public", "admin.html")
      : ((currentDirname.endsWith("dist-server") || currentDirname.endsWith("dist-server\\") || currentDirname.endsWith("dist-server/"))
          ? path.join(currentDirname, "..", "dist", "admin.html")
          : path.join(process.cwd(), "dist", "admin.html"));
    try {
      const content = fs.readFileSync(adminPath, "utf8");
      res.setHeader("Content-Type", "text/html");
      res.send(content);
    } catch (err) {
      console.error("Failed to read admin.html:", err);
      res.status(500).send("Admin page failed to load.");
    }
  });

  app.get("/admin", (req, res) => {
    res.redirect("/admin.html");
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = (currentDirname.endsWith("dist-server") || currentDirname.endsWith("dist-server\\") || currentDirname.endsWith("dist-server/"))
      ? path.join(currentDirname, "..", "dist")
      : path.join(process.cwd(), "dist");
    app.use("/assets", express.static(path.join(distPath, "assets"), { maxAge: "1y", immutable: true }));
    app.use(express.static(distPath, { index: false }));
    app.get("*", (req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      const indexFile = path.join(distPath, "index.html");
      const rawRoom = typeof req.query.room === "string" ? req.query.room.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 32) : "";
      if (rawRoom) {
        try {
          let html = fs.readFileSync(indexFile, "utf8");
          const ogTitle = `Join Co-Listening Room ${rawRoom} • AeroMusic`;
          const ogDesc = "Tap to listen together in real time — join with a guest name or sign in. No account required.";
          const ogTags = [
            `<meta property="og:type" content="website" />`,
            `<meta property="og:title" content="${ogTitle}" />`,
            `<meta property="og:description" content="${ogDesc}" />`,
            `<meta name="twitter:card" content="summary" />`,
            `<meta name="twitter:title" content="${ogTitle}" />`,
            `<meta name="twitter:description" content="${ogDesc}" />`,
          ].join("\n    ");
          html = html
            .replace(/<title>[^<]*<\/title>/i, `<title>${ogTitle}</title>`)
            .replace(/<\/head>/i, `    ${ogTags}\n  </head>`);
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.send(html);
          return;
        } catch {}
      }
      res.sendFile(indexFile);
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Premium Music Streamer Server with WebSockets running at http://localhost:${PORT}`);
    
    // Trigger automatic database cloud sync/migration on startup
    readUsers().catch((err) => console.error("Auto-migration of users on startup failed:", err));
    readTickets().catch((err) => console.error("Auto-migration of tickets on startup failed:", err));
    readAnnouncements().catch((err) => console.error("Auto-migration of announcements on startup failed:", err));
    try {
      const os = require("os");

      const interfaces = os.networkInterfaces();
      for (const name in interfaces) {
        for (const net of interfaces[name] || []) {
          if (net.family === "IPv4" && !net.internal) {
            console.log(`  Access from LAN/Mobile using: http://${net.address}:${PORT}`);
          }
        }
      }
    } catch (e) {
      console.warn("Could not retrieve network interfaces:", e);
    }
  });
}

startServer();

