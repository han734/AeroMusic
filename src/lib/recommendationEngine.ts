import { Track, ListeningStats } from "../types";
import { aeroFetch } from "./api";
import { splitArtists } from "./artistUtils";

export interface TimeListeningProfile {
  [period: string]: {
    genres: Record<string, number>;
    artists: Record<string, number>;
  };
}

export interface UserListeningProfile {
  topArtists: string[];
  topGenres: string[];
  recentTracks: Track[];
  recentGenres: string[];
  timePeriod: "early-morning" | "morning" | "afternoon" | "sunset" | "evening" | "late-night";
  timePeriodLabel: string;
  dayName: string;
  timePreferredGenre: string;
  timePreferredArtist: string;
}

export interface DaylistMeta {
  title: string;
  badge: string;
  description: string;
  gradient: string;
  moodTheme: string;
}

/**
 * Determine the current listening time period
 */
export function getCurrentTimePeriod(): {
  period: "early-morning" | "morning" | "afternoon" | "sunset" | "evening" | "late-night";
  label: string;
} {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 9) return { period: "early-morning", label: "early morning" };
  if (hour >= 9 && hour < 12) return { period: "morning", label: "morning" };
  if (hour >= 12 && hour < 17) return { period: "afternoon", label: "afternoon" };
  if (hour >= 17 && hour < 20) return { period: "sunset", label: "sunset golden hour" };
  if (hour >= 20 && hour < 23) return { period: "evening", label: "evening" };
  return { period: "late-night", label: "late night" };
}

/**
 * Record a played track to local listening patterns and time profiles
 */
export function recordListeningHistory(track: Track, username?: string): void {
  if (!track || !track.title) return;

  try {
    // 1. Sliding window of recent tracks (up to 50 tracks)
    const recentKey = "aero-recent-tracks";
    const recentJson = localStorage.getItem(recentKey);
    let recent: Track[] = recentJson ? JSON.parse(recentJson) : [];
    recent = [track, ...recent.filter(t => t.id !== track.id)].slice(0, 50);
    localStorage.setItem(recentKey, JSON.stringify(recent));

    // 2. Genre history (up to 30 genres)
    if (track.genre) {
      const genreKey = "aero-playback-genre-history";
      const genreJson = localStorage.getItem(genreKey);
      let genres: string[] = genreJson ? JSON.parse(genreJson) : [];
      genres.push(track.genre.toLowerCase());
      if (genres.length > 30) genres = genres.slice(-30);
      localStorage.setItem(genreKey, JSON.stringify(genres));
    }

    // 3. Time-of-day listening profile
    const { period } = getCurrentTimePeriod();
    const timeKey = "aero-time-listening-profile";
    const timeJson = localStorage.getItem(timeKey);
    const timeProfile: TimeListeningProfile = timeJson ? JSON.parse(timeJson) : {};

    if (!timeProfile[period]) {
      timeProfile[period] = { genres: {}, artists: {} };
    }

    const periodData = timeProfile[period];
    if (track.artist) {
      for (const art of splitArtists(track.artist)) {
        if (art) periodData.artists[art] = (periodData.artists[art] || 0) + 1;
      }
    }
    if (track.genre) {
      const g = track.genre.toLowerCase().trim();
      periodData.genres[g] = (periodData.genres[g] || 0) + 1;
    }

    localStorage.setItem(timeKey, JSON.stringify(timeProfile));
  } catch (e) {
    console.warn("[recommendationEngine] Failed to record listening history:", e);
  }
}

/**
 * Compute the comprehensive user listening profile
 */
export function getUserListeningProfile(username?: string, likedTracks: Track[] = []): UserListeningProfile {
  const { period, label: periodLabel } = getCurrentTimePeriod();
  const dayName = new Date().toLocaleDateString("en-US", { weekday: "long" }).toLowerCase();

  let topArtists: string[] = [];
  let topGenres: string[] = [];
  let recentTracks: Track[] = [];
  let recentGenres: string[] = [];
  let timePreferredGenre = "";
  let timePreferredArtist = "";

  try {
    // 1. Read cumulative ListeningStats
    const statsKey = username ? `aero-listening-stats_${username}` : "aero-listening-stats_guest";
    const statsJson = localStorage.getItem(statsKey) || localStorage.getItem("aero-listening-stats");
    const stats: ListeningStats | null = statsJson ? JSON.parse(statsJson) : null;

    // 2. Read recent tracks
    const recentJson = localStorage.getItem("aero-recent-tracks");
    if (recentJson) {
      recentTracks = JSON.parse(recentJson);
    }

    // 3. Read recent genres
    const genreHistoryJson = localStorage.getItem("aero-playback-genre-history");
    if (genreHistoryJson) {
      recentGenres = JSON.parse(genreHistoryJson);
    }

    // 4. Compute top artists with play-count ranking + liked artist boosting
    const artistScores: Record<string, number> = {};

    if (stats?.artistPlays) {
      Object.entries(stats.artistPlays).forEach(([art, count]) => {
        artistScores[art] = (artistScores[art] || 0) + count * 2;
      });
    }

    // Boost artists from liked tracks
    likedTracks.forEach(t => {
      if (t.artist) {
        artistScores[t.artist] = (artistScores[t.artist] || 0) + 3;
      }
    });

    // Boost recently played artists
    recentTracks.slice(0, 15).forEach((t, idx) => {
      if (t.artist) {
        artistScores[t.artist] = (artistScores[t.artist] || 0) + (15 - idx);
      }
    });

    topArtists = Object.entries(artistScores)
      .sort((a, b) => b[1] - a[1])
      .map(([art]) => art)
      .filter(Boolean);

    // 5. Compute top genres with play-count ranking + recent history
    const genreScores: Record<string, number> = {};

    if (stats?.genrePlays) {
      Object.entries(stats.genrePlays).forEach(([g, count]) => {
        const cleanG = g.toLowerCase().trim();
        genreScores[cleanG] = (genreScores[cleanG] || 0) + count * 2;
      });
    }

    recentGenres.forEach((g, idx) => {
      const cleanG = g.toLowerCase().trim();
      genreScores[cleanG] = (genreScores[cleanG] || 0) + 1.5;
    });

    likedTracks.forEach(t => {
      if (t.genre) {
        const cleanG = t.genre.toLowerCase().trim();
        genreScores[cleanG] = (genreScores[cleanG] || 0) + 2;
      }
    });

    topGenres = Object.entries(genreScores)
      .sort((a, b) => b[1] - a[1])
      .map(([g]) => g)
      .filter(Boolean);

    // 6. Time of day preference
    const timeJson = localStorage.getItem("aero-time-listening-profile");
    if (timeJson) {
      const timeProfile: TimeListeningProfile = JSON.parse(timeJson);
      const currentPeriodData = timeProfile[period];
      if (currentPeriodData) {
        const sortedPeriodGenres = Object.entries(currentPeriodData.genres || {}).sort((a, b) => b[1] - a[1]);
        if (sortedPeriodGenres[0]) timePreferredGenre = sortedPeriodGenres[0][0];

        const sortedPeriodArtists = Object.entries(currentPeriodData.artists || {}).sort((a, b) => b[1] - a[1]);
        if (sortedPeriodArtists[0]) timePreferredArtist = sortedPeriodArtists[0][0];
      }
    }
  } catch (e) {
    console.warn("[recommendationEngine] Error computing listening profile:", e);
  }

  // Fallbacks if user is brand new
  if (!timePreferredGenre) {
    timePreferredGenre = topGenres[0] || (period === "late-night" ? "lofi" : period === "afternoon" ? "pop" : "acoustic");
  }
  if (!timePreferredArtist) {
    timePreferredArtist = topArtists[0] || "";
  }

  return {
    topArtists,
    topGenres,
    recentTracks,
    recentGenres,
    timePeriod: period,
    timePeriodLabel: periodLabel,
    dayName,
    timePreferredGenre,
    timePreferredArtist
  };
}

/**
 * Generate dynamic Spotify-style Daylist metadata that morphs throughout the day
 * based on the user's listening habits.
 */
export function getDaylistMeta(profile: UserListeningProfile): DaylistMeta {
  const { timePeriod, timePeriodLabel, dayName, timePreferredGenre, topArtists, topGenres } = profile;

  // Map genre / time of day to vibrant Spotify-style micro-genre descriptors
  const moodAdjectives: Record<string, string[]> = {
    "early-morning": ["peaceful acoustic", "warm sunrise", "ambient meditation", "gentle waking", "coffee shop indie"],
    "morning": ["energetic morning", "motivational synth", "fresh beats", "bright pop", "breezy rhythm"],
    "afternoon": ["upbeat cardio", "hyper focus", "sunny drive", "pulsating tempo", "vibrant groove"],
    "sunset": ["golden hour", "warm sunset melodies", "twilight chill", "indie dusk", "cinematic breeze"],
    "evening": ["evening acoustic", "chill mood", "unwind rhythm", "melodic evening", "smooth flow"],
    "late-night": ["midnight lofi", "deep nocturnal", "quiet midnight", "dreamy ambient", "after hours"]
  };

  const periodAdjectives = moodAdjectives[timePeriod] || moodAdjectives.morning;
  const moodTheme = periodAdjectives[Math.floor(Math.abs(dayName.length + timePreferredGenre.length) % periodAdjectives.length)];

  // Formulate the iconic Spotify lowercase daylist title:
  // e.g. "tamil melodies monday afternoon", "synthwave pop friday evening"
  let genreTitlePart = timePreferredGenre || topGenres[0] || "melodies";
  if (genreTitlePart.length > 15) {
    genreTitlePart = genreTitlePart.split(/\s+/)[0];
  }

  // Capitalize genre display cleanly or keep signature lowercase
  const daylistTitle = `${genreTitlePart} ${moodTheme} ${dayName} ${timePeriodLabel}`.toLowerCase();

  // Vibrant gradient covers representing time-of-day phases
  const gradients: Record<string, string> = {
    "early-morning": "bg-gradient-to-tr from-amber-600 via-orange-400 to-yellow-200",
    "morning": "bg-gradient-to-tr from-cyan-500 via-emerald-400 to-yellow-300",
    "afternoon": "bg-gradient-to-tr from-blue-600 via-indigo-500 to-cyan-300",
    "sunset": "bg-gradient-to-tr from-rose-600 via-amber-500 to-violet-400",
    "evening": "bg-gradient-to-tr from-violet-700 via-purple-600 to-indigo-400",
    "late-night": "bg-gradient-to-tr from-slate-950 via-indigo-950 to-blue-900"
  };

  const gradient = gradients[timePeriod] || gradients.morning;

  // Build rich description
  const artistsMention = topArtists.slice(0, 3).join(", ");
  const description = artistsMention
    ? `Your personalized ${dayName} ${timePeriodLabel} soundtrack: ${moodTheme} and ${genreTitlePart} vibes featuring ${artistsMention} and fresh related recommendations.`
    : `Your personalized ${dayName} ${timePeriodLabel} soundtrack: ${moodTheme} and ${genreTitlePart} hits tailored for you.`;

  return {
    title: daylistTitle,
    badge: `${dayName} ${timePeriodLabel}`,
    description,
    gradient,
    moodTheme
  };
}

/**
 * Generate metadata for Daily Mix 1 and Daily Mix 2 tailored to user clusters
 */
export function getDailyMixMeta(profile: UserListeningProfile): {
  mix1: { title: string; subtitle: string; description: string; query: string };
  mix2: { title: string; subtitle: string; description: string; query: string };
} {
  const { topArtists, topGenres } = profile;

  // Cluster 1: Primary top artist & primary genre
  const artist1 = topArtists[0] || "Top Artists";
  const artist2 = topArtists[1] || "";
  const genre1 = topGenres[0] || "Pop";

  const mix1Title = artist2 ? `Daily Mix 1: ${artist1} & ${artist2}` : `Daily Mix 1: ${artist1}`;
  const mix1Desc = `Your favorite ${genre1} tracks mixed with fresh discoveries from ${artist1} and similar artists.`;
  const mix1Query = artist2 ? `${artist1} ${artist2} ${genre1}` : `${artist1} ${genre1}`;

  // Cluster 2: Secondary artist & secondary genre
  const artist3 = topArtists[2] || topArtists[1] || "Acoustic Chill";
  const artist4 = topArtists[3] || "";
  const genre2 = topGenres[1] || (genre1 === "pop" ? "lofi" : "acoustic");

  const mix2Title = artist4 ? `Daily Mix 2: ${artist3} & ${artist4}` : `Daily Mix 2: ${artist3}`;
  const mix2Desc = `Downtempo & melodic ${genre2} selections centered around ${artist3} and related favorites.`;
  const mix2Query = artist4 ? `${artist3} ${artist4} ${genre2}` : `${artist3} ${genre2}`;

  return {
    mix1: { title: mix1Title, subtitle: `Daily Mix 1 • ${genre1.toUpperCase()}`, description: mix1Desc, query: mix1Query },
    mix2: { title: mix2Title, subtitle: `Daily Mix 2 • ${genre2.toUpperCase()}`, description: mix2Desc, query: mix2Query }
  };
}
