// YouTube Music Innertube API Engine for AeroMusic
// Direct native integration without external heavy libraries or API quotas.

import { Capacitor } from "@capacitor/core";
import { MediaNotification } from "./mediaNotification";

export interface YtMusicTrack {
  id: string; // Native YouTube videoId (e.g. "dQw4w9WgXcQ")
  title: string;
  artist: string;
  album: string;
  thumbnail: string;
  duration: string;
  genre: string;
  trackNumber?: number;
  isExplicit?: boolean;
}

function hasExplicitBadge(renderer: any, title = ""): boolean {
  const badgeLists = [renderer?.badges, renderer?.subtitleBadges];
  for (const list of badgeLists) {
    if (Array.isArray(list)) {
      for (const b of list) {
        const iconType = b?.musicInlineBadgeRenderer?.icon?.iconType;
        const label = b?.musicInlineBadgeRenderer?.accessibilityData?.accessibilityData?.label || "";
        if (iconType === "MUSIC_EXPLICIT_BADGE" || /explicit/i.test(label)) {
          return true;
        }
      }
    }
  }
  return /[\(\[]\s*explicit\s*[\)\]]/i.test(title);
}

export interface YtMusicAlbum {
  id: string; // browseId (e.g. "MPREb_...")
  title: string;
  artist: string;
  thumbnail: string;
  year?: string;
  trackCount?: number;
  genre: string;
}

export interface YtMusicArtist {
  id: string; // browseId (e.g. "UC...")
  name: string;
  image: string;
  role: string;
}

export interface YtMusicSearchResult {
  allTracks: YtMusicTrack[];
  allAlbums: YtMusicAlbum[];
  allArtists: YtMusicArtist[];
  topResult?: YtMusicTrack;
}

const DEFAULT_THUMBNAIL = "";

// Verified YouTube Music Innertube Filter Chips (Params)
export const YT_FILTER_SONGS = "EgWKAQIIAWoSEAUQDhAJEAMQBBAKEBUQEBAR";
export const YT_FILTER_ALBUMS = "EgWKAQIYAWoSEAUQDhAJEAMQBBAKEBUQEBAR";
export const YT_FILTER_ARTISTS = "EgWKAQIgAWoSEAUQDhAJEAMQBBAKEBUQEBAR";
export const YT_FILTER_FEATURED_PLAYLISTS = "EgeKAQQoADgBahIQBRAOEAkQAxAEEAoQFRAQEBE%3D";

/**
 * Parses time string (e.g., "3:45", "1:15:20") into total seconds
 */
export function parseDurationToSeconds(duration: string): number {
  if (!duration) return 210;
  const parts = duration.split(":").map(Number);
  if (parts.some(isNaN)) return 210;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 210;
}

/**
 * Standard YouTube Music Innertube POST request
 */
export async function ytMusicRequest(endpoint: string, body: Record<string, any>): Promise<any> {
  const postData = JSON.stringify({
    context: {
      client: {
        clientName: "WEB_REMIX",
        clientVersion: "1.20231204.01.00",
        hl: "en",
        gl: "IN",
      },
    },
    ...body,
  });

  const url = `https://music.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`;
  const headers = {
    "Content-Type": "application/json",
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    Referer: "https://music.youtube.com/",
    Origin: "https://music.youtube.com",
  };

  // On Native Capacitor Android, bypass all browser CORS restrictions via Java HttpURLConnection!
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await MediaNotification.nativeRequest({
        url,
        method: "POST",
        headers,
        body: postData,
      });
      if (res && res.data) {
        return JSON.parse(res.data);
      }
    } catch (e) {
      console.warn("[ytMusicService] Native request failed, falling back to fetch:", e);
    }
  }

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: postData,
    signal: AbortSignal.timeout(9000),
  });

  if (!res.ok) {
    throw new Error(`YouTube Music request failed: ${res.status} ${res.statusText}`);
  }

  return await res.json();
}

/**
 * Search specifically for songs using YouTube Music's verified Songs filter chip.
 * Filters out compilation videos, DJ sets > 11 mins, and podcasts.
 */
export async function ytMusicSearchSongs(query: string, limit = 25): Promise<YtMusicTrack[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const tracks: YtMusicTrack[] = [];
  try {
    const res = await ytMusicRequest("search", {
      query: cleanQuery,
      params: YT_FILTER_SONGS,
    });

    const contents =
      res.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];

    for (const sec of contents) {
      const items = sec.musicShelfRenderer?.contents || sec.itemSectionRenderer?.contents || [];
      for (const item of items) {
        const r = item.musicResponsiveListItemRenderer;
        if (!r) continue;

        const flex0 = r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const flex1 = r.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];

        const title = flex0.map((x: any) => x.text).join("").trim();
        if (!title) continue;

        // Extract video ID
        const videoId =
          r.playlistItemData?.videoId ||
          r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint
            ?.watchEndpoint?.videoId ||
          flex0[0]?.navigationEndpoint?.watchEndpoint?.videoId;

        if (!videoId) continue;

        const rawSub = flex1.map((x: any) => x.text).join("");
        const tokens = rawSub.split(" • ");

        const artist = tokens[0] || "Unknown Artist";
        let album = title;
        let duration = "3:30";

        if (tokens.length >= 2) {
          if (/\d+:\d+/.test(tokens[1])) {
            duration = tokens[1].trim();
          } else {
            album = tokens[1].trim();
            if (tokens.length >= 3 && /\d+:\d+/.test(tokens[2])) {
              duration = tokens[2].trim();
            }
          }
        }

        // Filter out long compilation videos (> 11 mins = 660s)
        const durSec = parseDurationToSeconds(duration);
        if (durSec > 660) continue;

        // Filter out video blog / compilation titles
        const lowerTitle = title.toLowerCase();
        if (
          lowerTitle.includes("full album") ||
          lowerTitle.includes("mashup") ||
          lowerTitle.includes("hour mix") ||
          lowerTitle.includes("jukebox") ||
          lowerTitle.includes("best songs of")
        ) {
          // Keep only if user explicitly asked for mix or jukebox
          if (!cleanQuery.toLowerCase().includes("mix") && !cleanQuery.toLowerCase().includes("jukebox")) {
            continue;
          }
        }

        const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const thumbnail = thumbs.length > 0 ? thumbs[thumbs.length - 1].url : DEFAULT_THUMBNAIL;

        tracks.push({
          id: videoId,
          title,
          artist,
          album,
          thumbnail,
          duration,
          genre: "Music",
          isExplicit: hasExplicitBadge(r, title),
        });

        if (tracks.length >= limit) break;
      }
      if (tracks.length >= limit) break;
    }
  } catch (err: any) {
    console.warn(`[ytMusicSearchSongs] Query "${query}" failed:`, err.message || err);
  }

  return tracks;
}

/**
 * Search specifically for verified albums
 */
export async function ytMusicSearchAlbums(query: string, limit = 15): Promise<YtMusicAlbum[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const albums: YtMusicAlbum[] = [];
  try {
    const res = await ytMusicRequest("search", {
      query: cleanQuery,
      params: YT_FILTER_ALBUMS,
    });

    const contents =
      res.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];

    for (const sec of contents) {
      const items = sec.musicShelfRenderer?.contents || [];
      for (const item of items) {
        const r = item.musicResponsiveListItemRenderer;
        if (!r) continue;

        const flex0 = r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const flex1 = r.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];

        const title = flex0.map((x: any) => x.text).join("").trim();
        if (!title) continue;

        const browseId =
          flex0[0]?.navigationEndpoint?.browseEndpoint?.browseId ||
          r.navigationEndpoint?.browseEndpoint?.browseId;

        const rawSub = flex1.map((x: any) => x.text).join("");
        const tokens = rawSub.split(" • ");
        const artist = tokens[0] || "Various Artists";
        const year = tokens[1] || "";

        const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const thumbnail = thumbs.length > 0 ? thumbs[thumbs.length - 1].url : DEFAULT_THUMBNAIL;

        albums.push({
          id: browseId || `album-${title}`,
          title,
          artist,
          thumbnail,
          year: year.trim(),
          genre: "Music",
        });

        if (albums.length >= limit) break;
      }
      if (albums.length >= limit) break;
    }
  } catch (err: any) {
    console.warn(`[ytMusicSearchAlbums] Query "${query}" failed:`, err.message || err);
  }

  return albums;
}

/**
 * Search specifically for verified artists
 */
export async function ytMusicSearchArtists(query: string, limit = 10): Promise<YtMusicArtist[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const artists: YtMusicArtist[] = [];
  try {
    const res = await ytMusicRequest("search", {
      query: cleanQuery,
      params: YT_FILTER_ARTISTS,
    });

    const contents =
      res.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];

    for (const sec of contents) {
      const items = sec.musicShelfRenderer?.contents || [];
      for (const item of items) {
        const r = item.musicResponsiveListItemRenderer;
        if (!r) continue;

        const flex0 = r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const name = flex0.map((x: any) => x.text).join("").trim();
        if (!name) continue;

        const browseId =
          flex0[0]?.navigationEndpoint?.browseEndpoint?.browseId ||
          r.navigationEndpoint?.browseEndpoint?.browseId;

        const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const image = thumbs.length > 0 ? thumbs[thumbs.length - 1].url : DEFAULT_THUMBNAIL;

        artists.push({
          id: browseId || `artist-${name}`,
          name,
          image,
          role: "Artist",
        });

        if (artists.length >= limit) break;
      }
      if (artists.length >= limit) break;
    }
  } catch (err: any) {
    console.warn(`[ytMusicSearchArtists] Query "${query}" failed:`, err.message || err);
  }

  return artists;
}

/**
 * Multi-entity search across YouTube Music with top result card + pure songs + pure albums + pure artists
 */
export async function ytMusicSearch(query: string): Promise<YtMusicSearchResult> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return { allTracks: [], allAlbums: [], allArtists: [] };
  }

  // Run pure songs search, albums search, and artists search in parallel for speed
  const [songs, albums, artists, generalRes] = await Promise.all([
    ytMusicSearchSongs(cleanQuery, 30),
    ytMusicSearchAlbums(cleanQuery, 12),
    ytMusicSearchArtists(cleanQuery, 8),
    ytMusicRequest("search", { query: cleanQuery }).catch(() => null),
  ]);

  let topResult: YtMusicTrack | undefined = songs[0];

  // Check if general search returned an official musicCardShelfRenderer (Top result banner)
  if (generalRes) {
    try {
      const sectionList =
        generalRes.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];

      for (const section of sectionList) {
        if (section.musicCardShelfRenderer) {
          const card = section.musicCardShelfRenderer;
          const cardTitle = card.title?.runs?.[0]?.text?.trim();
          const subRuns = card.subtitle?.runs || [];
          const subText = subRuns.map((r: any) => r.text).join("").trim();
          const videoId =
            card.buttons?.[0]?.buttonRenderer?.command?.watchEndpoint?.videoId ||
            card.title?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId;

          if (videoId && cardTitle) {
            const parts = subText.split(" • ");
            const artistPart = parts[1] || "Unknown Artist";
            const durPart = parts[2] || "3:30";
            const thumbs = card.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
            const thumb = thumbs.slice(-1)[0]?.url || DEFAULT_THUMBNAIL;

            topResult = {
              id: videoId,
              title: cardTitle,
              artist: artistPart.trim(),
              album: cardTitle,
              thumbnail: thumb,
              duration: durPart.trim(),
              genre: "Music",
              isExplicit: hasExplicitBadge(card, cardTitle),
            };
            break;
          }
        }
      }
    } catch {}
  }

  return {
    allTracks: songs,
    allAlbums: albums,
    allArtists: artists,
    topResult,
  };
}

/**
 * Native YouTube Music Automix / Radio Recommendation Engine
 * Calls YouTube Music's 'next' endpoint with playlistId: `RDAMVM${videoId}`.
 * Returns authentic collaborative filtering recommendations.
 */
export async function ytMusicGetTrackRadio(videoId: string, limit = 25): Promise<YtMusicTrack[]> {
  if (!videoId) return [];

  const tracks: YtMusicTrack[] = [];
  try {
    const data = await ytMusicRequest("next", {
      videoId,
      playlistId: `RDAMVM${videoId}`,
      isAudioOnly: true,
    });

    const tabs =
      data.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs;
    const queueRenderer = tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer;
    const items = queueRenderer?.content?.playlistPanelRenderer?.contents || [];

    for (const item of items) {
      const r = item.playlistPanelVideoRenderer;
      if (!r) continue;

      const trackId = r.videoId;
      if (!trackId) continue;

      const title = r.title?.runs?.[0]?.text || "Unknown Title";
      const artist = r.shortBylineText?.runs?.[0]?.text || "Unknown Artist";
      const duration = r.lengthText?.runs?.[0]?.text || "3:30";

      // Filter out > 11 min compilation videos
      if (parseDurationToSeconds(duration) > 660) continue;

      const thumbs = r.thumbnail?.thumbnails || [];
      const thumbnail = thumbs.length > 0 ? thumbs[thumbs.length - 1].url : DEFAULT_THUMBNAIL;

      tracks.push({
        id: trackId,
        title,
        artist,
        album: title,
        thumbnail,
        duration,
        genre: "Music",
        isExplicit: hasExplicitBadge(r, title),
      });

      if (tracks.length >= limit) break;
    }
  } catch (err: any) {
    console.warn(`[ytMusicGetTrackRadio] Radio failed for videoId "${videoId}":`, err.message || err);
  }

  return tracks;
}

/**
 * Retrieve complete album tracklist with native YouTube videoIds
 */
export async function ytMusicGetAlbumTracks(
  albumName: string,
  artistName = "",
  albumBrowseId = ""
): Promise<YtMusicTrack[]> {
  const tracks: YtMusicTrack[] = [];
  let browseId = albumBrowseId;

  if (!browseId) {
    try {
      const albSearch = await ytMusicSearchAlbums(`${albumName} ${artistName}`);
      if (albSearch.length > 0) {
        browseId = albSearch[0].id;
      }
    } catch {}
  }

  if (browseId && (browseId.startsWith("MPRE") || browseId.startsWith("OLAK"))) {
    try {
      const res = await ytMusicRequest("browse", { browseId });
      const secList =
        res.contents?.twoColumnBrowseResultsRenderer?.secondaryContents?.sectionListRenderer?.contents ||
        res.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ||
        [];

      let rawTracks: any[] = [];
      for (const sec of secList) {
        if (sec.musicShelfRenderer?.contents) {
          rawTracks = sec.musicShelfRenderer.contents;
          break;
        }
      }

      const tabHeader =
        res.contents?.twoColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicResponsiveHeaderRenderer;
      const header =
        res.header?.musicDetailHeaderRenderer ||
        res.header?.musicResponsiveHeaderRenderer ||
        tabHeader;
      const headerThumbs =
        header?.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails ||
        header?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
        res.background?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
        [];
      const albumThumb =
        (Array.isArray(headerThumbs) && headerThumbs.length > 0 ? headerThumbs[headerThumbs.length - 1]?.url : "") ||
        DEFAULT_THUMBNAIL;

      for (let i = 0; i < rawTracks.length; i++) {
        const item = rawTracks[i];
        const r = item.musicResponsiveListItemRenderer;
        if (!r) continue;

        const flex0 = r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const flex1 = r.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];

        const title = flex0.map((x: any) => x.text).join("").trim();
        if (!title) continue;

        let videoId = r.playlistItemData?.videoId;
        if (!videoId) {
          const playBtn = r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer;
          videoId = playBtn?.playNavigationEndpoint?.watchEndpoint?.videoId;
        }

        if (!videoId) continue;

        const subText = flex1.map((x: any) => x.text).join("");
        const tokens = subText.split(" • ");
        const trackArtist = tokens[0] || artistName || "Unknown Artist";
        const duration =
          r.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs?.[0]?.text || "3:30";

        const trackThumb =
          albumThumb ||
          (r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails?.slice(-1)[0]?.url) ||
          (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : DEFAULT_THUMBNAIL);

        tracks.push({
          id: videoId,
          title,
          artist: trackArtist.trim(),
          album: albumName,
          thumbnail: trackThumb,
          duration: duration.trim(),
          genre: "Music",
          trackNumber: i + 1,
          isExplicit: hasExplicitBadge(r, title),
        });
      }

      if (tracks.length > 0) return tracks;
    } catch (err: any) {
      console.warn(`[ytMusicGetAlbumTracks] Browse failed for ${browseId}:`, err.message || err);
    }
  }

  // Fallback to song search for album tracks
  try {
    const q = artistName ? `${albumName} ${artistName}` : albumName;
    return await ytMusicSearchSongs(q, 15);
  } catch {
    return [];
  }
}

/**
 * Get artist discography and top hits
 */
export async function ytMusicGetArtistProfile(artistName: string): Promise<{
  artistName: string;
  topSongs: YtMusicTrack[];
  albums: YtMusicAlbum[];
}> {
  const cleanName = artistName.trim();
  const [topSongs, albums] = await Promise.all([
    ytMusicSearchSongs(`${cleanName} top songs`, 20),
    ytMusicSearchAlbums(cleanName, 10),
  ]);

  return {
    artistName: cleanName,
    topSongs,
    albums,
  };
}

/**
 * Curated playlist or regional language tracks (e.g. "Top Tamil Hits", "Hindi Romantic")
 */
export async function ytMusicGetCurated(query: string, limit = 25): Promise<YtMusicTrack[]> {
  return await ytMusicSearchSongs(query, limit);
}

/**
 * Top Charts / Trending Hits (India or Global)
 */
export async function ytMusicGetCharts(country = "IN", limit = 50): Promise<YtMusicTrack[]> {
  const isIndia = country.toUpperCase() === "IN";
  const queries = isIndia
    ? ["Trending India Hits", "Top Bollywood Songs", "Top Tamil Telugu Hindi Hits"]
    : ["Global Top Hits", "Billboard Hot 100 Hits", "Top Viral Pop Songs"];

  const seen = new Set<string>();
  const collected: YtMusicTrack[] = [];
  for (const q of queries) {
    if (collected.length >= limit) break;
    const batch = await ytMusicSearchSongs(q, Math.max(limit, 50));
    for (const track of batch) {
      if (!track?.id || seen.has(track.id)) continue;
      seen.add(track.id);
      collected.push(track);
      if (collected.length >= limit) break;
    }
  }
  return collected.slice(0, limit);
}

/**
 * New Releases
 */
export async function ytMusicGetNewReleases(limit = 30): Promise<YtMusicTrack[]> {
  return await ytMusicSearchSongs("Latest Songs New Releases", limit);
}
