import JSZip from "jszip";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Track } from "../types";
import { aeroFetch, getApiBaseUrl } from "./api";
import { resolveBestYouTubeTrack } from "./youtubeResolver";

export function isUnresolvedTrackId(id: string): boolean {
  if (!id) return true;
  return (
    id.startsWith("itunes-") ||
    id.startsWith("saavn-") ||
    id.startsWith("deezer-") ||
    id.startsWith("spotify-") ||
    id.startsWith("dyn-") ||
    id.startsWith("pending-")
  );
}

export async function resolveTrackVideoId(track: Track): Promise<string> {
  if (!isUnresolvedTrackId(track.id)) return track.id;
  const cacheKey = `resolved-yt-v7-${track.id}`;
  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) return cached;
  } catch {}

  const resolved = await resolveBestYouTubeTrack(track.title, track.artist, track.duration);
  if (resolved) {
    try {
      localStorage.setItem(cacheKey, resolved);
    } catch {}
    return resolved;
  }
  return track.id;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || "");
      const idx = res.indexOf(",");
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export async function saveBlobToDevice(blob: Blob, filename: string): Promise<string | null> {
  if (Capacitor.isNativePlatform()) {
    try {
      const base64 = await blobToBase64(blob);
      const targetPath = `AeroMusic/${filename}`;
      await Filesystem.writeFile({
        path: targetPath,
        data: base64,
        directory: Directory.Documents,
        recursive: true,
      });
      return `Documents/${targetPath}`;
    } catch (e) {
      console.warn("[Export] Native Filesystem write failed, trying browser download:", e);
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return null;
}

function parseDurationSeconds(duration: any): number {
  if (typeof duration === "number" && Number.isFinite(duration)) return Math.floor(duration);
  if (typeof duration === "string" && duration.includes(":")) {
    const parts = duration.split(":").map(Number);
    if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
      return parts[0] * 60 + parts[1];
    }
  }
  return 180;
}

export async function exportPlaylistAsM3U(playlistName: string, tracks: Track[]): Promise<string | null> {
  const apiBase = getApiBaseUrl() || (typeof window !== "undefined" ? window.location.origin : "");
  let m3uContent = "#EXTM3U\n";
  m3uContent += `#PLAYLIST:${playlistName}\n`;

  for (const track of tracks) {
    const resolvedId = await resolveTrackVideoId(track).catch(() => track.id);
    const secs = parseDurationSeconds(track.duration);
    const artist = track.artist || "Unknown Artist";
    const title = track.title || "Unknown Title";
    m3uContent += `#EXTINF:${secs},${artist} - ${title}\n`;
    m3uContent += `${apiBase}/api/stream/${encodeURIComponent(resolvedId)}\n`;
  }

  const safeName = playlistName.toLowerCase().replace(/[^a-z0-9_-]/gi, "_");
  const blob = new Blob([m3uContent], { type: "audio/x-mpegurl;charset=utf-8" });
  return saveBlobToDevice(blob, `${safeName}.m3u`);
}

async function fetchTrackAudioBlob(
  track: Track,
  downloadedTracks: Track[]
): Promise<{ blob: Blob; ext: string; resolvedId: string } | null> {
  const resolvedId = await resolveTrackVideoId(track).catch(() => track.id);
  const apiBase = getApiBaseUrl() || "";
  const isElectron =
    typeof window !== "undefined" &&
    (window.navigator.userAgent.toLowerCase().includes("electron") || !!(window as any).electronAPI);
  const resolveUrl = (pathUrl: string) =>
    pathUrl.startsWith("http")
      ? pathUrl
      : `${isElectron && pathUrl.startsWith("/api/offline-audio") ? "http://localhost:3000" : apiBase}${pathUrl}`;

  // 1. Try existing offline cache first
  const offlineMatch = downloadedTracks.find(
    (t) =>
      t.id === resolvedId ||
      t.id === track.id ||
      (t.title?.toLowerCase().trim() === track.title?.toLowerCase().trim() &&
        t.artist?.toLowerCase().trim() === track.artist?.toLowerCase().trim())
  );
  if (offlineMatch?.offlineReady && offlineMatch.offlineFile) {
    try {
      const res = await fetch(resolveUrl(offlineMatch.offlineFile));
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 4096) {
          const ext = blob.type.includes("mp4") || blob.type.includes("m4a") ? "m4a" : "mp3";
          return { blob, ext, resolvedId };
        }
      }
    } catch {}
  }

  // 2. Ask server to cache/convert to MP3 and fetch real bytes
  if (!isUnresolvedTrackId(resolvedId)) {
    try {
      const dlRes = await aeroFetch("/api/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ track: { ...track, id: resolvedId } }),
      });
      const dlData = await dlRes.json().catch(() => null);
      if (dlData?.success && dlData?.offlineFile) {
        const audioRes = await fetch(resolveUrl(dlData.offlineFile));
        if (audioRes.ok) {
          const blob = await audioRes.blob();
          if (blob.size > 4096) {
            const ext = blob.type.includes("mp4") || blob.type.includes("m4a") ? "m4a" : "mp3";
            return { blob, ext, resolvedId };
          }
        }
      }
    } catch {}

    // 3. Fallback: stream raw audio bytes via /api/stream/:id
    try {
      const streamRes = await aeroFetch(`/api/stream/${encodeURIComponent(resolvedId)}`, { timeout: 60000 });
      if (streamRes.ok) {
        const blob = await streamRes.blob();
        if (blob.size > 4096) {
          const ext = blob.type.includes("webm") ? "webm" : blob.type.includes("mpeg") ? "mp3" : "m4a";
          return { blob, ext, resolvedId };
        }
      }
    } catch {}
  }

  return null;
}

export async function exportPlaylistAsZIP(
  playlistName: string,
  tracks: Track[],
  downloadedTracks: Track[]
): Promise<{ savedPath: string | null; includedAudioCount: number }> {
  const zip = new JSZip();
  const date = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const apiBase = getApiBaseUrl() || (typeof window !== "undefined" ? window.location.origin : "");

  let tracklist = `AeroMusic Playlist Export\nPlaylist: ${playlistName}\nExported: ${date}\nTotal Tracks: ${tracks.length}\n${"-".repeat(60)}\n\n`;
  let m3u = `#EXTM3U\n#PLAYLIST:${playlistName}\n\n`;
  let includedAudioCount = 0;
  const usedFilenames = new Set<string>();

  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i];
    const audioResult = await fetchTrackAudioBlob(t, downloadedTracks);
    const secs = parseDurationSeconds(t.duration);
    const safeBase = `${(t.artist || "Unknown").replace(/[<>:"/\\|?*]+/g, "_")} - ${(t.title || "Track").replace(/[<>:"/\\|?*]+/g, "_")}`.slice(0, 120);

    tracklist += `${String(i + 1).padStart(3, " ")}. ${t.title} — ${t.artist} [${t.duration || "—"}]\n`;

    if (audioResult) {
      let fileName = `${safeBase}.${audioResult.ext}`;
      if (usedFilenames.has(fileName)) {
        fileName = `${safeBase} (${i + 1}).${audioResult.ext}`;
      }
      usedFilenames.add(fileName);
      zip.file(fileName, audioResult.blob);
      m3u += `#EXTINF:${secs},${t.artist} - ${t.title}\n${fileName}\n\n`;
      includedAudioCount++;
    } else {
      const resolvedId = await resolveTrackVideoId(t).catch(() => t.id);
      m3u += `#EXTINF:${secs},${t.artist} - ${t.title}\n${apiBase}/api/stream/${encodeURIComponent(resolvedId)}\n\n`;
    }
  }

  zip.file("tracklist.txt", tracklist);
  zip.file("playlist.m3u", m3u);

  const safeName = playlistName.toLowerCase().replace(/[^a-z0-9_-]/gi, "_");
  const content = await zip.generateAsync({ type: "blob" });
  const savedPath = await saveBlobToDevice(content, `${safeName}_bundle.zip`);
  return { savedPath, includedAudioCount };
}
