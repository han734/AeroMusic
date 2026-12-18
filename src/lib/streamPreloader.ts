import { Track } from "../types";
import { aeroFetch, getApiBaseUrl } from "./api";
import { resolveBestYouTubeTrack } from "./youtubeResolver";

interface PreloadedStreamEntry {
  url: string;
  proxyUrl?: string | null;
  expiresAt: number;
}

const preloadedStreams = new Map<string, PreloadedStreamEntry>();
const inFlightPreloads = new Set<string>();

export function getPreloadedStream(videoId: string): PreloadedStreamEntry | null {
  const entry = preloadedStreams.get(videoId);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    preloadedStreams.delete(videoId);
    return null;
  }
  return entry;
}

export async function preloadNextTrack(track: Track): Promise<void> {
  if (!track || !track.id) return;
  const key = track.id;
  if (inFlightPreloads.has(key)) return;
  inFlightPreloads.add(key);

  try {
    let videoId = track.id;
    const needsResolution =
      videoId.startsWith("itunes-") ||
      videoId.startsWith("spotify-") ||
      videoId.startsWith("dyn-") ||
      videoId.startsWith("pending-") ||
      videoId.startsWith("saavn-") ||
      videoId.startsWith("deezer-");

    if (needsResolution) {
      const cacheKey = `resolved-yt-v7-${track.id}`;
      const cachedId = localStorage.getItem(cacheKey);
      if (cachedId) {
        videoId = cachedId;
      } else {
        const resolved = await resolveBestYouTubeTrack(track.title, track.artist, track.duration);
        if (!resolved) return;
        videoId = resolved;
        try {
          localStorage.setItem(cacheKey, resolved);
        } catch {}
      }
    }

    if (getPreloadedStream(videoId)) return;

    const apiBase = getApiBaseUrl();
    const isLocalOrLan = !apiBase || /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(apiBase);

    const res = await aeroFetch(`/api/stream-url?id=${encodeURIComponent(videoId)}`, {
      timeout: isLocalOrLan ? 15000 : 6500,
    });
    const data = await res.json().catch(() => null);
    if (data?.success && data?.directEligible && data?.directUrl) {
      preloadedStreams.set(videoId, {
        url: data.directUrl,
        proxyUrl: data.url || null,
        expiresAt: Date.now() + 25 * 60_000,
      });
    } else if (data?.success && data?.url) {
      preloadedStreams.set(videoId, {
        url: data.url,
        proxyUrl: null,
        expiresAt: Date.now() + 25 * 60_000,
      });
    }
  } catch {
    // Non-critical background preload
  } finally {
    inFlightPreloads.delete(key);
  }
}
