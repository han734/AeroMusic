export interface CachedLyricsEntry {
  lyrics: string;
  translation?: string;
  lang: string; // "" for original, "romanized" for karaoke, or ISO code
  updatedAt: number;
}

const STORAGE_KEY = "aero_lyrics_cache_v1";
const MAX_ENTRIES = 120;

type LyricsCacheMap = Record<string, CachedLyricsEntry>;

function readCache(): LyricsCacheMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeCache(map: LyricsCacheMap) {
  try {
    const entries = Object.entries(map);
    if (entries.length > MAX_ENTRIES) {
      entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
      const trimmed: LyricsCacheMap = {};
      for (const [k, v] of entries.slice(0, MAX_ENTRIES)) {
        trimmed[k] = v;
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Storage quota exceeded — ignore gracefully
  }
}

function makeKey(trackId: string, lang: string): string {
  return `${trackId}::${lang || "original"}`;
}

export function getCachedLyrics(trackId: string | undefined, lang: string): CachedLyricsEntry | null {
  if (!trackId) return null;
  const map = readCache();
  return map[makeKey(trackId, lang)] || null;
}

export function setCachedLyrics(
  trackId: string | undefined,
  lang: string,
  lyrics: string,
  translation?: string
): void {
  if (!trackId || !lyrics.trim()) return;
  const map = readCache();
  map[makeKey(trackId, lang)] = {
    lyrics,
    translation: translation || undefined,
    lang: lang || "",
    updatedAt: Date.now(),
  };
  writeCache(map);
}
