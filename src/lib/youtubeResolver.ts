import { Capacitor } from "@capacitor/core";
import { aeroFetch } from "./api";
import { MediaNotification } from "./mediaNotification";
import { ytMusicSearchSongs } from "./ytMusicService";

export interface YtCandidate {
  videoId: string;
  title: string;
  channel: string;
  durationSec: number;
  views?: number;
  verified?: boolean;
  score?: number;
}

const OFFICIAL_LABEL_KEYWORDS = [
  "sony music", "think music", "t-series", "sun tv", "lahari music",
  "aditya music", "saregama", "zee music", "yrf", "yash raj",
  "divo", "muzik247", "tips official", "tips music", "anand audio",
  "junglee music", "times music", "eros now", "universal music",
  "warner music", "atlantic records", "republic records", "columbia records",
  "interscope", "def jam", "rca records", "spinnin' records", "vevo"
];

function parseViewCount(text?: string): number {
  if (!text) return 0;
  const clean = text.toLowerCase().replace(/views?|,/g, "").trim();
  const m = clean.match(/^([\d.]+)\s*([kmb])?$/);
  if (!m) {
    const digits = clean.replace(/[^\d]/g, "");
    return digits ? parseInt(digits, 10) : 0;
  }
  const num = parseFloat(m[1]);
  if (isNaN(num)) return 0;
  if (m[2] === "b") return Math.round(num * 1_000_000_000);
  if (m[2] === "m") return Math.round(num * 1_000_000);
  if (m[2] === "k") return Math.round(num * 1_000);
  return Math.round(num);
}

export function parseDurationToSec(dur?: string): number {
  if (!dur) return 0;
  const parts = dur.split(":").map(p => parseInt(p, 10));
  if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return 0;
}

export function cleanSongTitle(rawTitle: string): { coreTitle: string; movieOrContext?: string } {
  let text = rawTitle.trim();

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

export function extractVersionModifiers(text: string): string[] {
  const lower = text.toLowerCase();
  const MODS = [
    "remix", "mix", "extended", "club mix", "radio edit", "acoustic",
    "unplugged", "live", "instrumental", "karaoke", "slowed", "reverb",
    "sped up", "speed up", "nightcore", "bass boosted", "lofi", "lo-fi",
    "cover", "tribute", "vip mix", "dub", "orchestral", "piano version"
  ];
  return MODS.filter(m => {
    const regex = new RegExp(`\\b${m.replace(/[-[\]/{}()*+?.\\^$|]/g, "\\$&")}\\b`, "i");
    return regex.test(lower);
  });
}

export function extractArtists(artistStr: string, titleStr: string): {
  primaryArtist: string;
  featuredArtists: string[];
  allArtists: string[];
  remixers: string[];
} {
  const raw = `${artistStr} ${titleStr}`;
  const features: string[] = [];
  const remixers: string[] = [];

  // 1. Featured artists using safe word boundary
  const featMatches = raw.matchAll(/\b(?:feat\.?|featuring|ft\.?|with|duet with)\s+([^()[\]&,]+)/gi);
  for (const m of featMatches) {
    if (m[1]) {
      m[1].split(/(?:,\s*|\s+and\s+|\s+&\s+)/i).forEach(a => {
        const trimmed = a.trim();
        if (trimmed && trimmed.length > 1 && !features.includes(trimmed)) {
          features.push(trimmed);
        }
      });
    }
  }

  // 2. Extract remixers from (X Remix) or [X Mix]
  const remixMatches = raw.matchAll(/\(([^)]+?)\s+(?:remix|mix|edit|bootleg)\)/gi);
  for (const m of remixMatches) {
    if (m[1]) {
      const r = m[1].trim();
      if (r && !remixers.includes(r)) {
        remixers.push(r);
      }
    }
  }

  // 3. Direct artist string parsing
  const artistDelimiters = /(?:,\s*|\s+and\s+|\s+&\s+|\s*;\s*|\s+\/\s+|\s+[xX]\s+)/i;
  const directArtists = artistStr.split(artistDelimiters).map(a => a.trim()).filter(Boolean);
  const primaryArtist = directArtists[0] || artistStr.trim();
  const allCollaborators = Array.from(new Set([...directArtists, ...features, ...remixers]));
  const secondaryArtists = allCollaborators.filter(
    a => a.toLowerCase() !== primaryArtist.toLowerCase()
  );

  return { primaryArtist, featuredArtists: secondaryArtists, allArtists: allCollaborators, remixers };
}

// Fetch YouTube search HTML via native Android bridge or server proxy
async function fetchYouTubeHtml(searchQuery: string): Promise<string | null> {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`;

  // 1. On Native Android, use native MediaNotification.fetchUrl for zero-CORS fast fetching
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await MediaNotification.fetchUrl({ url });
      if (res && res.data) {
        return res.data;
      }
    } catch (e) {
      console.warn("[youtubeResolver] Native Android fetchUrl failed, falling back:", e);
    }
  }

  // 2. In Electron (if desktop window.electronAPI exists)
  if (typeof window !== "undefined" && (window as any).electronAPI?.fetchUrl) {
    try {
      const data = await (window as any).electronAPI.fetchUrl(url);
      if (data) return data;
    } catch (e) {
      console.warn("[youtubeResolver] Electron fetchUrl failed:", e);
    }
  }

  // 3. Standard fetch (works if running without CORS barriers)
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
      },
      signal: AbortSignal.timeout(5000)
    });
    if (res.ok) {
      return await res.text();
    }
  } catch (e) {
    // CORS or timeout
  }

  return null;
}

export function parseYouTubeCandidates(html: string): YtCandidate[] {
  let startIdx = html.indexOf("var ytInitialData = ");
  if (startIdx === -1) {
    startIdx = html.indexOf('window["ytInitialData"] = ');
  }
  if (startIdx === -1) return [];

  const offset = html.indexOf("=", startIdx) + 1;
  const endIdx = html.indexOf(";</script>", offset);
  if (endIdx === -1) return [];

  try {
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
        const viewText = vr.viewCountText?.simpleText || vr.shortViewCountText?.simpleText || "";
        const badges = Array.isArray(vr.ownerBadges) ? vr.ownerBadges : [];
        const verified = badges.some((b: any) => {
          const style = b?.metadataBadgeRenderer?.style || "";
          return style.includes("VERIFIED");
        });
        if (vId) {
          rawVideos.push({
            videoId: vId,
            title: vTitle,
            channel: vChannel,
            durationSec: parseDurationToSec(lenText),
            views: parseViewCount(viewText),
            verified
          });
        }
      } else {
        for (const key of Object.keys(obj)) {
          findVideos(obj[key]);
        }
      }
    }
    findVideos(data);
    return rawVideos;
  } catch (e) {
    console.warn("[youtubeResolver] Failed to parse ytInitialData:", e);
    return [];
  }
}

export function scoreYouTubeCandidates(
  rawVideos: YtCandidate[],
  rawTitle: string,
  rawArtist: string,
  durationHint?: string,
  isMv = false
): YtCandidate[] {
  const { primaryArtist, featuredArtists, remixers } = extractArtists(rawArtist, rawTitle);
  const targetDurationSec = parseDurationToSec(durationHint);
  const reqMods = extractVersionModifiers(`${rawTitle} ${rawArtist}`);
  const isRemixOrAlt = reqMods.length > 0;

  const scored: YtCandidate[] = [];

  for (const v of rawVideos) {
    const lowerTitle = v.title.toLowerCase();
    const lowerChannel = v.channel.toLowerCase();

    // 1. Skip non-music clutter
    if (
      lowerTitle.includes("teaser") || lowerTitle.includes("trailer") ||
      lowerTitle.includes("preview") || lowerTitle.includes("snippet") ||
      lowerTitle.includes("reaction") || lowerTitle.includes("review") ||
      lowerTitle.includes("tutorial") || lowerTitle.includes("lesson") ||
      lowerTitle.includes("parody") || lowerTitle.includes("behind the scenes") ||
      lowerTitle.includes("making of")
    ) {
      continue;
    }

    if (v.durationSec > 0 && v.durationSec < 50 && targetDurationSec >= 50) continue;
    if (v.durationSec > 900 && targetDurationSec < 600) continue;

    const candMods = extractVersionModifiers(lowerTitle);
    const isCandMod = candMods.length > 0;
    let score = 100;

    // 2. Featured artists / collaborators (e.g. Oxlade & Camila Cabello)
    if (featuredArtists.length > 0) {
      const matchesFeature = featuredArtists.some(fa => {
        const faLower = fa.toLowerCase();
        const faParts = faLower.split(/\s+/);
        return lowerTitle.includes(faLower) ||
          lowerChannel.includes(faLower) ||
          (faParts.length > 1 && (lowerTitle.includes(faParts[0]) || lowerTitle.includes(faParts[faParts.length - 1])));
      });

      if (matchesFeature) {
        score += 250; // Bonus for matching requested featured collaborator
      } else {
        score -= 30; // Mild deduction when topic/label audio omits guest names, never disqualify!
      }
    } else {
      // Requested solo track: penalize videos with unrequested guest features
      const hasUnrequestedFeature = /\b(feat\.?|featuring|ft\.?|with)\s+[a-z0-9]/i.test(lowerTitle);
      if (hasUnrequestedFeature) score -= 150;
    }

    // 3. Remixer matching (e.g. Kygo in Starboy Kygo Remix)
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

    // 4. Remix / Modifier alignment (±500 pts)
    if (!isRemixOrAlt) {
      // Normal studio song requested
      if (isCandMod) {
        score -= 500;
      } else {
        score += 60;
      }
    } else {
      // Remix requested
      const hasMatchingMod = reqMods.some(m => candMods.includes(m));
      if (hasMatchingMod) {
        score += 350;
      } else if (!isCandMod) {
        score -= 500;
      } else {
        score -= 150;
      }
    }

    // 5. Title & Artist Linguistic Similarity Scoring (The core anchor)
    const { coreTitle, movieOrContext } = cleanSongTitle(rawTitle);
    const coreLower = coreTitle.toLowerCase();
    const cleanTokens = coreLower
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(t => t.length > 2);

    const candTitleTokens = lowerTitle
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(t => t.length > 2);

    // Exact title match bonus
    if (lowerTitle.includes(coreLower)) {
      score += 250;
    } else {
      // Token overlap matching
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
          score -= 300; // Drastic penalty for different song title!
        }
      }
    }

    // Artist name presence check (either in video title or channel name, with punctuation normalization)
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

    // Movie / Soundtrack context bonus (if applicable, e.g. "Vibe", "Leo", "Jawan")
    if (movieOrContext) {
      const movLower = movieOrContext.toLowerCase();
      if (lowerTitle.includes(movLower) || lowerChannel.includes(movLower)) {
        score += 150;
      }
    }

    // 6. Channel authority (fix: never let "- Topic" beat actual Music Videos!)
    const isTopicChannel = lowerChannel.endsWith("- topic");
    const isOfficialLabel = OFFICIAL_LABEL_KEYWORDS.some((kw) => lowerChannel.includes(kw));

    if (isMv) {
      if (isTopicChannel) {
        score -= 450; // Static album-cover audio track, NOT a music video
      } else if (lowerChannel.includes("vevo")) {
        score += 200;
      } else if (isOfficialLabel) {
        score += 180;
      } else if (v.verified) {
        score += 140;
      } else if (lowerChannel.includes(primLower) || (normPrimary.length >= 3 && normChannel.includes(normPrimary))) {
        score += 120;
      }
    } else {
      if (isTopicChannel) {
        score += 220; // Official YouTube Music audio
      } else if (lowerChannel.includes("vevo")) {
        score += 160;
      } else if (isOfficialLabel) {
        score += 150;
      } else if (v.verified) {
        score += 110;
      } else if (lowerChannel.includes(primLower) || (normPrimary.length >= 3 && normChannel.includes(normPrimary))) {
        score += 120;
      }
    }

    // 7. Content type
    if (isMv) {
      if (lowerTitle.includes("official music video") || lowerTitle.includes("official video song")) {
        score += 240;
      } else if (lowerTitle.includes("official video")) {
        score += 190;
      } else if (lowerTitle.includes("video song") || lowerTitle.includes("full video")) {
        score += 150;
      } else if (lowerTitle.includes("video")) {
        score += 50;
      }
      // Penalize static audio / lyric videos when the user asked for a Music Video
      if (
        lowerTitle.includes("official audio") ||
        lowerTitle.includes("(audio)") ||
        lowerTitle.includes("lyric video") ||
        lowerTitle.includes("(lyrics)") ||
        lowerTitle.includes("lyrical video") ||
        lowerTitle.includes("visualizer")
      ) {
        score -= 220;
      }
    } else {
      if (lowerTitle.includes("official audio") || lowerTitle.includes("(audio)") || lowerTitle.includes("visualizer")) {
        score += 140;
      } else if (lowerTitle.includes("lyric video") || lowerTitle.includes("(lyrics)")) {
        score += 50;
      }
    }

    // 7b. Logarithmic view count signal (favors genuine official uploads over low-view re-uploads)
    if (v.views && v.views >= 1000) {
      score += Math.min(180, Math.floor(Math.log10(v.views) * 24));
    }

    // 8. Duration proximity
    if (targetDurationSec > 0 && v.durationSec > 0) {
      const diff = Math.abs(v.durationSec - targetDurationSec);
      if (diff <= 8) score += 110;
      else if (diff <= 20) score += 60;
      else if (diff > 50 && diff <= 120) score -= 120;
      else if (diff > 120) score -= 350;
    }

    v.score = score;
    scored.push(v);
  }

  scored.sort((a, b) => (b.score || 0) - (a.score || 0));
  return scored;
}

// Master resolution entry point: tries native/local precision search first, falls back to server /api/resolve
export async function resolveBestYouTubeTrack(
  rawTitle: string,
  rawArtist: string,
  durationHint?: string,
  isMv = false
): Promise<string | null> {
  const { primaryArtist, featuredArtists, allArtists } = extractArtists(rawArtist, rawTitle);
  const { coreTitle, movieOrContext } = cleanSongTitle(rawTitle);
  const reqMods = extractVersionModifiers(`${rawTitle} ${rawArtist}`);
  const isRemixOrAlt = reqMods.length > 0;

  // Build high-precision search query variations:
  // 1. Primary query: Topic / official audio
  // 2. Secondary query: Include movie/soundtrack context if present
  // 3. Fallback query: Clean title + artist
  const queriesToTry: string[] = [];

  // 0. For audio playback, ALWAYS prefer YouTube Music's official Songs catalog (YT_FILTER_SONGS)
  // over regular YouTube videos (avoids music-video intros, dialogues, lyric uploads & wrong versions).
  if (!isMv) {
    const ytmQueries = [
      movieOrContext ? `${coreTitle} ${movieOrContext} ${primaryArtist}` : "",
      `${coreTitle} ${primaryArtist}`,
      featuredArtists.length > 0 ? `${coreTitle} ${primaryArtist} ${featuredArtists[0]}` : "",
    ].filter(Boolean);

    const norm = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
    const normTight = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const reqTitleNorm = norm(coreTitle);
    const reqTitleTight = normTight(coreTitle);
    const reqArtistTokens = norm(allArtists.join(" ")).split(/\s+/).filter((t) => t.length >= 3);
    const parseDurSec = (d: string): number => {
      const p = (d || "").trim().split(":").map((x) => parseInt(x, 10));
      if (p.some((n) => Number.isNaN(n))) return 0;
      if (p.length === 2) return p[0] * 60 + p[1];
      if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
      return 0;
    };
    const reqDurSec = parseDurSec(durationHint || "");
    const badModRx = /\b(karaoke|tribute|cover|instrumental|8d|slowed|reverb|sped up|nightcore|lofi|lo-fi|mashup)\b/i;
    const reqHasMod = badModRx.test(rawTitle);

    let bestYtmId: string | null = null;
    let bestYtmScore = -99999;
    let bestYtmLabel = "";

    for (const ytmQ of ytmQueries) {
      try {
        const ytmSongs = await ytMusicSearchSongs(ytmQ, 8);
        for (const s of ytmSongs) {
          if (!s?.id) continue;
          const cTitleNorm = norm(s.title || "");
          const cTitleTight = normTight(s.title || "");
          const cArtistNorm = norm(s.artist || "");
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
            const hits = reqArtistTokens.filter((t) => cArtistNorm.includes(t) || cTitleNorm.includes(t)).length;
            score += Math.round((hits / reqArtistTokens.length) * 220);
            if (hits === 0) score -= 200;
          }

          const cDurSec = parseDurSec(s.duration || "");
          if (reqDurSec > 0 && cDurSec > 0) {
            const diff = Math.abs(reqDurSec - cDurSec);
            if (diff <= 3) score += 140;
            else if (diff <= 8) score += 70;
            else if (diff > 25) score -= 180;
          }

          if (!reqHasMod && badModRx.test(s.title || "")) {
            score -= 320;
          }

          if (score > bestYtmScore) {
            bestYtmScore = score;
            bestYtmId = s.id;
            bestYtmLabel = `"${s.title}" by ${s.artist}`;
          }
        }
        if (bestYtmScore >= 420) break;
      } catch (err) {
        console.warn("[youtubeResolver] YouTube Music lookup error:", err);
      }
    }

    if (bestYtmId && bestYtmScore >= 180) {
      console.log(`[youtubeResolver] Official YouTube Music match: ${bestYtmLabel} (ID: ${bestYtmId}, Score: ${bestYtmScore})`);
      return bestYtmId;
    }
  }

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
    // Audio query: prioritize primaryArtist + coreTitle + audio (matches Topic / official audio)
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
    queriesToTry.push(`${coreTitle} ${primaryArtist}`);
  }

  // 1. Try direct YouTube search (fast native Android or Electron)
  for (const q of queriesToTry) {
    try {
      const html = await fetchYouTubeHtml(q);
      if (html) {
        const rawVideos = parseYouTubeCandidates(html);
        if (rawVideos.length > 0) {
          const scored = scoreYouTubeCandidates(rawVideos, rawTitle, rawArtist, durationHint, isMv);
          // Pick the top valid candidate with positive score
          for (const cand of scored) {
            if ((cand.score || 0) >= 50) {
              console.log(`[youtubeResolver] Direct match resolved: "${cand.title}" (ID: ${cand.videoId}, Score: ${cand.score})`);
              return cand.videoId;
            }
          }
          // If no candidate scored >= 50, accept best positive candidate as fallback
          if (scored.length > 0 && (scored[0].score || 0) > 0) {
            console.log(`[youtubeResolver] Fallback positive match: "${scored[0].title}" (ID: ${scored[0].videoId}, Score: ${scored[0].score})`);
            return scored[0].videoId;
          }
        }
      }
    } catch (err) {
      console.warn("[youtubeResolver] Direct YouTube resolve attempt error:", err);
    }
  }

  // 2. Fallback to server /api/resolve
  try {
    const endpoint = isMv ? "/api/resolve-mv" : "/api/resolve";
    const res = await aeroFetch(
      `${endpoint}?title=${encodeURIComponent(coreTitle)}&artist=${encodeURIComponent(rawArtist)}&duration=${encodeURIComponent(durationHint || "")}`
    );
    const data = await res.json();
    if (data && data.success && data.videoId) {
      console.log(`[youtubeResolver] Server match resolved: ${data.videoId}`);
      return data.videoId;
    }
  } catch (err) {
    console.error("[youtubeResolver] Server resolve fallback failed:", err);
  }

  return null;
}
