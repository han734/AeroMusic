import { useState, useEffect, useMemo } from "react";
import { appToast } from "./ToastProvider";
import { Play, Pause, Heart, Clock, Music, Sparkles, Download, Check, Trash2, TrendingUp, Globe, MapPin, Compass, Flame, FolderArchive, FileDown, CheckCircle, Radio, Camera, Sliders, Volume2, Zap, Layers, RefreshCw, ExternalLink, Lock, Unlock, ListPlus, ListChecks, Pencil, Copy, ArrowUp, ArrowDown, Search, X } from "lucide-react";
import { exportPlaylistAsM3U, exportPlaylistAsZIP } from "../lib/exportUtils";
import { Track, Playlist } from "../types";
import { aeroFetch, saveApiBaseUrl, getPlaceholderUrl, getApiBaseUrl } from "../lib/api";
import { getUserListeningProfile, getDaylistMeta, getDailyMixMeta } from "../lib/recommendationEngine";
import { ytMusicGetCurated, ytMusicGetCharts, ytMusicSearchSongs, ytMusicGetTrackRadio } from "../lib/ytMusicService";
import { useAllowExplicit, filterExplicitTracks } from "../lib/contentFilter";
import ExplicitBadge from "./ExplicitBadge";
import ArtistLinks from "./ArtistLinks";
import { getBrandedCuratedCover } from "../lib/curatedCovers";
import { getActiveOccasion, generateOccasionCoverSvg, type OccasionPlaylist } from "../lib/seasonalEvents";
import AuthPanel from "./AuthPanel";

interface EQSliders {
  hz60: number;
  hz230: number;
  hz910: number;
  hz4k: number;
  hz14k: number;
}

const PRESETS: Record<string, EQSliders> = {
  flat: { hz60: 0, hz230: 0, hz910: 0, hz4k: 0, hz14k: 0 },
  bass: { hz60: 8, hz230: 5, hz910: 1, hz4k: 0, hz14k: -2 },
  acoustic: { hz60: 2, hz230: 1, hz910: 3, hz4k: 4, hz14k: 5 },
  electronic: { hz60: 6, hz230: 2, hz910: -1, hz4k: 3, hz14k: 6 },
  classical: { hz60: 4, hz230: 3, hz910: 1, hz4k: 2, hz14k: 4 },
  vocal: { hz60: -3, hz230: -1, hz910: 4, hz4k: 5, hz14k: 2 }
};


interface HomeDashboardProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  onTrackSelect: (track: Track, tracksContext: Track[]) => void;
  onPlayPauseToggle: () => void;
  catalog: Track[];
  selectedPlaylist: Playlist | null;
  likedTracks: Track[];
  onToggleLike: (track: Track) => void;
  onSelectPlaylist: (playlist: Playlist) => void;
  setActiveTab: (tab: string) => void;
  downloadedTracks: Track[];
  onDownloadTrack: (track: Track) => void;
  onDeleteDownloadedTrack?: (track: Track) => void;
  onDownloadTracksBulk?: (tracks: Track[], sourceName: string) => void;
  playlists: Playlist[];
  newReleases: Track[];
  onArtistClick?: (artistName: string) => void;
  onAlbumClick?: (albumName: string, artistName: string, thumbnail?: string) => void;
  playlistTrackIds?: Set<string>;
  onAddToPlaylist?: (track: Track) => void;
  onRemoveTrackFromPlaylist?: (playlistId: string, trackId: string) => void;
  onUpdatePlaylist?: (playlistId: string, updates: { name?: string; description?: string; coverUrl?: string }) => void;
  onMoveTrackInPlaylist?: (playlistId: string, fromIndex: number, toIndex: number) => void;
  onDuplicatePlaylist?: (playlist: Playlist) => void;
  currentUser: { username: string; avatar: string } | null;
  onLogout: () => void;
}

export default function HomeDashboard({
  currentTrack,
  isPlaying,
  onTrackSelect,
  onPlayPauseToggle,
  catalog,
  selectedPlaylist,
  likedTracks,
  onToggleLike,
  onSelectPlaylist,
  setActiveTab,
  downloadedTracks,
  onDownloadTrack,
  onDeleteDownloadedTrack,
  onDownloadTracksBulk,
  playlists,
  newReleases,
  onArtistClick,
  onAlbumClick,
  playlistTrackIds,
  onAddToPlaylist,
  onRemoveTrackFromPlaylist,
  onUpdatePlaylist,
  onMoveTrackInPlaylist,
  onDuplicatePlaylist,
  currentUser,
  onLogout,
}: HomeDashboardProps) {
  const [exploreTab, setExploreTab] = useState<"charts" | "artists" | "genres" | "languages" | "suggestions">("charts");
  const allowExplicit = useAllowExplicit();
  const [isExportingZip, setIsExportingZip] = useState<string | null>(null);
  const [activeHeroIdx, setActiveHeroIdx] = useState(0);
  const [showAllCategory, setShowAllCategory] = useState<string | null>(null);
  const [playlistCovers, setPlaylistCovers] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem("aero-ytm-playlist-covers") || "{}");
    } catch {
      return {};
    }
  });

  const getCuratedCover = (id: string, fallback = "") =>
    getBrandedCuratedCover(id) || playlistCovers[id] || getPlaceholderUrl(fallback);

  useEffect(() => {
    const items = [
      // Top Release / Featured
      { id: "friday-new-releases", query: "Friday New Releases" },
      { id: "nmf-india", query: "New Music Friday India" },
      { id: "nmf-global", query: "New Music Friday Global" },
      { id: "nmf-release-radar", query: "Release Radar New Songs" },
      { id: "nmf-love-tamil", query: "Tamil Love Songs" },
      { id: "nmf-tamil", query: "Latest Tamil Hits" },
      { id: "nmf-malayalam", query: "Latest Malayalam Hits" },
      // Made for you & Mixes
      { id: "made-release-radar", query: "Release Radar New Songs" },
      { id: "made-discover-weekly", query: "Discover Weekly Indie Pop" },
      { id: "made-daily-mix-1", query: "Daily Mix Pop Hits" },
      { id: "made-daily-mix-2", query: "Daily Mix Bollywood" },
      { id: "mix-hype", query: "Hype Motivation Workout Hits" },
      { id: "mix-quiet", query: "Quiet Acoustic Chill Mix" },
      { id: "mix-workout", query: "Fun Workout Gym Mix" },
      { id: "mix-soft", query: "Soft Acoustic Melodies" },
      // Charts & Countries
      { id: "chart-india", query: "Top 50 India Trending" },
      { id: "chart-billboard", query: "Billboard Hot 100" },
      { id: "chart-viral", query: "Viral 50 Global Hits" },
      { id: "global-top-50", query: "Global Top 50 Hits" },
      { id: "global-viral-50", query: "Viral 50 Global Songs" },
      { id: "aero-top-20", query: "Top Trending Pop Hits 2026" },
      { id: "country-usa", query: "Top Songs USA Hits" },
      { id: "country-uk", query: "Top Songs UK Charts" },
      { id: "country-india", query: "Top Songs India Hits" },
      { id: "country-japan", query: "Top Songs Japan J-Pop" },
      { id: "country-france", query: "Top Songs France Pop" },
      // Artists
      { id: "artist-taylor-swift", query: "Taylor Swift" },
      { id: "artist-billie-eilish", query: "Billie Eilish" },
      { id: "artist-sabrina-carpenter", query: "Sabrina Carpenter" },
      { id: "artist-bts", query: "BTS" },
      { id: "artist-arijit-singh", query: "Arijit Singh" },
      { id: "artist-queen", query: "Queen Bohemian Rhapsody" },
      { id: "artist-yoasobi", query: "YOASOBI" },
      // Genres
      { id: "genre-pop", query: "Pop Hits" },
      { id: "genre-rock", query: "Classic Rock Anthems" },
      { id: "genre-hiphop", query: "Hip Hop Rap Hits" },
      { id: "genre-edm", query: "EDM Dance Hits" },
      { id: "genre-synthpop", query: "Synthwave Retro Hits" },
      { id: "genre-lofi", query: "Lofi Hip Hop Beats" },
      { id: "genre-indie", query: "Indie Rock Essentials" },
      { id: "genre-electronic", query: "Electronic Dance Music" },
      { id: "genre-workout", query: "Power Workout Beats" },
      { id: "genre-acoustic", query: "Acoustic Chill Songs" },
      // Languages & Regional
      { id: "lang-english", query: "Global English Pop Hits" },
      { id: "lang-spanish", query: "Spanish Latin Reggaeton Hits" },
      { id: "lang-kpop", query: "K-Pop Top Hits" },
      { id: "lang-jpop", query: "J-Pop Anime Hits" },
      { id: "lang-hindi", query: "Bollywood Hindi Hits" },
      { id: "lang-tamil", query: "Tamil Top Hits" },
      { id: "lang-telugu", query: "Telugu Top Hits" },
      { id: "lang-malayalam", query: "Malayalam Top Hits" },
      { id: "reg-tamil", query: "Tamil Kollywood Hits" },
      { id: "reg-hindi", query: "Bollywood Hindi Hits" },
      { id: "reg-punjabi", query: "Punjabi Pop Hits" },
      { id: "reg-telugu", query: "Telugu Cinema Hits" },
      { id: "reg-malayalam", query: "Malayalam Melody Hits" },
      { id: "reg-kpop", query: "K-Pop Top Hits" },
      { id: "reg-jpop", query: "J-Pop Anime Hits" },
      { id: "reg-latin", query: "Latin Reggaeton Hits" },
      // Moods
      { id: "mood-chill", query: "Chill Acoustic Vibes" },
      { id: "mood-workout", query: "Workout Gym Motivation" },
      { id: "mood-party", query: "Party Dance Hits" },
      { id: "mood-focus", query: "Deep Focus Instrumental" },
      { id: "mood-sleep", query: "Ambient Sleep Music" },
      { id: "mood-drive", query: "Night Drive Synthpop" },
      { id: "mood-romance", query: "Romantic Love Songs" },
      { id: "mood-sad", query: "Sad Acoustic Ballads" },
      { id: "daylist", query: "Trending Mix 2026" },
      { id: "discover-weekly", query: "Indie Pop Discover" },
    ];
    // Only fetch remote artwork for items without a branded curated SVG cover (e.g. artist portraits)
    const remoteItems = items.filter((item) => !getBrandedCuratedCover(item.id));
    const CHUNK_SIZE = 12;
    let cancelled = false;
    for (let i = 0; i < remoteItems.length; i += CHUNK_SIZE) {
      const chunk = remoteItems.slice(i, i + CHUNK_SIZE);
      aeroFetch("/api/playlist-covers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: chunk }),
        timeout: 35000,
      })
        .then((r) => r.json())
        .then((data) => {
          if (cancelled) return;
          if (data?.success && data?.covers && Object.keys(data.covers).length > 0) {
            setPlaylistCovers((prev) => {
              const next = { ...prev, ...data.covers };
              try { localStorage.setItem("aero-ytm-playlist-covers", JSON.stringify(next)); } catch {}
              return next;
            });
          }
        })
        .catch(() => {});
    }
    return () => { cancelled = true; };
  }, []);
  const [enrichedCovers, setEnrichedCovers] = useState<Record<string, string>>({});

  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [eqEnabled, setEqEnabled] = useState<boolean>(true);
  const [eqPreset, setEqPreset] = useState<string>("flat");
  const [sliders, setSliders] = useState<EQSliders>({
    hz60: 0,
    hz230: 0,
    hz910: 0,
    hz4k: 0,
    hz14k: 0
  });
  const [crossfade, setCrossfade] = useState<number>(4);
  const [audioQuality, setAudioQuality] = useState<string>("high");
  const [downloadQuality, setDownloadQuality] = useState<string>("ultra");
  const [apiEndpoint, setApiEndpoint] = useState<string>("");
  const [isSaved, setIsSaved] = useState<boolean>(false);

  // Dynamic user listening profile & personalized playlist metadata
  const listeningProfile = useMemo(
    () => getUserListeningProfile(currentUser?.username, likedTracks),
    [currentUser, likedTracks, currentTrack]
  );
  const daylistMeta = useMemo(() => getDaylistMeta(listeningProfile), [listeningProfile]);
  const dailyMixMeta = useMemo(() => getDailyMixMeta(listeningProfile), [listeningProfile]);

  // Load settings on mount
  useEffect(() => {
    try {
      const storedEqEnabled = localStorage.getItem("setting-eq-enabled");
      if (storedEqEnabled !== null) setEqEnabled(storedEqEnabled === "true");

      const storedEqPreset = localStorage.getItem("setting-eq-preset");
      if (storedEqPreset) setEqPreset(storedEqPreset);

      const storedSliders = localStorage.getItem("setting-eq-sliders");
      if (storedSliders) setSliders(JSON.parse(storedSliders));

      const storedCrossfade = localStorage.getItem("setting-crossfade");
      if (storedCrossfade) setCrossfade(parseInt(storedCrossfade, 10));

      const storedAudioQ = localStorage.getItem("setting-audio-quality");
      if (storedAudioQ) setAudioQuality(storedAudioQ);

      const storedDownloadQ = localStorage.getItem("setting-download-quality");
      if (storedDownloadQ) setDownloadQuality(storedDownloadQ);

      setApiEndpoint(localStorage.getItem("aero-api-endpoint") || "");
    } catch (e) {
      console.warn("Failed to load settings in HomeDashboard:", e);
    }
  }, []);

  const saveSettings = (key: string, value: any) => {
    try {
      localStorage.setItem(key, typeof value === "object" ? JSON.stringify(value) : String(value));
      // Dispatch custom event to notify player instantly
      window.dispatchEvent(new Event("aero-settings-updated"));
    } catch (e) {
      console.error(e);
    }
  };

  const handleSliderChange = (band: keyof EQSliders, val: number) => {
    const updated = { ...sliders, [band]: val };
    setSliders(updated);
    saveSettings("setting-eq-sliders", updated);
    // Custom presets are no longer flat/bass/etc
    setEqPreset("custom");
    saveSettings("setting-eq-preset", "custom");
  };

  const handlePresetChange = (presetName: string) => {
    setEqPreset(presetName);
    saveSettings("setting-eq-preset", presetName);
    if (PRESETS[presetName]) {
      const presetValues = PRESETS[presetName];
      setSliders(presetValues);
      saveSettings("setting-eq-sliders", presetValues);
    }
  };

  const handleSaveApiEndpoint = () => {
    saveApiBaseUrl(apiEndpoint);
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 2000);
    window.dispatchEvent(new Event("aero-settings-updated"));
  };

  const getDaylistSubtitle = () => {
    return daylistMeta.description;
  };

  const getNewMusicFridayHeader = (date: Date) => {
    const day = date.getDay(); // 0 is Sunday, 5 is Friday, 6 is Saturday
    if (day === 5) return "It's New Music Friday!";
    if (day === 6 || day === 0) return "Weekend Playlist Radar";
    if (day === 1) return "Monday Motivation Radar";
    return "Fresh Mid-Week Beats";
  };

  const getPersonalizedSectionTitle = (date: Date) => {
    const month = date.getMonth(); // 0-indexed
    const day = date.getDate();
    const dayName = date.toLocaleDateString("en-US", { weekday: "long" });
    const hour = date.getHours();
    
    let timeOfDay = "evening";
    if (hour >= 5 && hour < 12) timeOfDay = "morning";
    else if (hour >= 12 && hour < 17) timeOfDay = "afternoon";
    else if (hour >= 17 && hour < 22) timeOfDay = "evening";
    else timeOfDay = "night";

    // --- Special Calendar Dates (Major, Minor Days & Founder's Birthday) ---
    if (month === 0 && day === 1) return "Ring in the New Year 🎆";
    if (month === 1 && day === 14) return "Valentine's Love Anthems ❤️";
    if (month === 2 && day === 3) return "Color your day with Holi beats 🎨";
    if (month === 3 && day === 22) return "Acoustic vibes for Earth Day 🌍";
    if (month === 4 && day === 13) return "Happy Birthday to our Founder! 🎂🎈";
    if (month === 5 && day === 21) return "Celebrate World Music Day 🎵";
    if (month === 6 && day === 1) return "Calculated beats for Chartered Accountants 📊";
    if (month === 8 && day === 5) return "Inspiring tunes for Teachers 📚";
    if (month === 8 && day === 15) return "Innovative logic beats for Engineers 🛠️";
    if (month === 9 && day === 31) return "Spooky Halloween Beats 🎃";
    if (month === 10 && day === 8) return "Light up your Diwali 🪔";
    if (month === 10 && day === 9) return "Diwali Celebrations Fresh Mix 🪔";
    if (month === 11 && (day === 24 || day === 25)) return "Festive Christmas Melodies 🎄";
    if (month === 11 && day === 31) return "Count down to 2027 🥂";

    return `Soundtrack your ${dayName} ${timeOfDay}`;
  };

  // Shared async helpers for fetching tracks from the live database
  const fetchCuratedTracks = async (query: string, limit = 25) => {
    try {
      const res = await aeroFetch(`/api/curated?query=${encodeURIComponent(query)}&limit=${limit}`);
      const data = await res.json();
      if (data.success && data.tracks && data.tracks.length > 0) {
        return data.tracks;
      }
    } catch (e) {
      console.warn(`Failed to fetch curated query ${query} from server:`, e);
    }

    // Direct YouTube Music client fallback
    try {
      const ytTracks = await ytMusicGetCurated(query, limit);
      if (ytTracks.length > 0) return ytTracks;
    } catch (err) {}
    return catalog.slice(0, limit);
  };

  const fetchChartTracks = async (country: string, limit = 30) => {
    try {
      const res = await aeroFetch(`/api/charts?country=${country}&limit=${limit}`);
      const data = await res.json();
      if (data.success && data.tracks && data.tracks.length > 0) {
        return data.tracks;
      }
    } catch (e) {
      console.warn(`Failed to fetch chart country ${country} from server:`, e);
    }

    // Direct YouTube Music client fallback
    try {
      const ytTracks = await ytMusicGetCharts(country, limit);
      if (ytTracks.length > 0) return ytTracks;
    } catch (err) {}
    return catalog.slice(0, limit);
  };

  const fetchPersonalizedTracks = async (options?: {
    playlistType?: string;
    vibe?: string;
    seedQuery?: string;
    limit?: number;
  } | number): Promise<Track[]> => {
    try {
      const opts = typeof options === "number" ? { limit: options } : options || {};
      const res = await aeroFetch("/api/recommendations/personalized", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          likedTracks,
          currentTrack,
          topArtists: listeningProfile.topArtists,
          topGenres: listeningProfile.topGenres,
          recentTracks: listeningProfile.recentTracks,
          timeOfDay: listeningProfile.timePeriod,
          playlistType: opts.playlistType || "default",
          vibe: opts.vibe,
          seedQuery: opts.seedQuery,
          limit: opts.limit || 30,
          allowExplicit
        })
      });
      const data = await res.json();
      if (data.success && data.tracks && data.tracks.length > 0) {
        return filterExplicitTracks(data.tracks as Track[], allowExplicit);
      }
    } catch (e) {
      console.warn("Failed to fetch personalized tracks from server:", e);
    }

    // Direct YouTube Music client fallback
    try {
      const opts = typeof options === "number" ? { limit: options } : options || {};
      if (currentTrack?.id) {
        const radio = await ytMusicGetTrackRadio(currentTrack.id, opts.limit || 30);
        if (radio.length > 0) return filterExplicitTracks(radio as unknown as Track[], allowExplicit);
      }
      const query = opts.seedQuery || (listeningProfile.topArtists[0] ? `${listeningProfile.topArtists[0]} songs` : "Top Trending Hits");
      return filterExplicitTracks((await ytMusicSearchSongs(query, opts.limit || 30)) as unknown as Track[], allowExplicit);
    } catch (err) {
      return [];
    }
  };

  // Synchronize dynamic playlists regularly and personalize them based on current track
  const syncPlaylist = async (playlistId: string) => {
    let tracks: Track[] = [];
    switch (playlistId) {
      case "friday-new-releases":
        tracks = newReleases;
        break;
      case "global-top-50":
        tracks = await fetchChartTracks("us", 50);
        break;
      case "global-viral-50":
        const tempTracks = await fetchChartTracks("us", 50);
        tracks = [...tempTracks].reverse();
        break;
      case "aero-top-20":
        tracks = catalog.slice(0, 20);
        break;
      case "country-usa":
        tracks = await fetchChartTracks("us", 30);
        break;
      case "country-uk":
        tracks = await fetchChartTracks("gb", 30);
        break;
      case "country-india":
        tracks = await fetchChartTracks("in", 50);
        break;
      case "country-japan":
        tracks = await fetchChartTracks("jp", 30);
        break;
      case "country-france":
        tracks = await fetchChartTracks("fr", 30);
        break;

      // Artist Curated Playlists
      case "artist-taylor-swift":
        tracks = await fetchCuratedTracks("Taylor Swift", 30);
        break;
      case "artist-billie-eilish":
        tracks = await fetchCuratedTracks("Billie Eilish", 30);
        break;
      case "artist-sabrina-carpenter":
        tracks = await fetchCuratedTracks("Sabrina Carpenter", 30);
        break;
      case "artist-bts":
        tracks = await fetchCuratedTracks("BTS", 30);
        break;
      case "artist-arijit-singh":
        tracks = await fetchCuratedTracks("Arijit Singh", 30);
        break;
      case "artist-queen":
        tracks = await fetchCuratedTracks("Queen", 30);
        break;
      case "artist-yoasobi":
        tracks = await fetchCuratedTracks("YOASOBI", 30);
        break;

      // Genre Playlists
      case "genre-pop":
        tracks = await fetchCuratedTracks("Pop Hits", 30);
        break;
      case "genre-rock":
        tracks = await fetchCuratedTracks("Rock Classics", 30);
        break;
      case "genre-hiphop":
        tracks = await fetchCuratedTracks("Hip Hop", 30);
        break;
      case "genre-edm":
        tracks = await fetchCuratedTracks("EDM", 30);
        break;
      case "genre-lofi":
        tracks = await fetchCuratedTracks("Lofi Beats", 30);
        break;

      // Language Playlists
      case "lang-english":
        tracks = await fetchCuratedTracks("Billboard Hits", 30);
        break;
      case "lang-spanish":
        tracks = await fetchCuratedTracks("Latin Hits", 30);
        break;
      case "lang-kpop":
        tracks = await fetchCuratedTracks("K-Pop", 30);
        break;
      case "lang-jpop":
        tracks = await fetchCuratedTracks("J-Pop", 30);
        break;
      case "lang-hindi":
        tracks = await fetchCuratedTracks("Bollywood Hits", 30);
        break;
      case "lang-tamil":
        tracks = await fetchCuratedTracks("Tamil Hits", 30);
        break;
      case "lang-telugu":
        tracks = await fetchCuratedTracks("Telugu Hits", 30);
        break;
      case "lang-malayalam":
        tracks = await fetchCuratedTracks("Malayalam Hits", 30);
        break;

      // Dynamic Personal Playlists
      case "daylist":
        tracks = await fetchPersonalizedTracks({ playlistType: "daylist", limit: 35 });
        break;
      case "mix-hype":
        tracks = await fetchPersonalizedTracks({ playlistType: "vibe-mix", vibe: "hype", limit: 30 });
        break;
      case "mix-quiet":
        tracks = await fetchPersonalizedTracks({ playlistType: "vibe-mix", vibe: "quiet", limit: 30 });
        break;
      case "mix-workout":
        tracks = await fetchPersonalizedTracks({ playlistType: "vibe-mix", vibe: "workout", limit: 30 });
        break;
      case "mix-soft":
        tracks = await fetchPersonalizedTracks({ playlistType: "vibe-mix", vibe: "soft", limit: 30 });
        break;
      case "made-discover-weekly":
      case "discover-weekly":
        tracks = await fetchPersonalizedTracks({ playlistType: "discover-weekly", limit: 30 });
        break;
      case "made-daily-mix-1":
        tracks = await fetchPersonalizedTracks({ playlistType: "daily-mix-1", limit: 25 });
        break;
      case "made-daily-mix-2":
        tracks = await fetchPersonalizedTracks({ playlistType: "daily-mix-2", limit: 25 });
        break;
      case "made-release-radar":
        tracks = newReleases.slice(0, 20);
        break;
      default:
        return; // Don't sync static collections like Liked or Downloaded
    }

    if (tracks.length > 0 && selectedPlaylist) {
      onSelectPlaylist({
        ...selectedPlaylist,
        tracks
      });
    }
  };

  // Re-sync selected playlist when current track changes (reactive personalization)
  useEffect(() => {
    if (selectedPlaylist && selectedPlaylist.id !== "liked-songs" && selectedPlaylist.id !== "downloaded-songs") {
      syncPlaylist(selectedPlaylist.id);
    }
  }, [currentTrack]);

  // Periodic background sync every 3 minutes to keep playlist fresh without draining resources
  useEffect(() => {
    const timer = setInterval(() => {
      if (selectedPlaylist && selectedPlaylist.id !== "liked-songs" && selectedPlaylist.id !== "downloaded-songs") {
        syncPlaylist(selectedPlaylist.id);
      }
    }, 180000);
    return () => clearInterval(timer);
  }, [selectedPlaylist]);

  const handleExportM3U = async (playlistName: string, tracks: Track[]) => {
    if (tracks.length === 0) {
      appToast("This playlist has no tracks to export.", "warning");
      return;
    }
    try {
      const savedPath = await exportPlaylistAsM3U(playlistName, tracks);
      if (savedPath) appToast(`Saved M3U playlist to ${savedPath}`, "success");
    } catch (err) {
      console.error("M3U export failed:", err);
      appToast("Failed to export M3U playlist.", "error");
    }
  };

  const handleExportZIP = async (playlistName: string, tracks: Track[]) => {
    if (tracks.length === 0) {
      appToast("This playlist has no tracks to export.", "warning");
      return;
    }

    setIsExportingZip(playlistName);
    try {
      const { savedPath, includedAudioCount } = await exportPlaylistAsZIP(playlistName, tracks, downloadedTracks);
      if (savedPath) {
        appToast(`Saved ZIP (${includedAudioCount}/${tracks.length} audio tracks) to ${savedPath}`, "success", 4500);
      }
    } catch (err) {
      console.error("Zipping failed:", err);
      appToast("Failed to compile ZIP archive.", "error");
    } finally {
      setIsExportingZip(null);
    }
  };

  // Get time-based greeting
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good Morning";
    if (hour < 18) return "Good Afternoon";
    return "Good Evening";
  };

  const activeOccasion = useMemo(() => getActiveOccasion(), []);
  const [loadingOccasionId, setLoadingOccasionId] = useState<string | null>(null);
  const handleOpenOccasionPlaylist = async (pl: OccasionPlaylist) => {
    if (loadingOccasionId) return;
    setLoadingOccasionId(pl.id);
    try {
      let tracks = await fetchCuratedTracks(pl.query, 25);
      if (!tracks || tracks.length === 0) {
        try {
          const res = await aeroFetch("/api/search", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query: pl.query }),
          });
          const data = await res.json();
          if (data?.success && Array.isArray(data.results)) {
            tracks = data.results.slice(0, 25);
          }
        } catch {}
      }
      if (tracks && tracks.length > 0) {
        const mapped: Track[] = tracks.slice(0, 25).map((t) => ({
          id: t.id,
          title: t.title,
          artist: t.artist,
          album: t.album || pl.title,
          thumbnail: t.thumbnail || generateOccasionCoverSvg(pl),
          duration: t.duration || "3:30",
          genre: t.genre || "Music",
          isExplicit: t.isExplicit,
        }));
        onSelectPlaylist({
          id: pl.id,
          name: pl.title,
          description: `${activeOccasion.emoji} ${pl.subtitle}`,
          tracks: mapped,
          coverUrl: generateOccasionCoverSvg(pl),
        });
      } else {
        appToast(`Could not load tracks for "${pl.title}" right now.`, "warning");
      }
    } catch {
      appToast(`Failed to load "${pl.title}".`, "error");
    } finally {
      setLoadingOccasionId(null);
    }
  };

  const handleSelectCurated = async (id: string) => {
    let name = "Curated Selection";
    let description = "Expertly mixed and calibrated sounds.";
    let coverUrl = getCuratedCover(id);
    let tracks: Track[] = [];

    switch (id) {
      case "friday-new-releases":
        name = "Friday New Releases";
        description = "The top 50 new music releases, updated fresh every Friday.";
        coverUrl = newReleases[0]?.thumbnail || "";
        tracks = newReleases;
        break;
      case "nmf-india":
        name = "New Music Friday India";
        description = "The absolute latest and hottest new music releases from across India — Bollywood, Punjabi, Tamil, and more.";
        coverUrl = getCuratedCover(id);
        try {
          const nmfRes = await aeroFetch("/api/new-releases-india");
          const nmfData = await nmfRes.json();
          tracks = nmfData.success && nmfData.tracks?.length > 0 ? nmfData.tracks : [];
        } catch { tracks = []; }
        if (tracks.length === 0) {
          tracks = await fetchCuratedTracks("Trending Songs India", 30);
        }
        break;
      case "nmf-release-radar":
      case "nmf-global":
        name = "Release Radar";
        description = "The freshest global releases — top songs from US, UK, Australia and Canada right now.";
        coverUrl = getCuratedCover(id);
        try {
          const grRes = await aeroFetch("/api/new-releases-global");
          const grData = await grRes.json();
          tracks = grData.success && grData.tracks?.length > 0 ? grData.tracks : newReleases.slice(0, 30);
        } catch { tracks = newReleases.slice(0, 30); }
        if (tracks.length === 0) {
          tracks = await fetchCuratedTracks("Latest Global Music Hits", 30);
        }
        break;
      case "nmf-love-tamil":
        name = "Latest Love Tamil தமிழ்";
        description = "The ultimate romance compilation featuring the newest love tracks from Kollywood.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Tamil Love", 30);
        break;
      case "nmf-tamil":
        name = "Latest Tamil தமிழ்";
        description = "Fresh sounds and new releases from Kollywood, straight off the mixing board.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Tamil Hits", 35);
        break;
      case "nmf-malayalam":
        name = "Latest Malayalam";
        description = "Freshly compiled Malayalam cinema hits, indie discoveries, and melodic tunes.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Malayalam Hits", 30);
        break;
      case "daylist":
        name = daylistMeta.title;
        description = daylistMeta.description;
        coverUrl = getCuratedCover(id);
        tracks = await fetchPersonalizedTracks({ playlistType: "daylist", limit: 35 });
        break;
      case "mix-hype":
        name = "Hype Motivation Mix";
        description = `High energy, pulse-pounding tracks featuring ${listeningProfile.topArtists[0] || "top artists"} and workout rhythms.`;
        coverUrl = getCuratedCover(id);
        tracks = await fetchPersonalizedTracks({ playlistType: "vibe-mix", vibe: "hype", limit: 30 });
        break;
      case "mix-quiet":
        name = "Quiet Mix";
        description = `Relaxing acoustic tunes, down-tempos, and soft lofi beats matching your listening taste.`;
        coverUrl = getCuratedCover(id);
        tracks = await fetchPersonalizedTracks({ playlistType: "vibe-mix", vibe: "quiet", limit: 30 });
        break;
      case "mix-workout":
        name = "Fun Workout Mix";
        description = `Uplifting dance, tempo hits, and energetic beats inspired by your favorite artists.`;
        coverUrl = getCuratedCover(id);
        tracks = await fetchPersonalizedTracks({ playlistType: "vibe-mix", vibe: "workout", limit: 30 });
        break;
      case "mix-soft":
        name = "Soft Mix";
        description = `A gentle soundtrack of warm acoustics and quiet vocals aligned with your mood.`;
        coverUrl = getCuratedCover(id);
        tracks = await fetchPersonalizedTracks({ playlistType: "vibe-mix", vibe: "soft", limit: 30 });
        break;
      case "global-top-50":
        name = "Global Top 50";
        description = "Your weekly guide to the most played songs in the world.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchChartTracks("us", 50);
        break;
      case "global-viral-50":
      case "chart-viral":
        name = "Viral 50 - Global";
        description = "The most shared and talked-about tracks on the planet.";
        coverUrl = getCuratedCover(id);
        const tempTracks = await fetchChartTracks("us", 50);
        tracks = [...tempTracks].reverse();
        break;
      case "aero-top-20":
        name = "Aero Premium Top 20";
        description = "Listen to the tracks delivering the absolute highest bit depths and soundstage.";
        coverUrl = getCuratedCover(id);
        tracks = catalog.slice(0, 20);
        break;
      case "country-usa":
      case "chart-billboard":
        name = "Top Songs - United States";
        description = "Billboard chart leaders, stadium anthems, and the current sounds of America.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchChartTracks("us", 50);
        break;
      case "country-uk":
        name = "Top Songs - United Kingdom";
        description = "Indie hits, rock legends, and electronic beats leading the charts in the UK.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchChartTracks("gb", 30);
        break;
      case "country-india":
      case "chart-india":
        name = "Top Songs - India";
        description = "Desi chart leaders, Bollywood tunes, and regional hits.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchChartTracks("in", 50);
        break;
      case "country-japan":
        name = "Top Songs - Japan";
        description = "Vibrant synth chords, vintage drum loops, and Tokyo night driving soundscapes.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchChartTracks("jp", 30);
        break;
      case "country-france":
        name = "Top Songs - France";
        description = "Chic Paris house, energetic synthesizers, and French Riviera beats.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchChartTracks("fr", 30);
        break;

      // Artist Curated Playlists
      case "artist-taylor-swift":
        name = "Taylor Swift Essentials";
        description = "The absolute best of Taylor Swift, spanning her entire discography from country to synthpop.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Taylor Swift", 30);
        break;
      case "artist-billie-eilish":
        name = "Billie Eilish Essentials";
        description = "Immersive and atmospheric masterpieces from the iconic Billie Eilish.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Billie Eilish", 30);
        break;
      case "artist-sabrina-carpenter":
        name = "Sabrina Carpenter Essentials";
        description = "Sparkling pop hooks and vocal performances by Sabrina Carpenter.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Sabrina Carpenter", 30);
        break;
      case "artist-bts":
        name = "BTS Gold Collection";
        description = "The global K-Pop phenomenon's most popular tracks and record-breaking hits.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("BTS", 30);
        break;
      case "artist-arijit-singh":
        name = "Best of Arijit Singh";
        description = "Beautiful Indian love ballads and soulful vocal performances from Arijit Singh.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Arijit Singh", 30);
        break;
      case "artist-queen":
        name = "Queen Rock Anthems";
        description = "Classic rock masterpieces and stadium anthems from Freddie Mercury and Queen.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Queen", 30);
        break;
      case "artist-yoasobi":
        name = "YOASOBI Essentials";
        description = "Vibrant J-Pop songs and fast-tempo anime themes from the dynamic duo YOASOBI.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("YOASOBI", 30);
        break;

      // Genre Playlists
      case "genre-pop":
        name = "Pop Hits";
        description = "Top pop anthems and high-energy radio chart leaders.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Pop Hits", 30);
        break;
      case "genre-rock":
        name = "Rock Legends";
        description = "Driving guitars, heavy drums, and legendary rock-and-roll anthems.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Rock Classics", 30);
        break;
      case "genre-hiphop":
        name = "Hip-Hop & Rap";
        description = "Hard beats, rich bass, and top flows from the rap charts.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Hip Hop", 30);
        break;
      case "genre-edm":
        name = "Electronic Dance (EDM)";
        description = "Pulsating synths, festival drops, and progressive house rhythms.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("EDM", 30);
        break;
      case "genre-lofi":
        name = "Midnight Lo-Fi";
        description = "Relax, study, or wind down with dusty beats, smooth jazz chords, and cozy vinyl crackles.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Lofi Beats", 30);
        break;

      // Language Playlists
      case "lang-english":
        name = "Global English Hits";
        description = "The hottest English pop, rock, and urban hits leading the Billboard charts.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Billboard Hits", 30);
        break;
      case "lang-spanish":
        name = "Spanish & Latin Vibes";
        description = "Reggaeton, salsa, and latin pop rhythms that are taking over the world.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Latin Hits", 30);
        break;
      case "lang-kpop":
        name = "K-Pop Spotlight";
        description = "The most popular tracks and high-energy choreographic hits from Seoul.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("K-Pop", 30);
        break;
      case "lang-jpop":
        name = "J-Pop & Anime Classics";
        description = "Energetic anime openings, vocaloid themes, and city pop driving tracks.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("J-Pop", 30);
        break;
      case "lang-hindi":
      case "latest-hindi":
        name = "Hindi & Bollywood Anthems";
        description = "Top romantic ballads, cinematic tracks, and Indian pop classics.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Bollywood Hits", 30);
        break;
      case "lang-tamil":
      case "latest-tamil":
        name = "Tamil Top Hits";
        description = "Latest Kollywood hits, romantic numbers, and high-energy Tamil beats.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Tamil Hits", 30);
        break;
      case "lang-telugu":
        name = "Telugu Top Hits";
        description = "Billboard hits, commercial blockbusters, and melodious Telugu tracks.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Telugu Hits", 30);
        break;
      case "lang-malayalam":
      case "latest-malayalam":
        name = "Malayalam Top Hits";
        description = "Symphonic melodies, indie tracks, and popular cinema scores from Kerala.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Malayalam Hits", 30);
        break;

      // Personal Playlists
      case "made-discover-weekly":
      case "discover-weekly":
        name = "Discover Weekly";
        description = `Fresh discoveries and hidden gems tailored to your affinity for ${listeningProfile.topArtists.slice(0, 2).join(", ") || "music"} and ${listeningProfile.topGenres[0] || "your favorites"}.`;
        coverUrl = getCuratedCover(id);
        tracks = await fetchPersonalizedTracks({ playlistType: "discover-weekly", limit: 30 });
        break;
      case "made-daily-mix-1":
        name = dailyMixMeta.mix1.title;
        description = dailyMixMeta.mix1.description;
        coverUrl = getCuratedCover(id);
        tracks = await fetchPersonalizedTracks({ playlistType: "daily-mix-1", limit: 25 });
        break;
      case "made-daily-mix-2":
        name = dailyMixMeta.mix2.title;
        description = dailyMixMeta.mix2.description;
        coverUrl = getCuratedCover(id);
        tracks = await fetchPersonalizedTracks({ playlistType: "daily-mix-2", limit: 25 });
        break;
      case "made-release-radar":
        name = "Release Radar";
        description = "Catch brand new fresh tracks from artists you love, compiled this morning.";
        coverUrl = getCuratedCover(id);
        tracks = newReleases.length > 0 ? newReleases.slice(0, 20) : await fetchCuratedTracks("Latest Songs New Releases", 20);
        break;
      case "genre-synthpop":
        name = "Synthpop Dreams";
        description = "Synthesizers, driving beats, and atmospheric neon soundscapes curated for your auditory journey.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Synthpop Electronic", 30);
        break;

      case "genre-workout":
        name = "Power Run Beats";
        description = "High-bpm electronic anthems and heavy basslines to power up your workout routines.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Workout EDM", 30);
        break;
      case "genre-acoustic":
        name = "Acoustic Sunsets";
        description = "Warm acoustic guitars, gentle vocals, and peaceful folk tunes to brighten your day.";
        coverUrl = getCuratedCover(id);
        tracks = await fetchCuratedTracks("Soft Acoustic", 30);
        break;
    }

    if (tracks.length === 0) {
      tracks = (newReleases.length > 0 ? newReleases : catalog).slice(0, 25);
    }

    const compiledPlaylist: Playlist = {
      id,
      name,
      description,
      tracks,
      coverUrl
    };

    onSelectPlaylist(compiledPlaylist);
  };

  // Get time-based greeting

  const activePlaylistName = selectedPlaylist ? selectedPlaylist.name : "Featured Hits";
  const activePlaylistDesc = selectedPlaylist 
    ? selectedPlaylist.description 
    : "The most played tracks on AeroMusic, fresh off the charts.";
  
  const rawTracksToShow = selectedPlaylist 
    ? (selectedPlaylist.id === "liked-songs" 
        ? likedTracks 
        : (selectedPlaylist.id === "downloaded-songs" 
            ? downloadedTracks 
            : selectedPlaylist.tracks)) 
    : catalog;
  const tracksToShow = filterExplicitTracks(rawTracksToShow, allowExplicit).map((t) =>
    enrichedCovers[t.id] ? { ...t, thumbnail: enrichedCovers[t.id] } : t
  );

  // Lazily enrich missing/placeholder cover artwork for visible tracks in opened playlists
  useEffect(() => {
    if (!selectedPlaylist || !selectedPlaylist.tracks?.length) return;
    const candidates = selectedPlaylist.tracks
      .slice(0, 20)
      .filter((t) => (!t.thumbnail || t.thumbnail.includes("unsplash.com")) && !enrichedCovers[t.id]);
    if (candidates.length === 0) return;

    let cancelled = false;
    (async () => {
      for (let i = 0; i < candidates.length; i += 3) {
        if (cancelled) break;
        const batch = candidates.slice(i, i + 3);
        const updates: Record<string, string> = {};
        await Promise.all(
          batch.map(async (t) => {
            try {
              const q = `${t.title} ${t.artist}`.trim();
              const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=1`);
              if (!res.ok) return;
              const data = await res.json();
              const art = data?.results?.[0]?.artworkUrl100;
              if (art) updates[t.id] = String(art).replace("100x100bb", "300x300bb");
            } catch {}
          })
        );
        if (!cancelled && Object.keys(updates).length > 0) {
          setEnrichedCovers((prev) => ({ ...prev, ...updates }));
        }
      }
    })();

    return () => { cancelled = true; };
  }, [selectedPlaylist?.id]);

  const isTrackLiked = (track: Track) => {
    return likedTracks.some((t) => t.id === track.id);
  };

  const isCustomPlaylist = Boolean(selectedPlaylist && playlists.some((p) => p.id === selectedPlaylist.id));
  const [playlistSearch, setPlaylistSearch] = useState("");
  const [playlistSort, setPlaylistSort] = useState<"custom" | "title" | "artist" | "album" | "duration">("custom");
  const [isEditingPlaylist, setIsEditingPlaylist] = useState(false);
  const [editPlName, setEditPlName] = useState("");
  const [editPlDesc, setEditPlDesc] = useState("");
  const [editPlCover, setEditPlCover] = useState("");

  useEffect(() => {
    setPlaylistSearch("");
    setPlaylistSort("custom");
    setIsEditingPlaylist(false);
  }, [selectedPlaylist?.id]);

  const parseDurToSec = (dur?: string): number => {
    if (!dur) return 0;
    const parts = dur.trim().split(":").map((n) => parseInt(n, 10));
    if (parts.some((n) => Number.isNaN(n))) return 0;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
  };

  const totalPlaylistDurationLabel = useMemo(() => {
    const secs = tracksToShow.reduce((acc, t) => acc + parseDurToSec(t.duration), 0);
    if (secs <= 0) return "";
    const hrs = Math.floor(secs / 3600);
    const mins = Math.floor((secs % 3600) / 60);
    return hrs > 0 ? `${hrs} hr ${mins} min` : `${mins} min`;
  }, [tracksToShow]);

  const displayedTracks = useMemo(() => {
    let list = [...tracksToShow];
    const q = playlistSearch.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (t) =>
          (t.title || "").toLowerCase().includes(q) ||
          (t.artist || "").toLowerCase().includes(q) ||
          (t.album || "").toLowerCase().includes(q)
      );
    }
    if (playlistSort === "title") list.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
    else if (playlistSort === "artist") list.sort((a, b) => (a.artist || "").localeCompare(b.artist || ""));
    else if (playlistSort === "album") list.sort((a, b) => (a.album || "").localeCompare(b.album || ""));
    else if (playlistSort === "duration") list.sort((a, b) => parseDurToSec(a.duration) - parseDurToSec(b.duration));
    return list;
  }, [tracksToShow, playlistSearch, playlistSort]);

  const canReorder = isCustomPlaylist && playlistSort === "custom" && !playlistSearch.trim() && Boolean(onMoveTrackInPlaylist);

  const openEditPlaylistModal = () => {
    if (!selectedPlaylist) return;
    setEditPlName(selectedPlaylist.name || "");
    setEditPlDesc(selectedPlaylist.description || "");
    setEditPlCover(selectedPlaylist.coverUrl || "");
    setIsEditingPlaylist(true);
  };

  return (
    <div id="home-dashboard" className="flex-1 overflow-y-auto p-3.5 sm:p-5 md:p-6 text-white bg-black select-none relative custom-scrollbar animate-fade-in">
      
      {/* Immersive Dynamic Backdrop Glow (Apple Music Style) */}
      {currentTrack && (
        <div className="absolute top-0 left-0 right-0 h-[450px] overflow-hidden pointer-events-none opacity-[0.18] filter blur-[110px] transition-all duration-1000 z-0">
          <img 
            src={currentTrack.thumbnail} 
            className="w-full h-full object-cover scale-150" 
            alt="" 
            referrerPolicy="no-referrer"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#121212]/50 to-[#121212]" />
        </div>
      )}

      {/* Greetings Header & Filter Pills (Spotify/Apple Music Style) */}
      <div className="mb-5 md:mb-8 shrink-0 relative z-10">
        <h2 className="text-2xl md:text-3xl font-extrabold tracking-tight font-sans">{getGreeting()}</h2>
        <p className="text-zinc-400 text-xs mt-0.5 md:mt-1">Welcome to your Premium music hub.</p>

        {/* Top Category Filter Pills */}
        {!selectedPlaylist && !showAllCategory && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar mt-3.5 md:mt-4 pb-1">
            {[
              { id: "all", label: "All" },
              { id: "music", label: "Music" },
              { id: "charts", label: "Charts" },
              { id: "new-releases", label: "New Releases" },
              { id: "made-for-you", label: "Made For You" }
            ].map((pill) => (
              <button
                key={pill.id}
                onClick={() => {
                  if (pill.id === "new-releases") {
                    setShowAllCategory("new-releases");
                  } else if (pill.id === "charts") {
                    handleSelectCurated("chart-india");
                  } else if (pill.id === "made-for-you") {
                    handleSelectCurated("discover-weekly");
                  }
                }}
                className="px-4 py-1.5 rounded-full text-xs font-semibold tracking-tight transition-all whitespace-nowrap cursor-pointer bg-white/[0.06] hover:bg-white/[0.12] backdrop-blur-md text-zinc-200 hover:text-white border border-white/[0.08] hover:border-white/20 active:scale-95"
              >
                {pill.label}
              </button>
            ))}
          </div>
        )}

        {/* Spotify Signature 6-Card Quick Access Grid */}
        {!selectedPlaylist && !showAllCategory && (
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3 mt-4">
            {[
              {
                id: "liked-songs",
                name: "Liked Songs",
                type: "special-liked",
                image: "",
                badgeGradient: "from-indigo-600 to-purple-600",
                icon: Heart,
                tracksCount: likedTracks.length,
                onPlay: () => {
                  if (likedTracks.length > 0) {
                    onTrackSelect(likedTracks[0], likedTracks);
                  } else {
                    const likedPl: Playlist = {
                      id: "liked-songs",
                      name: "Liked Songs",
                      description: "Your absolute favorite premium tracks, synced.",
                      tracks: [],
                      coverUrl: ""
                    };
                    onSelectPlaylist(likedPl);
                  }
                },
                onClick: () => {
                  const likedPl: Playlist = {
                    id: "liked-songs",
                    name: "Liked Songs",
                    description: "Your absolute favorite premium tracks, synced.",
                    tracks: [],
                    coverUrl: ""
                  };
                  onSelectPlaylist(likedPl);
                }
              },
              {
                id: "chart-india",
                name: "Top 50 India",
                image: getCuratedCover("chart-india"),
                badgeGradient: "from-emerald-600 to-teal-800",
                onPlay: () => handleSelectCurated("chart-india"),
                onClick: () => handleSelectCurated("chart-india")
              },
              {
                id: "chart-billboard",
                name: "Billboard Hot 100",
                image: getCuratedCover("chart-billboard"),
                badgeGradient: "from-blue-600 to-indigo-800",
                onPlay: () => handleSelectCurated("chart-billboard"),
                onClick: () => handleSelectCurated("chart-billboard")
              },
              {
                id: "daylist",
                name: "daylist",
                image: getCuratedCover("daylist"),
                badgeGradient: "from-amber-600 to-orange-700",
                onPlay: () => handleSelectCurated("daylist"),
                onClick: () => handleSelectCurated("daylist")
              },
              {
                id: "discover-weekly",
                name: "Discover Weekly",
                image: getCuratedCover("discover-weekly"),
                badgeGradient: "from-purple-700 to-pink-700",
                onPlay: () => handleSelectCurated("discover-weekly"),
                onClick: () => handleSelectCurated("discover-weekly")
              },
              {
                id: "nmf-india",
                name: "New Music Friday",
                image: getCuratedCover("nmf-india"),
                badgeGradient: "from-rose-600 to-red-800",
                onPlay: () => handleSelectCurated("nmf-india"),
                onClick: () => handleSelectCurated("nmf-india")
              }
            ].map((item) => (
              <div
                key={item.id}
                onClick={item.onClick}
                className="group relative flex items-center bg-white/[0.04] hover:bg-white/[0.09] backdrop-blur-md rounded-lg overflow-hidden cursor-pointer transition-all duration-200 border border-white/[0.07] hover:border-white/[0.16] shadow-sm pr-3"
              >
                <div className="w-12 h-12 sm:w-14 sm:h-14 shrink-0 bg-zinc-800 relative overflow-hidden">
                  {item.type === "special-liked" ? (
                    <div className={`w-full h-full bg-gradient-to-br ${item.badgeGradient} flex items-center justify-center text-white shadow-inner`}>
                      <Heart size={20} fill="white" />
                    </div>
                  ) : (
                    <img
                      src={item.image}
                      alt={item.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      referrerPolicy="no-referrer"
                    />
                  )}
                </div>
                <div className="px-3 min-w-0 flex-1">
                  <p className="font-bold text-xs sm:text-sm text-white truncate leading-snug">
                    {item.name}
                  </p>
                </div>
                {/* Floating Spotify Play Pill on Hover */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    item.onPlay();
                  }}
                  className="opacity-0 translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-200 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-emerald-500 hover:bg-emerald-400 text-black flex items-center justify-center shadow-lg shadow-black/40 hover:scale-105 active:scale-95 cursor-pointer shrink-0"
                  title={`Play ${item.name}`}
                >
                  <Play size={15} fill="black" className="ml-0.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>



      {/* Seasonal, Festival & Everyday Moments Shelf (Automatic 365-day Calendar) */}
      {!selectedPlaylist && !showAllCategory && (
        <section className="mb-6 md:mb-8 relative z-10">
          <div className="flex items-end justify-between gap-3 mb-3">
            <div>
              <span
                className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full mb-1.5 border border-white/15"
                style={{
                  background: `linear-gradient(90deg, ${activeOccasion.accentFrom}33, ${activeOccasion.accentTo}33)`,
                }}
              >
                <span>{activeOccasion.emoji}</span>
                <span className="text-zinc-100">{activeOccasion.badge}</span>
              </span>
              <h3 className="text-xl md:text-2xl font-extrabold tracking-tight text-white">
                {activeOccasion.title}
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">{activeOccasion.subtitle}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {activeOccasion.playlists.map((pl) => {
              const cover = generateOccasionCoverSvg(pl);
              const isBusy = loadingOccasionId === pl.id;
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => handleOpenOccasionPlaylist(pl)}
                  disabled={Boolean(loadingOccasionId)}
                  className="group text-left rounded-2xl bg-zinc-900/60 hover:bg-zinc-800/80 border border-white/[0.07] hover:border-white/20 p-3 transition-all cursor-pointer disabled:opacity-70"
                >
                  <div className="relative aspect-square w-full rounded-xl overflow-hidden mb-2.5 shadow-lg">
                    <img
                      src={cover}
                      alt={pl.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className={`absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full bg-emerald-500 text-black flex items-center justify-center shadow-xl transition-all duration-200 ${isBusy ? "opacity-100" : "opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0"}`}>
                      {isBusy ? (
                        <RefreshCw size={15} className="animate-spin" />
                      ) : (
                        <Play size={15} fill="black" className="ml-0.5" />
                      )}
                    </div>
                  </div>
                  <div className="text-sm font-bold text-white truncate">{pl.title}</div>
                  <div className="text-xs text-zinc-400 truncate mt-0.5">{pl.subtitle}</div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Premium Hero Banner (only if no specific playlist is loaded) */}
      {!selectedPlaylist && (() => {
        const HERO_BANNERS = [
          {
            id: "genre-synthpop",
            tag: "Curated Hit",
            title: "Synthpop Dreams",
            description: "Synthesizers, driving beats, and atmospheric neon soundscapes curated for your auditory journey.",
            gradient: "from-violet-850 to-teal-950",
            image: getCuratedCover("genre-synthpop")
          },
          {
            id: "genre-lofi",
            tag: "Chill Vibes",
            title: "Midnight Lo-Fi",
            description: "Relax, study, or wind down with dusty beats, smooth jazz chords, and cozy vinyl crackles.",
            gradient: "from-amber-950 via-orange-950 to-stone-900",
            image: getCuratedCover("genre-lofi")
          },
          {
            id: "genre-workout",
            tag: "Energizer",
            title: "Power Run Beats",
            description: "High-bpm electronic anthems and heavy basslines to power up your workout routines.",
            gradient: "from-rose-950 to-indigo-950",
            image: getCuratedCover("genre-workout")
          },
          {
            id: "genre-acoustic",
            tag: "Unplugged",
            title: "Acoustic Sunsets",
            description: "Warm acoustic guitars, gentle vocals, and peaceful folk tunes to brighten your day.",
            gradient: "from-emerald-950 to-stone-950",
            image: getCuratedCover("genre-acoustic")
          }
        ];
        
        const currentHero = HERO_BANNERS[activeHeroIdx] || HERO_BANNERS[0];
        
        return (
          <div className={`relative rounded-2xl md:rounded-3xl overflow-hidden mb-5 md:mb-8 bg-gradient-to-r ${currentHero.gradient} p-5 sm:p-7 md:p-10 shadow-2xl border border-white/[0.12] transition-all duration-500 select-none group min-h-[165px] md:min-h-[220px] flex items-center`}>
            <div className="relative z-10 max-w-xl pr-4 md:pr-12">
              <span className="bg-white/15 border border-white/20 text-white font-extrabold text-[9px] uppercase px-2.5 py-0.5 md:px-3 md:py-1 rounded-full font-mono tracking-widest">
                {currentHero.tag}
              </span>
              <h3 className="text-xl sm:text-2xl md:text-4.5xl font-black tracking-tight mt-2.5 md:mt-4 mb-1.5 md:mb-2.5 text-white leading-tight">
                {currentHero.title}
              </h3>
              <p className="text-white/75 text-xs md:text-sm mb-4 md:mb-6 leading-relaxed max-w-lg line-clamp-2 md:line-clamp-none">
                {currentHero.description}
              </p>
              <div className="flex items-center gap-4">
                <button
                  onClick={() => handleSelectCurated(currentHero.id)}
                  className="bg-white hover:bg-zinc-100 text-black font-extrabold px-5 py-2.5 md:px-6 md:py-3 rounded-full flex items-center gap-2 transition transform active:scale-95 shadow cursor-pointer text-xs md:text-sm hover:scale-105"
                >
                  <Play size={13} fill="black" />
                  Play Now
                </button>
              </div>
            </div>

            {/* Navigation Arrows */}
            <div className="absolute right-4 bottom-4 md:right-6 md:bottom-6 flex items-center gap-2 md:gap-3.5 z-20">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveHeroIdx(prev => (prev === 0 ? HERO_BANNERS.length - 1 : prev - 1));
                }}
                className="w-8 h-8 rounded-full border border-white/10 bg-black/40 hover:bg-black/70 flex items-center justify-center text-zinc-450 hover:text-white transition cursor-pointer hover:scale-105 active:scale-95"
              >
                ◀
              </button>
              <span className="text-[10px] font-mono font-bold text-zinc-550 select-none">{activeHeroIdx + 1}/{HERO_BANNERS.length}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveHeroIdx(prev => (prev === HERO_BANNERS.length - 1 ? 0 : prev + 1));
                }}
                className="w-8 h-8 rounded-full border border-white/10 bg-black/40 hover:bg-black/70 flex items-center justify-center text-zinc-450 hover:text-white transition cursor-pointer hover:scale-105 active:scale-95"
              >
                ▶
              </button>
            </div>
          </div>
        );
      })()}

      {/* Selected Playlist Header / Details */}
      {selectedPlaylist && (
        <div className="flex flex-col md:flex-row items-center md:items-end text-center md:text-left gap-4 md:gap-6 mb-6 md:mb-8 bg-white/[0.03] backdrop-blur-md p-4 md:p-6 rounded-2xl border border-white/[0.08]">
          <div className="w-36 h-36 md:w-44 md:h-44 rounded-2xl md:rounded-xl overflow-hidden shadow-2xl border border-white/10 md:border-zinc-700/20 bg-zinc-800 shrink-0">
            <img
              src={getPlaceholderUrl(selectedPlaylist.coverUrl || "")}
              alt={activePlaylistName}
              className="w-full h-full object-cover"
              referrerPolicy="no-referrer"
            />
          </div>
          <div className="flex-1 min-w-0 w-full">
            <span className="text-[10px] md:text-xs font-mono font-bold text-violet-400 uppercase tracking-widest">
              Playlist
            </span>
            <h3 className="text-2xl sm:text-3xl md:text-5xl font-extrabold tracking-tight mt-1 md:mt-2 mb-2 md:mb-3 text-white break-words">
              {activePlaylistName}
            </h3>
            <p className="text-zinc-400 text-xs md:text-sm leading-relaxed mb-4 line-clamp-2 md:line-clamp-none">
              {activePlaylistDesc}
            </p>
             <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5 md:gap-4">
              {tracksToShow.length > 0 && (
                <button
                  onClick={() => {
                    if (currentTrack && tracksToShow.some((t) => t.id === currentTrack.id)) {
                      onPlayPauseToggle();
                    } else {
                      onTrackSelect(tracksToShow[0], tracksToShow);
                    }
                  }}
                  className="bg-violet-500 hover:bg-violet-400 text-black font-extrabold p-3 rounded-full shadow transition-all duration-200 transform hover:scale-105 active:scale-95 cursor-pointer"
                >
                  {isPlaying && currentTrack && tracksToShow.some((t) => t.id === currentTrack.id) ? (
                    <Pause size={20} fill="black" />
                  ) : (
                    <Play size={20} fill="black" />
                  )}
                </button>
              )}
              <div className="text-xs text-zinc-500 font-mono flex items-center gap-2">
                <span>{tracksToShow.length} song{tracksToShow.length === 1 ? "" : "s"}</span>
                {totalPlaylistDurationLabel && (
                  <>
                    <span>•</span>
                    <span>{totalPlaylistDurationLabel}</span>
                  </>
                )}
              </div>

              {/* Edit / Duplicate controls */}
              <div className="flex flex-wrap items-center justify-center md:justify-start gap-2">
                {isCustomPlaylist && onUpdatePlaylist && (
                  <button
                    onClick={openEditPlaylistModal}
                    className="bg-zinc-800/80 hover:bg-zinc-700/80 hover:text-violet-400 text-zinc-300 text-xs font-semibold px-3 py-1.5 rounded-lg border border-zinc-700/50 transition flex items-center gap-1.5 cursor-pointer"
                    title="Edit playlist name, description, or cover"
                  >
                    <Pencil size={13} />
                    <span>Edit</span>
                  </button>
                )}
                {onDuplicatePlaylist && selectedPlaylist && (
                  <button
                    onClick={() => onDuplicatePlaylist({ ...selectedPlaylist, tracks: tracksToShow })}
                    className="bg-zinc-800/80 hover:bg-zinc-700/80 hover:text-violet-400 text-zinc-300 text-xs font-semibold px-3 py-1.5 rounded-lg border border-zinc-700/50 transition flex items-center gap-1.5 cursor-pointer"
                    title={isCustomPlaylist ? "Duplicate playlist" : "Save an editable copy to your library"}
                  >
                    <Copy size={13} />
                    <span>{isCustomPlaylist ? "Duplicate" : "Save Copy"}</span>
                  </button>
                )}
              </div>

              {/* Export triggers */}
              {tracksToShow.length > 0 && (
                <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 md:border-l md:border-zinc-800 md:pl-4 md:ml-2">
                  {onDownloadTracksBulk && (
                    <button
                      onClick={() => onDownloadTracksBulk(tracksToShow, activePlaylistName)}
                      className="bg-zinc-800/80 hover:bg-zinc-700/80 hover:text-violet-400 text-zinc-300 text-xs font-semibold px-3.5 py-1.5 rounded-lg border border-zinc-700/50 transition flex items-center gap-1.5 cursor-pointer"
                      title="Download all tracks in this playlist to offline library"
                    >
                      <Download size={14} />
                      <span>Download All</span>
                    </button>
                  )}
                  <button
                    onClick={() => handleExportM3U(activePlaylistName, tracksToShow)}
                    className="bg-zinc-800/80 hover:bg-zinc-700/80 hover:text-violet-400 text-zinc-300 text-xs font-semibold px-3.5 py-1.5 rounded-lg border border-zinc-700/50 transition flex items-center gap-1.5 cursor-pointer"
                    title="Export as standard M3U playlist file"
                  >
                    <FileDown size={14} />
                    <span>Export M3U</span>
                  </button>
                  <button
                    onClick={() => handleExportZIP(activePlaylistName, tracksToShow)}
                    disabled={isExportingZip !== null}
                    className="bg-zinc-800/80 hover:bg-zinc-700/80 hover:text-violet-400 text-zinc-300 text-xs font-semibold px-3.5 py-1.5 rounded-lg border border-zinc-700/50 transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    title="Download playlist as a ZIP of tag-compatible MP3s"
                  >
                    {isExportingZip === activePlaylistName ? (
                      <>
                        <span className="w-3.5 h-3.5 border-2 border-violet-400 border-t-transparent rounded-full animate-spin"></span>
                        <span>Zipping...</span>
                      </>
                    ) : (
                      <>
                        <FolderArchive size={14} />
                        <span>ZIP MP3s</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Show All Playlist Gallery */}
      {!selectedPlaylist && showAllCategory && (
        <div className="mb-8 anim-fade-in">
          <div className="flex items-center gap-4 mb-6">
            <button
              onClick={() => setShowAllCategory(null)}
              className="text-zinc-300 hover:text-white transition duration-200 cursor-pointer font-semibold text-xs bg-white/[0.06] hover:bg-white/[0.12] backdrop-blur-md border border-white/[0.10] px-4 py-2.5 rounded-full hover:scale-105 active:scale-95 flex items-center justify-center gap-1.5"
            >
              <span>←</span>
              <span>Back to Home</span>
            </button>
            <h3 className="text-lg font-black text-white capitalize font-sans">
              {showAllCategory === "new-releases" ? "New Releases & Hits" : "Soundtracks & Mood Mixes"}
            </h3>
          </div>
          
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6">
            {showAllCategory === "new-releases" ? (
              <>
                {/* NMF India */}
                <div onClick={() => { handleSelectCurated("nmf-india"); setShowAllCategory(null); }} className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-sm p-4 transition duration-300 rounded-2xl cursor-pointer border border-white/[0.06] hover:border-white/[0.15] group">
                  <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                    <img src={getCuratedCover("nmf-india")} alt="" className="w-full h-full object-cover group-hover:scale-105 transition duration-500" referrerPolicy="no-referrer" />
                  </div>
                  <h5 className="font-extrabold text-sm truncate">New Music Friday India</h5>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-normal">Fresh releases from Indian artists.</p>
                </div>
                {/* NMF Global */}
                <div onClick={() => { handleSelectCurated("nmf-global"); setShowAllCategory(null); }} className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-sm p-4 transition duration-300 rounded-2xl cursor-pointer border border-white/[0.06] hover:border-white/[0.15] group">
                  <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                    <img src={getCuratedCover("nmf-global")} alt="" className="w-full h-full object-cover group-hover:scale-105 transition duration-500" referrerPolicy="no-referrer" />
                  </div>
                  <h5 className="font-extrabold text-sm truncate">New Music Friday Global</h5>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-normal">The biggest tracks in the world right now.</p>
                </div>
                {/* Release Radar */}
                <div onClick={() => { handleSelectCurated("made-release-radar"); setShowAllCategory(null); }} className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-sm p-4 transition duration-300 rounded-2xl cursor-pointer border border-white/[0.06] hover:border-white/[0.15] group">
                  <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                    <img src={getCuratedCover("made-release-radar")} alt="" className="w-full h-full object-cover group-hover:scale-105 transition duration-500" referrerPolicy="no-referrer" />
                  </div>
                  <h5 className="font-extrabold text-sm truncate">Release Radar</h5>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-normal">Fresh music from artists you follow.</p>
                </div>
                {/* Billboard 100 */}
                <div onClick={() => { handleSelectCurated("chart-billboard"); setShowAllCategory(null); }} className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-sm p-4 transition duration-300 rounded-2xl cursor-pointer border border-white/[0.06] hover:border-white/[0.15] group">
                  <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square bg-gradient-to-br from-blue-700 to-indigo-900 p-4 flex flex-col justify-between">
                    <span className="text-[9px] font-mono font-black text-zinc-300">USA CHARTS</span>
                    <span className="text-xl font-black text-white">Billboard Hot 100</span>
                  </div>
                  <h5 className="font-extrabold text-sm truncate">Billboard Hot 100</h5>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-normal">The weekly American singles charts.</p>
                </div>
                {/* Top 50 India */}
                <div onClick={() => { handleSelectCurated("chart-india"); setShowAllCategory(null); }} className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-sm p-4 transition duration-300 rounded-2xl cursor-pointer border border-white/[0.06] hover:border-white/[0.15] group">
                  <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square bg-gradient-to-br from-emerald-700 to-teal-900 p-4 flex flex-col justify-between">
                    <span className="text-[9px] font-mono font-black text-zinc-300">DESI CHARTS</span>
                    <span className="text-xl font-black text-white">Top 50 India</span>
                  </div>
                  <h5 className="font-extrabold text-sm truncate">Top 50 India</h5>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-normal">Daily music updates from India.</p>
                </div>
                {/* Viral 50 Global */}
                <div onClick={() => { handleSelectCurated("chart-viral"); setShowAllCategory(null); }} className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-sm p-4 transition duration-300 rounded-2xl cursor-pointer border border-white/[0.06] hover:border-white/[0.15] group">
                  <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square bg-gradient-to-br from-violet-700 to-fuchsia-900 p-4 flex flex-col justify-between">
                    <span className="text-[9px] font-mono font-black text-zinc-300">VIRAL CHARTS</span>
                    <span className="text-xl font-black text-white">Viral 50 Global</span>
                  </div>
                  <h5 className="font-extrabold text-sm truncate">Viral 50 Global</h5>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-normal">The most shared songs on the web.</p>
                </div>
              </>
            ) : (
              <>
                {/* daylist */}
                <div onClick={() => { handleSelectCurated("daylist"); setShowAllCategory(null); }} className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-sm p-4 transition duration-300 rounded-2xl cursor-pointer border border-white/[0.06] hover:border-white/[0.15] group">
                  <div className={`relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square ${daylistMeta.gradient} p-4 flex flex-col justify-between`}>
                    <span className="text-[9px] font-mono font-black uppercase bg-black/25 text-white px-2 py-0.5 rounded backdrop-blur-sm self-start">{daylistMeta.badge}</span>
                    <span className="text-2xl font-black text-black">daylist</span>
                  </div>
                  <h5 className="font-extrabold text-sm truncate capitalize">{daylistMeta.title}</h5>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-normal">{daylistMeta.description}</p>
                </div>
                {/* Discover Weekly */}
                <div onClick={() => { handleSelectCurated("discover-weekly"); setShowAllCategory(null); }} className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-sm p-4 transition duration-300 rounded-2xl cursor-pointer border border-white/[0.06] hover:border-white/[0.15] group">
                  <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square bg-gradient-to-br from-violet-950 to-indigo-900 p-4 flex flex-col justify-between">
                    <span className="text-[9px] font-mono font-black text-zinc-300">WEEKLY</span>
                    <span className="text-2xl font-black text-white">Discover</span>
                  </div>
                  <h5 className="font-extrabold text-sm truncate">Discover Weekly</h5>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-normal">
                    {listeningProfile.topArtists.length > 0 ? `Fresh gems inspired by your affinity for ${listeningProfile.topArtists.slice(0, 2).join(", ")}.` : "Fresh recommendations updated every week."}
                  </p>
                </div>
                {/* Daily Mix 1 */}
                <div onClick={() => { handleSelectCurated("made-daily-mix-1"); setShowAllCategory(null); }} className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-sm p-4 transition duration-300 rounded-2xl cursor-pointer border border-white/[0.06] hover:border-white/[0.15] group">
                  <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                    <img src={getCuratedCover("made-daily-mix-1")} alt="" className="w-full h-full object-cover group-hover:scale-105 transition duration-500" referrerPolicy="no-referrer" />
                  </div>
                  <h5 className="font-extrabold text-sm truncate">{dailyMixMeta.mix1.title}</h5>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-normal">{dailyMixMeta.mix1.description}</p>
                </div>
                {/* Daily Mix 2 */}
                <div onClick={() => { handleSelectCurated("made-daily-mix-2"); setShowAllCategory(null); }} className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-sm p-4 transition duration-300 rounded-2xl cursor-pointer border border-white/[0.06] hover:border-white/[0.15] group">
                  <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                    <img src={getCuratedCover("made-daily-mix-2")} alt="" className="w-full h-full object-cover group-hover:scale-105 transition duration-500" referrerPolicy="no-referrer" />
                  </div>
                  <h5 className="font-extrabold text-sm truncate">{dailyMixMeta.mix2.title}</h5>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-normal">{dailyMixMeta.mix2.description}</p>
                </div>
                {/* Synthpop Dreams */}
                <div onClick={() => { handleSelectCurated("genre-synthpop"); setShowAllCategory(null); }} className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-sm p-4 transition duration-300 rounded-2xl cursor-pointer border border-white/[0.06] hover:border-white/[0.15] group">
                  <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                    <img src={getCuratedCover("genre-synthpop")} alt="" className="w-full h-full object-cover group-hover:scale-105 transition duration-500" referrerPolicy="no-referrer" />
                  </div>
                  <h5 className="font-extrabold text-sm truncate">Synthpop Dreams</h5>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-normal">Retro synths, neon pads, driving basslines.</p>
                </div>
                {/* Midnight Lo-Fi */}
                <div onClick={() => { handleSelectCurated("genre-lofi"); setShowAllCategory(null); }} className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-sm p-4 transition duration-300 rounded-2xl cursor-pointer border border-white/[0.06] hover:border-white/[0.15] group">
                  <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                    <img src={getCuratedCover("genre-lofi")} alt="" className="w-full h-full object-cover group-hover:scale-105 transition duration-500" referrerPolicy="no-referrer" />
                  </div>
                  <h5 className="font-extrabold text-sm truncate">Midnight Lo-Fi</h5>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-normal">Dusty beats and smooth jazz chords.</p>
                </div>
                {/* Power Run */}
                <div onClick={() => { handleSelectCurated("genre-workout"); setShowAllCategory(null); }} className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-sm p-4 transition duration-300 rounded-2xl cursor-pointer border border-white/[0.06] hover:border-white/[0.15] group">
                  <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                    <img src={getCuratedCover("genre-workout")} alt="" className="w-full h-full object-cover group-hover:scale-105 transition duration-500" referrerPolicy="no-referrer" />
                  </div>
                  <h5 className="font-extrabold text-sm truncate">Power Run Beats</h5>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-normal">High-bpm workout electronic tracks.</p>
                </div>
                {/* Acoustic sunsets */}
                <div onClick={() => { handleSelectCurated("genre-acoustic"); setShowAllCategory(null); }} className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-sm p-4 transition duration-300 rounded-2xl cursor-pointer border border-white/[0.06] hover:border-white/[0.15] group">
                  <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                    <img src={getCuratedCover("genre-acoustic")} alt="" className="w-full h-full object-cover group-hover:scale-105 transition duration-500" referrerPolicy="no-referrer" />
                  </div>
                  <h5 className="font-extrabold text-sm truncate">Acoustic Sunsets</h5>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-normal">Gentle acoustic guitars and peaceful folk tunes.</p>
                </div>
                {/* Regional Hindi */}
                <div onClick={() => { handleSelectCurated("latest-hindi"); setShowAllCategory(null); }} className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-sm p-4 transition duration-300 rounded-2xl cursor-pointer border border-white/[0.06] hover:border-white/[0.15] group">
                  <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square bg-gradient-to-br from-red-650 to-orange-850 p-4 flex flex-col justify-between">
                    <span className="text-[9px] font-mono font-black text-zinc-300">BOLLYWOOD</span>
                    <span className="text-xl font-black text-white">Latest Hindi</span>
                  </div>
                  <h5 className="font-extrabold text-sm truncate">Latest Hindi</h5>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-normal">Fresh Hindi and Bollywood tunes.</p>
                </div>
                {/* Regional Tamil */}
                <div onClick={() => { handleSelectCurated("latest-tamil"); setShowAllCategory(null); }} className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-sm p-4 transition duration-300 rounded-2xl cursor-pointer border border-white/[0.06] hover:border-white/[0.15] group">
                  <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square bg-gradient-to-br from-indigo-700 to-indigo-900 p-4 flex flex-col justify-between">
                    <span className="text-[9px] font-mono font-black text-zinc-300">KOLLYWOOD</span>
                    <span className="text-xl font-black text-white">Latest Tamil</span>
                  </div>
                  <h5 className="font-extrabold text-sm truncate">Latest Tamil</h5>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-normal">The latest tracks from Kollywood.</p>
                </div>
                {/* Regional Malayalam */}
                <div onClick={() => { handleSelectCurated("latest-malayalam"); setShowAllCategory(null); }} className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-sm p-4 transition duration-300 rounded-2xl cursor-pointer border border-white/[0.06] hover:border-white/[0.15] group">
                  <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square bg-gradient-to-br from-rose-700 to-rose-900 p-4 flex flex-col justify-between">
                    <span className="text-[9px] font-mono font-black text-zinc-300">MOLLYWOOD</span>
                    <span className="text-xl font-black text-white">Latest Malayalam</span>
                  </div>
                  <h5 className="font-extrabold text-sm truncate">Latest Malayalam</h5>
                  <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-normal">Catch the latest hits from Mollywood.</p>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {!selectedPlaylist && !showAllCategory && (
        <div className="mb-8">
          {/* Section 1: It's New Music Friday! / Dynamic Weekday Header */}
          <div className="mb-8">
            <div className="flex items-center justify-between mb-4">
              <h4 className="text-xl font-bold font-sans text-white hover:underline cursor-pointer">
                {getNewMusicFridayHeader(new Date())}
              </h4>
              <span 
                onClick={() => setShowAllCategory("new-releases")}
                className="text-xs font-bold text-zinc-400 hover:underline cursor-pointer"
              >
                Show all
              </span>
            </div>
            
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {/* Card 1: New Music Friday India */}
              <div
                onClick={() => handleSelectCurated("nmf-india")}
                className="bg-zinc-900/40 hover:bg-zinc-800/60 p-4 transition-all duration-300 rounded-xl cursor-pointer border border-zinc-850 hover:border-zinc-700/30 group relative"
              >
                <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                  <img 
                    src={getCuratedCover("nmf-india")} 
                    alt="New Music Friday India" 
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-500" 
                    referrerPolicy="no-referrer"
                  />
                  <div className="absolute right-3 bottom-3 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 shadow-lg bg-emerald-500 hover:bg-emerald-400 text-black p-3.5 rounded-full flex items-center justify-center">
                    <Play size={16} fill="black" />
                  </div>
                </div>
                <h5 className="font-extrabold text-sm truncate">New Music Friday India</h5>
                <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-relaxed">New music from Madonna, SIENNA, and more.</p>
              </div>

              {/* Card 2: Release Radar */}
              <div
                onClick={() => handleSelectCurated("nmf-release-radar")}
                className="bg-zinc-900/40 hover:bg-zinc-800/60 p-4 transition-all duration-300 rounded-xl cursor-pointer border border-zinc-850 hover:border-zinc-700/30 group relative"
              >
                <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                  <img 
                    src={getCuratedCover("nmf-release-radar")} 
                    alt="Release Radar" 
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-500" 
                    referrerPolicy="no-referrer"
                  />
                  <div className="absolute right-3 bottom-3 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 shadow-lg bg-emerald-500 hover:bg-emerald-400 text-black p-3.5 rounded-full flex items-center justify-center">
                    <Play size={16} fill="black" />
                  </div>
                </div>
                <h5 className="font-extrabold text-sm truncate">Release Radar</h5>
                <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-relaxed">Catch all the latest music from artists you love, updated fresh.</p>
              </div>

              {/* Card 3: Latest Love Tamil */}
              <div
                onClick={() => handleSelectCurated("nmf-love-tamil")}
                className="bg-zinc-900/40 hover:bg-zinc-800/60 p-4 transition-all duration-300 rounded-xl cursor-pointer border border-zinc-850 hover:border-zinc-700/30 group relative"
              >
                <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                  <img 
                    src={getCuratedCover("nmf-love-tamil")} 
                    alt="Latest Love Tamil" 
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-500" 
                    referrerPolicy="no-referrer"
                  />
                  <div className="absolute right-3 bottom-3 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 shadow-lg bg-emerald-500 hover:bg-emerald-450 text-black p-3.5 rounded-full flex items-center justify-center">
                    <Play size={16} fill="black" />
                  </div>
                </div>
                <h5 className="font-extrabold text-sm truncate">Latest Love Tamil</h5>
                <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-relaxed">Check out the latest romance tracks from Kollywood.</p>
              </div>

              {/* Card 4: Latest Tamil */}
              <div
                onClick={() => handleSelectCurated("nmf-tamil")}
                className="bg-zinc-900/40 hover:bg-zinc-800/60 p-4 transition-all duration-300 rounded-xl cursor-pointer border border-zinc-850 hover:border-zinc-700/30 group relative"
              >
                <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                  <img 
                    src={getCuratedCover("nmf-tamil")} 
                    alt="Latest Tamil" 
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-500" 
                    referrerPolicy="no-referrer"
                  />
                  <div className="absolute right-3 bottom-3 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 shadow-lg bg-emerald-500 hover:bg-emerald-450 text-black p-3.5 rounded-full flex items-center justify-center">
                    <Play size={16} fill="black" />
                  </div>
                </div>
                <h5 className="font-extrabold text-sm truncate">Latest Tamil</h5>
                <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-relaxed">New music from Kollywood releases and top tracks.</p>
              </div>

              {/* Card 5: Latest Malayalam */}
              <div
                onClick={() => handleSelectCurated("nmf-malayalam")}
                className="bg-zinc-900/40 hover:bg-zinc-800/60 p-4 transition-all duration-300 rounded-xl cursor-pointer border border-zinc-850 hover:border-zinc-700/30 group relative shadow-md"
              >
                <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                  <img 
                    src={getCuratedCover("nmf-malayalam")} 
                    alt="Latest Malayalam" 
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-500" 
                    referrerPolicy="no-referrer"
                  />
                  <div className="absolute right-3 bottom-3 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 shadow-lg bg-emerald-500 hover:bg-emerald-450 text-black p-3.5 rounded-full flex items-center justify-center">
                    <Play size={16} fill="black" />
                  </div>
                </div>
                <h5 className="font-extrabold text-sm truncate">Latest Malayalam</h5>
                <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-relaxed">Catch the latest hits and indie releases from Malayalam.</p>
              </div>
            </div>
          </div>

          {/* Section 2: Soundtrack your Day/Time (Dynamic Title) */}
          <div className="mb-8">
            <div className="flex items-center justify-between mb-4">
              <h4 className="text-xl font-bold font-sans text-white hover:underline cursor-pointer">
                {getPersonalizedSectionTitle(new Date())}
              </h4>
              <span 
                onClick={() => setShowAllCategory("soundtracks")}
                className="text-xs font-bold text-zinc-400 hover:underline cursor-pointer"
              >
                Show all
              </span>
            </div>
            
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {/* Card 1: daylist (Dynamic Spotify time-of-day cover & title!) */}
              <div
                onClick={() => handleSelectCurated("daylist")}
                className="bg-zinc-900/40 hover:bg-zinc-800/60 p-4 transition-all duration-300 rounded-xl cursor-pointer border border-zinc-850 hover:border-zinc-700/30 group relative"
              >
                <div className={`relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square ${daylistMeta.gradient} p-4 flex flex-col justify-between group-hover:scale-[1.02] transition duration-300`}>
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_bottom_left,rgba(255,255,255,0.25),transparent_60%)] pointer-events-none" />
                  <span className="text-[9px] font-mono font-black tracking-widest uppercase bg-black/25 text-white px-2 py-0.5 rounded backdrop-blur-sm self-start">
                    {daylistMeta.badge}
                  </span>
                  <span className="text-3xl font-black tracking-tighter text-black drop-shadow-sm font-sans select-none">daylist</span>
                  <div className="absolute right-3 bottom-3 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 shadow-lg bg-emerald-500 hover:bg-emerald-450 text-black p-3.5 rounded-full flex items-center justify-center">
                    <Play size={16} fill="black" />
                  </div>
                </div>
                <h5 className="font-extrabold text-sm truncate capitalize">{daylistMeta.title}</h5>
                <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-relaxed">{daylistMeta.description}</p>
              </div>

              {/* Card 2: Hype Motivation Mix */}
              <div
                onClick={() => handleSelectCurated("mix-hype")}
                className="bg-zinc-900/40 hover:bg-zinc-800/60 p-4 transition-all duration-300 rounded-xl cursor-pointer border border-zinc-850 hover:border-zinc-700/30 group relative"
              >
                <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                  <img 
                    src={getCuratedCover("mix-hype")} 
                    alt="Hype Motivation Mix" 
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-500" 
                    referrerPolicy="no-referrer"
                  />
                  <div className="absolute right-3 bottom-3 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 shadow-lg bg-emerald-500 hover:bg-emerald-450 text-black p-3.5 rounded-full flex items-center justify-center">
                    <Play size={16} fill="black" />
                  </div>
                </div>
                <h5 className="font-extrabold text-sm truncate">Hype Motivation Mix</h5>
                <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-relaxed">
                  High-energy motivation tailored to {listeningProfile.topArtists[0] || "your favorites"} and power rhythms.
                </p>
              </div>

              {/* Card 3: Quiet Mix */}
              <div
                onClick={() => handleSelectCurated("mix-quiet")}
                className="bg-zinc-900/40 hover:bg-zinc-800/60 p-4 transition-all duration-300 rounded-xl cursor-pointer border border-zinc-850 hover:border-zinc-700/30 group relative"
              >
                <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                  <img 
                    src={getCuratedCover("mix-quiet")} 
                    alt="Quiet Mix" 
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-500" 
                    referrerPolicy="no-referrer"
                  />
                  <div className="absolute right-3 bottom-3 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 shadow-lg bg-emerald-500 hover:bg-emerald-400 text-black p-3.5 rounded-full flex items-center justify-center">
                    <Play size={16} fill="black" />
                  </div>
                </div>
                <h5 className="font-extrabold text-sm truncate">Quiet Mix</h5>
                <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-relaxed">
                  Peaceful tunes, lofi beats, and soft melodies tailored to your listening taste.
                </p>
              </div>

              {/* Card 4: Fun Workout Mix */}
              <div
                onClick={() => handleSelectCurated("mix-workout")}
                className="bg-zinc-900/40 hover:bg-zinc-800/60 p-4 transition-all duration-300 rounded-xl cursor-pointer border border-zinc-850 hover:border-zinc-700/30 group relative"
              >
                <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                  <img 
                    src={getCuratedCover("mix-workout")} 
                    alt="Fun Workout Mix" 
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-500" 
                    referrerPolicy="no-referrer"
                  />
                  <div className="absolute right-3 bottom-3 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 shadow-lg bg-emerald-500 hover:bg-emerald-450 text-black p-3.5 rounded-full flex items-center justify-center">
                    <Play size={16} fill="black" />
                  </div>
                </div>
                <h5 className="font-extrabold text-sm truncate">Fun Workout Mix</h5>
                <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-relaxed">
                  Uplifting pop, dance, and fast-tempo tracks inspired by your top artists.
                </p>
              </div>

              {/* Card 5: Soft Mix */}
              <div
                onClick={() => handleSelectCurated("mix-soft")}
                className="bg-zinc-900/40 hover:bg-zinc-800/60 p-4 transition-all duration-300 rounded-xl cursor-pointer border border-zinc-850 hover:border-zinc-700/30 group relative"
              >
                <div className="relative overflow-hidden rounded-lg shadow-md mb-4 aspect-square">
                  <img 
                    src={getCuratedCover("mix-soft")} 
                    alt="Soft Mix" 
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-500" 
                    referrerPolicy="no-referrer"
                  />
                  <div className="absolute right-3 bottom-3 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 shadow-lg bg-emerald-500 hover:bg-emerald-400 text-black p-3.5 rounded-full flex items-center justify-center">
                    <Play size={16} fill="black" />
                  </div>
                </div>
                <h5 className="font-extrabold text-sm truncate">Soft Mix</h5>
                <p className="text-[11px] text-zinc-500 line-clamp-2 mt-1 leading-relaxed">
                  Warm acoustics and gentle vocals aligned with your mood and evening favorites.
                </p>
              </div>
            </div>
          </div>

          {/* Explore Music & Curations Tabs */}
          <div id="explore-music-section" className="mt-8">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6">
              <h4 className="text-xl font-bold font-sans text-white flex items-center gap-2">
                <Compass size={20} className="text-violet-400" />
                <span>Explore Music & Curations</span>
              </h4>
              <div className="flex flex-wrap bg-zinc-900/80 border border-zinc-850 p-1 rounded-xl text-xs font-semibold gap-1">
                <button
                  onClick={() => setExploreTab("charts")}
                  className={`px-3 py-2 rounded-lg transition-all duration-200 cursor-pointer ${
                    exploreTab === "charts"
                      ? "bg-violet-500 text-black shadow font-extrabold"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Charts & Countries
                </button>
                <button
                  onClick={() => setExploreTab("artists")}
                  className={`px-3 py-2 rounded-lg transition-all duration-200 cursor-pointer ${
                    exploreTab === "artists"
                      ? "bg-violet-500 text-black shadow font-extrabold"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Featured Artists
                </button>
                <button
                  onClick={() => setExploreTab("genres")}
                  className={`px-3 py-2 rounded-lg transition-all duration-200 cursor-pointer ${
                    exploreTab === "genres"
                      ? "bg-violet-500 text-black shadow font-extrabold"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Explore Genres
                </button>
                <button
                  onClick={() => setExploreTab("languages")}
                  className={`px-3 py-2 rounded-lg transition-all duration-200 cursor-pointer ${
                    exploreTab === "languages"
                      ? "bg-violet-500 text-black shadow font-extrabold"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Languages & Regions
                </button>
                <button
                  onClick={() => setExploreTab("suggestions")}
                  className={`px-3 py-2 rounded-lg transition-all duration-200 cursor-pointer ${
                    exploreTab === "suggestions"
                      ? "bg-violet-500 text-black shadow font-extrabold"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Weekly Mixes
                </button>
              </div>
            </div>

            {/* Tab Contents: Charts & Countries */}
            {exploreTab === "charts" && (
              <div className="space-y-6">
                {/* Global Charts */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  {/* Global Top 50 */}
                  <div
                    onClick={() => handleSelectCurated("global-top-50")}
                    className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group relative overflow-hidden"
                  >
                    <div className="aspect-square rounded-xl overflow-hidden bg-zinc-800 mb-3 relative">
                      <img
                        src={getCuratedCover("global-top-50")}
                        alt="Global Top 50"
                        className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition duration-200 flex items-center justify-center">
                        <div className="bg-violet-500 text-black p-3.5 rounded-full shadow-lg transform translate-y-3 group-hover:translate-y-0 transition duration-300">
                          <Play size={20} fill="black" />
                        </div>
                      </div>
                      <span className="absolute top-3 left-3 bg-violet-500 text-black font-extrabold text-[9px] uppercase px-2.5 py-1 rounded-md font-mono tracking-wider">
                        Weekly Chart
                      </span>
                    </div>
                    <h5 className="font-bold text-sm text-zinc-100 group-hover:text-violet-400 transition">Global Top 50</h5>
                    <p className="text-xs text-zinc-400 mt-1.5 line-clamp-2 leading-relaxed">
                      Your weekly guide to the most played songs in the world.
                    </p>
                  </div>

                  {/* Viral 50 Global */}
                  <div
                    onClick={() => handleSelectCurated("global-viral-50")}
                    className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group relative overflow-hidden"
                  >
                    <div className="aspect-square rounded-xl overflow-hidden bg-zinc-800 mb-3 relative">
                      <img
                        src={getCuratedCover("global-viral-50")}
                        alt="Viral 50"
                        className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition duration-200 flex items-center justify-center">
                        <div className="bg-violet-500 text-black p-3.5 rounded-full shadow-lg transform translate-y-3 group-hover:translate-y-0 transition duration-300">
                          <Play size={20} fill="black" />
                        </div>
                      </div>
                      <span className="absolute top-3 left-3 bg-rose-500 text-white font-extrabold text-[9px] uppercase px-2.5 py-1 rounded-md font-mono tracking-wider">
                        Trending
                      </span>
                    </div>
                    <h5 className="font-bold text-sm text-zinc-100 group-hover:text-violet-400 transition">Viral 50 - Global</h5>
                    <p className="text-xs text-zinc-400 mt-1.5 line-clamp-2 leading-relaxed">
                      The most shared and talked-about tracks on the planet.
                    </p>
                  </div>

                  {/* Aero Top 20 */}
                  <div
                    onClick={() => handleSelectCurated("aero-top-20")}
                    className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group relative overflow-hidden"
                  >
                    <div className="aspect-square rounded-xl overflow-hidden bg-zinc-800 mb-3 relative">
                      <img
                        src={getCuratedCover("aero-top-20")}
                        alt="Aero Top"
                        className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition duration-200 flex items-center justify-center">
                        <div className="bg-violet-500 text-black p-3.5 rounded-full shadow-lg transform translate-y-3 group-hover:translate-y-0 transition duration-300">
                          <Play size={20} fill="black" />
                        </div>
                      </div>
                      <span className="absolute top-3 left-3 bg-teal-500 text-black font-extrabold text-[9px] uppercase px-2.5 py-1 rounded-md font-mono tracking-wider">
                        Lossless
                      </span>
                    </div>
                    <h5 className="font-bold text-sm text-zinc-100 group-hover:text-violet-400 transition">Aero Premium Top 20</h5>
                    <p className="text-xs text-zinc-400 mt-1.5 line-clamp-2 leading-relaxed">
                      Listen to tracks delivering the absolute highest bit depths and soundstage.
                    </p>
                  </div>
                </div>

                {/* Country Top Lists */}
                <div>
                  <h5 className="text-sm font-bold text-zinc-400 mb-3 uppercase tracking-wider font-mono">Country Chart Leaders</h5>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
                    {/* USA */}
                    <div
                      onClick={() => handleSelectCurated("country-usa")}
                      className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group text-center"
                    >
                      <div className="w-14 h-14 mx-auto bg-zinc-800 rounded-full overflow-hidden mb-3 relative group-hover:scale-105 transition duration-300 shadow-lg">
                        <img src={getCuratedCover("country-usa")} alt="USA" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                      </div>
                      <h5 className="font-bold text-xs truncate text-zinc-100 group-hover:text-violet-400 transition">United States</h5>
                      <span className="text-[9px] font-mono text-violet-400 font-bold bg-violet-500/10 px-2 py-0.5 rounded-full inline-block mt-1">USA #1</span>
                    </div>

                    {/* UK */}
                    <div
                      onClick={() => handleSelectCurated("country-uk")}
                      className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group text-center"
                    >
                      <div className="w-14 h-14 mx-auto bg-zinc-800 rounded-full overflow-hidden mb-3 relative group-hover:scale-105 transition duration-300 shadow-lg">
                        <img src={getCuratedCover("country-uk")} alt="UK" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                      </div>
                      <h5 className="font-bold text-xs truncate text-zinc-100 group-hover:text-violet-400 transition">United Kingdom</h5>
                      <span className="text-[9px] font-mono text-amber-400 font-bold bg-amber-500/10 px-2 py-0.5 rounded-full inline-block mt-1">UK Top 30</span>
                    </div>

                    {/* India */}
                    <div
                      onClick={() => handleSelectCurated("country-india")}
                      className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group text-center"
                    >
                      <div className="w-14 h-14 mx-auto bg-zinc-800 rounded-full overflow-hidden mb-3 relative group-hover:scale-105 transition duration-300 shadow-lg">
                        <img src={getCuratedCover("country-india")} alt="India" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                      </div>
                      <h5 className="font-bold text-xs truncate text-zinc-100 group-hover:text-violet-400 transition">India</h5>
                      <span className="text-[9px] font-mono text-cyan-400 font-bold bg-cyan-500/10 px-2 py-0.5 rounded-full inline-block mt-1">Monsoon Pop</span>
                    </div>

                    {/* Japan */}
                    <div
                      onClick={() => handleSelectCurated("country-japan")}
                      className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group text-center"
                    >
                      <div className="w-14 h-14 mx-auto bg-zinc-800 rounded-full overflow-hidden mb-3 relative group-hover:scale-105 transition duration-300 shadow-lg">
                        <img src={getCuratedCover("country-japan")} alt="Japan" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                      </div>
                      <h5 className="font-bold text-xs truncate text-zinc-100 group-hover:text-violet-400 transition">Japan</h5>
                      <span className="text-[9px] font-mono text-pink-400 font-bold bg-pink-500/10 px-2 py-0.5 rounded-full inline-block mt-1">J-Pop Hits</span>
                    </div>

                    {/* France */}
                    <div
                      onClick={() => handleSelectCurated("country-france")}
                      className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group text-center"
                    >
                      <div className="w-14 h-14 mx-auto bg-zinc-800 rounded-full overflow-hidden mb-3 relative group-hover:scale-105 transition duration-300 shadow-lg">
                        <img src={getCuratedCover("country-france")} alt="France" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                      </div>
                      <h5 className="font-bold text-xs truncate text-zinc-100 group-hover:text-violet-400 transition">France</h5>
                      <span className="text-[9px] font-mono text-purple-400 font-bold bg-purple-500/10 px-2 py-0.5 rounded-full inline-block mt-1">French House</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Tab Contents: Featured Artists */}
            {exploreTab === "artists" && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-5">
                {/* Taylor Swift */}
                <div
                  onClick={() => onArtistClick ? onArtistClick("Taylor Swift") : handleSelectCurated("artist-taylor-swift")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group text-center"
                >
                  <div className="aspect-square rounded-full overflow-hidden bg-zinc-800 mb-3 relative group-hover:scale-105 transition duration-300">
                    <img src={getCuratedCover("artist-taylor-swift")} alt="Taylor Swift" className="w-full h-full object-cover" />
                  </div>
                  <h5 className="font-bold text-xs text-zinc-100 group-hover:text-violet-400 transition">Taylor Swift</h5>
                  <p className="text-[10px] text-zinc-500 mt-1">Essentials</p>
                </div>

                {/* Billie Eilish */}
                <div
                  onClick={() => onArtistClick ? onArtistClick("Billie Eilish") : handleSelectCurated("artist-billie-eilish")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group text-center"
                >
                  <div className="aspect-square rounded-full overflow-hidden bg-zinc-800 mb-3 relative group-hover:scale-105 transition duration-300">
                    <img src={getCuratedCover("artist-billie-eilish")} alt="Billie Eilish" className="w-full h-full object-cover" />
                  </div>
                  <h5 className="font-bold text-xs text-zinc-100 group-hover:text-violet-400 transition">Billie Eilish</h5>
                  <p className="text-[10px] text-zinc-500 mt-1">Alt-Pop Gold</p>
                </div>

                {/* Sabrina Carpenter */}
                <div
                  onClick={() => onArtistClick ? onArtistClick("Sabrina Carpenter") : handleSelectCurated("artist-sabrina-carpenter")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group text-center"
                >
                  <div className="aspect-square rounded-full overflow-hidden bg-zinc-800 mb-3 relative group-hover:scale-105 transition duration-300">
                    <img src={getCuratedCover("artist-sabrina-carpenter")} alt="Sabrina Carpenter" className="w-full h-full object-cover" />
                  </div>
                  <h5 className="font-bold text-xs text-zinc-100 group-hover:text-violet-400 transition">Sabrina Carpenter</h5>
                  <p className="text-[10px] text-zinc-500 mt-1">Pop Hits</p>
                </div>

                {/* BTS */}
                <div
                  onClick={() => onArtistClick ? onArtistClick("BTS") : handleSelectCurated("artist-bts")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group text-center"
                >
                  <div className="aspect-square rounded-full overflow-hidden bg-zinc-800 mb-3 relative group-hover:scale-105 transition duration-300">
                    <img src={getCuratedCover("artist-bts")} alt="BTS" className="w-full h-full object-cover" />
                  </div>
                  <h5 className="font-bold text-xs text-zinc-100 group-hover:text-violet-400 transition">BTS</h5>
                  <p className="text-[10px] text-zinc-500 mt-1">K-Pop Legends</p>
                </div>

                {/* Arijit Singh */}
                <div
                  onClick={() => onArtistClick ? onArtistClick("Arijit Singh") : handleSelectCurated("artist-arijit-singh")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group text-center"
                >
                  <div className="aspect-square rounded-full overflow-hidden bg-zinc-800 mb-3 relative group-hover:scale-105 transition duration-300">
                    <img src={getCuratedCover("artist-arijit-singh")} alt="Arijit Singh" className="w-full h-full object-cover" />
                  </div>
                  <h5 className="font-bold text-xs text-zinc-100 group-hover:text-violet-400 transition">Arijit Singh</h5>
                  <p className="text-[10px] text-zinc-500 mt-1">Bollywood Soul</p>
                </div>

                {/* Queen */}
                <div
                  onClick={() => onArtistClick ? onArtistClick("Queen") : handleSelectCurated("artist-queen")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group text-center"
                >
                  <div className="aspect-square rounded-full overflow-hidden bg-zinc-800 mb-3 relative group-hover:scale-105 transition duration-300">
                    <img src={getCuratedCover("artist-queen")} alt="Queen" className="w-full h-full object-cover" />
                  </div>
                  <h5 className="font-bold text-xs text-zinc-100 group-hover:text-violet-400 transition">Queen</h5>
                  <p className="text-[10px] text-zinc-500 mt-1">Classic Rock</p>
                </div>

                {/* YOASOBI */}
                <div
                  onClick={() => onArtistClick ? onArtistClick("YOASOBI") : handleSelectCurated("artist-yoasobi")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group text-center"
                >
                  <div className="aspect-square rounded-full overflow-hidden bg-zinc-800 mb-3 relative group-hover:scale-105 transition duration-300">
                    <img src={getCuratedCover("artist-yoasobi")} alt="YOASOBI" className="w-full h-full object-cover" />
                  </div>
                  <h5 className="font-bold text-xs text-zinc-100 group-hover:text-violet-400 transition">YOASOBI</h5>
                  <p className="text-[10px] text-zinc-500 mt-1">J-Pop Anthems</p>
                </div>
              </div>
            )}

            {/* Tab Contents: Explore Genres */}
            {exploreTab === "genres" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-5">
                {/* Pop */}
                <div
                  onClick={() => handleSelectCurated("genre-pop")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-5 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group text-center relative overflow-hidden"
                >
                  <div className="w-16 h-16 mx-auto bg-gradient-to-br from-violet-400 to-teal-600 rounded-2xl flex items-center justify-center mb-4 text-black shadow-lg group-hover:scale-110 transition duration-300">
                    <Music size={28} />
                  </div>
                  <h5 className="font-bold text-sm text-zinc-100 group-hover:text-violet-400 transition">Pop Hits</h5>
                  <p className="text-xs text-zinc-400 mt-1 line-clamp-2">High energy global hits.</p>
                </div>

                {/* Rock */}
                <div
                  onClick={() => handleSelectCurated("genre-rock")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-5 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group text-center relative overflow-hidden"
                >
                  <div className="w-16 h-16 mx-auto bg-gradient-to-br from-red-500 to-orange-700 rounded-2xl flex items-center justify-center mb-4 text-white shadow-lg group-hover:scale-110 transition duration-300">
                    <Flame size={28} />
                  </div>
                  <h5 className="font-bold text-sm text-zinc-100 group-hover:text-red-400 transition">Rock Legends</h5>
                  <p className="text-xs text-zinc-400 mt-1 line-clamp-2">Stadium riffs & drums.</p>
                </div>

                {/* Hip-Hop */}
                <div
                  onClick={() => handleSelectCurated("genre-hiphop")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-5 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group text-center relative overflow-hidden"
                >
                  <div className="w-16 h-16 mx-auto bg-gradient-to-br from-purple-500 to-indigo-750 rounded-2xl flex items-center justify-center mb-4 text-white shadow-lg group-hover:scale-110 transition duration-300">
                    <Compass size={28} />
                  </div>
                  <h5 className="font-bold text-sm text-zinc-100 group-hover:text-purple-400 transition">Hip-Hop & Rap</h5>
                  <p className="text-xs text-zinc-400 mt-1 line-clamp-2">Top flows & heavy bass.</p>
                </div>

                {/* EDM */}
                <div
                  onClick={() => handleSelectCurated("genre-edm")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-5 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group text-center relative overflow-hidden"
                >
                  <div className="w-16 h-16 mx-auto bg-gradient-to-br from-sky-400 to-blue-600 rounded-2xl flex items-center justify-center mb-4 text-black shadow-lg group-hover:scale-110 transition duration-300">
                    <Sparkles size={28} />
                  </div>
                  <h5 className="font-bold text-sm text-zinc-100 group-hover:text-sky-400 transition">Electronic (EDM)</h5>
                  <p className="text-xs text-zinc-400 mt-1 line-clamp-2">Pulsating festival beats.</p>
                </div>

                {/* Lofi */}
                <div
                  onClick={() => handleSelectCurated("genre-lofi")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-5 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group text-center relative overflow-hidden"
                >
                  <div className="w-16 h-16 mx-auto bg-gradient-to-br from-amber-400 to-yellow-600 rounded-2xl flex items-center justify-center mb-4 text-black shadow-lg group-hover:scale-110 transition duration-300">
                    <Clock size={28} />
                  </div>
                  <h5 className="font-bold text-sm text-zinc-100 group-hover:text-amber-400 transition">Lo-Fi Beats</h5>
                  <p className="text-xs text-zinc-400 mt-1 line-clamp-2">Chill study & sleep loops.</p>
                </div>
              </div>
            )}

            {/* Tab Contents: Languages & Regions */}
            {exploreTab === "languages" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-5">
                {/* English */}
                <div
                  onClick={() => handleSelectCurated("lang-english")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group relative overflow-hidden"
                >
                  <div className="aspect-[4/3] rounded-xl overflow-hidden bg-zinc-800 mb-3 relative">
                    <img src={getCuratedCover("lang-english")} alt="English" className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                  </div>
                  <h5 className="font-bold text-sm text-zinc-100 group-hover:text-violet-400 transition">English Hits</h5>
                  <p className="text-[11px] text-zinc-500 mt-1">Billboard Hot 100 leaders</p>
                </div>

                {/* Spanish */}
                <div
                  onClick={() => handleSelectCurated("lang-spanish")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group relative overflow-hidden"
                >
                  <div className="aspect-[4/3] rounded-xl overflow-hidden bg-zinc-800 mb-3 relative">
                    <img src={getCuratedCover("lang-spanish")} alt="Spanish" className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                  </div>
                  <h5 className="font-bold text-sm text-zinc-100 group-hover:text-violet-400 transition">Spanish / Latin</h5>
                  <p className="text-[11px] text-zinc-500 mt-1">Reggaeton & Latin rhythms</p>
                </div>

                {/* K-Pop */}
                <div
                  onClick={() => handleSelectCurated("lang-kpop")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group relative overflow-hidden"
                >
                  <div className="aspect-[4/3] rounded-xl overflow-hidden bg-zinc-800 mb-3 relative">
                    <img src={getCuratedCover("lang-kpop")} alt="K-Pop" className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                  </div>
                  <h5 className="font-bold text-sm text-zinc-100 group-hover:text-violet-400 transition">K-Pop Spotlight</h5>
                  <p className="text-[11px] text-zinc-500 mt-1">Hits straight from Seoul</p>
                </div>

                {/* J-Pop */}
                <div
                  onClick={() => handleSelectCurated("lang-jpop")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group relative overflow-hidden"
                >
                  <div className="aspect-[4/3] rounded-xl overflow-hidden bg-zinc-800 mb-3 relative">
                    <img src={getCuratedCover("lang-jpop")} alt="J-Pop" className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                  </div>
                  <h5 className="font-bold text-sm text-zinc-100 group-hover:text-violet-400 transition">J-Pop & Anime</h5>
                  <p className="text-[11px] text-zinc-500 mt-1">Japanese charts & Osts</p>
                </div>

                {/* Hindi */}
                <div
                  onClick={() => handleSelectCurated("lang-hindi")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group relative overflow-hidden"
                >
                  <div className="aspect-[4/3] rounded-xl overflow-hidden bg-zinc-800 mb-3 relative">
                    <img src={getCuratedCover("lang-hindi")} alt="Hindi" className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                  </div>
                  <h5 className="font-bold text-sm text-zinc-100 group-hover:text-violet-400 transition">Hindi & Bollywood</h5>
                  <p className="text-[11px] text-zinc-500 mt-1">Romantic cinema anthems</p>
                </div>

                {/* Tamil */}
                <div
                  onClick={() => handleSelectCurated("lang-tamil")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group relative overflow-hidden"
                >
                  <div className="aspect-[4/3] rounded-xl overflow-hidden bg-zinc-800 mb-3 relative">
                    <img src={getCuratedCover("lang-tamil")} alt="Tamil" className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                  </div>
                  <h5 className="font-bold text-sm text-zinc-100 group-hover:text-violet-400 transition">Tamil Hits</h5>
                  <p className="text-[11px] text-zinc-500 mt-1">Kollywood top melodies</p>
                </div>

                {/* Telugu */}
                <div
                  onClick={() => handleSelectCurated("lang-telugu")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group relative overflow-hidden"
                >
                  <div className="aspect-[4/3] rounded-xl overflow-hidden bg-zinc-800 mb-3 relative">
                    <img src={getCuratedCover("lang-telugu")} alt="Telugu" className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                  </div>
                  <h5 className="font-bold text-sm text-zinc-100 group-hover:text-violet-400 transition">Telugu Hits</h5>
                  <p className="text-[11px] text-zinc-500 mt-1">Tollywood chartbusters</p>
                </div>

                {/* Malayalam */}
                <div
                  onClick={() => handleSelectCurated("lang-malayalam")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group relative overflow-hidden"
                >
                  <div className="aspect-[4/3] rounded-xl overflow-hidden bg-zinc-800 mb-3 relative">
                    <img src={getCuratedCover("lang-malayalam")} alt="Malayalam" className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                  </div>
                  <h5 className="font-bold text-sm text-zinc-100 group-hover:text-violet-400 transition">Malayalam Hits</h5>
                  <p className="text-[11px] text-zinc-500 mt-1">Kerala melodies & indie</p>
                </div>
              </div>
            )}

            {/* Tab Contents: Curated Suggestions */}
            {exploreTab === "suggestions" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-5">
                {/* Discover Weekly */}
                <div
                  onClick={() => handleSelectCurated("made-discover-weekly")}
                  className="bg-gradient-to-br from-zinc-900/60 to-purple-950/20 hover:from-zinc-900/80 hover:to-purple-950/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/40 hover:border-purple-800/30 group relative overflow-hidden"
                >
                  <div className="aspect-square rounded-xl overflow-hidden bg-zinc-800 mb-3 relative">
                    <img
                      src={getCuratedCover("made-discover-weekly")}
                      alt="Discover Weekly"
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition duration-200 flex items-center justify-center">
                      <div className="bg-violet-500 text-black p-3.5 rounded-full shadow-lg transform translate-y-3 group-hover:translate-y-0 transition duration-300">
                        <Play size={20} fill="black" />
                      </div>
                    </div>
                    <span className="absolute top-3 left-3 bg-purple-500 text-white font-extrabold text-[9px] uppercase px-2.5 py-1 rounded-md font-mono tracking-wider">
                      For You
                    </span>
                  </div>
                  <h5 className="font-bold text-sm text-zinc-100 group-hover:text-violet-400 transition">Discover Weekly</h5>
                  <p className="text-xs text-zinc-400 mt-1.5 line-clamp-2 leading-relaxed">
                    {listeningProfile.topArtists.length > 0
                      ? `Fresh discoveries tailored to your affinity for ${listeningProfile.topArtists.slice(0, 2).join(", ")} and ${listeningProfile.topGenres[0] || "your favorite genres"}.`
                      : "A customized set of gems picked specifically for your taste. Refreshes weekly."}
                  </p>
                </div>

                {/* Daily Mix 1 */}
                <div
                  onClick={() => handleSelectCurated("made-daily-mix-1")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group relative overflow-hidden"
                >
                  <div className="aspect-square rounded-xl overflow-hidden bg-zinc-800 mb-3 relative">
                    <img
                      src={getCuratedCover("made-daily-mix-1")}
                      alt="Daily Mix 1"
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition duration-200 flex items-center justify-center">
                      <div className="bg-violet-500 text-black p-3.5 rounded-full shadow-lg transform translate-y-3 group-hover:translate-y-0 transition duration-300">
                        <Play size={20} fill="black" />
                      </div>
                    </div>
                    <span className="absolute top-3 left-3 bg-amber-500 text-black font-extrabold text-[9px] uppercase px-2.5 py-1 rounded-md font-mono tracking-wider">
                      Daily Mix 1
                    </span>
                  </div>
                  <h5 className="font-bold text-sm text-zinc-100 group-hover:text-violet-400 transition">{dailyMixMeta.mix1.title}</h5>
                  <p className="text-xs text-zinc-400 mt-1.5 line-clamp-2 leading-relaxed">
                    {dailyMixMeta.mix1.description}
                  </p>
                </div>

                {/* Daily Mix 2 */}
                <div
                  onClick={() => handleSelectCurated("made-daily-mix-2")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group relative overflow-hidden"
                >
                  <div className="aspect-square rounded-xl overflow-hidden bg-zinc-800 mb-3 relative">
                    <img
                      src={getCuratedCover("made-daily-mix-2")}
                      alt="Daily Mix 2"
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition duration-200 flex items-center justify-center">
                      <div className="bg-violet-500 text-black p-3.5 rounded-full shadow-lg transform translate-y-3 group-hover:translate-y-0 transition duration-300">
                        <Play size={20} fill="black" />
                      </div>
                    </div>
                    <span className="absolute top-3 left-3 bg-sky-500 text-black font-extrabold text-[9px] uppercase px-2.5 py-1 rounded-md font-mono tracking-wider">
                      Daily Mix 2
                    </span>
                  </div>
                  <h5 className="font-bold text-sm text-zinc-100 group-hover:text-violet-400 transition">{dailyMixMeta.mix2.title}</h5>
                  <p className="text-xs text-zinc-400 mt-1.5 line-clamp-2 leading-relaxed">
                    {dailyMixMeta.mix2.description}
                  </p>
                </div>

                {/* Release Radar */}
                <div
                  onClick={() => handleSelectCurated("made-release-radar")}
                  className="bg-zinc-900/40 hover:bg-zinc-800/40 rounded-2xl p-4 cursor-pointer transition-all duration-300 border border-zinc-800/30 hover:border-zinc-700/50 group relative overflow-hidden"
                >
                  <div className="aspect-square rounded-xl overflow-hidden bg-zinc-800 mb-3 relative">
                    <img
                      src={getCuratedCover("made-release-radar")}
                      alt="Release Radar"
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition duration-200 flex items-center justify-center">
                      <div className="bg-violet-500 text-black p-3.5 rounded-full shadow-lg transform translate-y-3 group-hover:translate-y-0 transition duration-300">
                        <Play size={20} fill="black" />
                      </div>
                    </div>
                    <span className="absolute top-3 left-3 bg-violet-500 text-black font-extrabold text-[9px] uppercase px-2.5 py-1 rounded-md font-mono tracking-wider">
                      Just Out
                    </span>
                  </div>
                  <h5 className="font-bold text-sm text-zinc-100 group-hover:text-violet-400 transition">Release Radar</h5>
                  <p className="text-xs text-zinc-400 mt-1.5 line-clamp-2 leading-relaxed">
                    New fresh tracks from artists you love, compiled this morning.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Edit Playlist Modal */}
      {isEditingPlaylist && selectedPlaylist && onUpdatePlaylist && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
          onClick={() => setIsEditingPlaylist(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              onUpdatePlaylist(selectedPlaylist.id, {
                name: editPlName.trim() || selectedPlaylist.name,
                description: editPlDesc.trim(),
                coverUrl: editPlCover.trim(),
              });
              setIsEditingPlaylist(false);
            }}
            className="w-full max-w-md rounded-3xl bg-zinc-950/95 border border-white/10 shadow-2xl p-5 space-y-4 text-white"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold tracking-tight">Edit playlist details</h3>
              <button
                type="button"
                onClick={() => setIsEditingPlaylist(false)}
                className="p-1.5 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">Name</label>
                <input
                  type="text"
                  value={editPlName}
                  onChange={(e) => setEditPlName(e.target.value)}
                  className="mt-1 w-full bg-zinc-900 border border-white/10 focus:border-violet-500/60 rounded-xl px-3 py-2 text-sm text-white outline-none"
                  required
                />
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">Description</label>
                <textarea
                  value={editPlDesc}
                  onChange={(e) => setEditPlDesc(e.target.value)}
                  rows={2}
                  className="mt-1 w-full bg-zinc-900 border border-white/10 focus:border-violet-500/60 rounded-xl px-3 py-2 text-sm text-white outline-none resize-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">Cover Image URL or Upload</label>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="text"
                    value={editPlCover}
                    onChange={(e) => setEditPlCover(e.target.value)}
                    placeholder="https://..."
                    className="flex-1 bg-zinc-900 border border-white/10 focus:border-violet-500/60 rounded-xl px-3 py-2 text-xs text-white outline-none min-w-0"
                  />
                  <label className="bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold px-3 py-2 rounded-xl border border-white/10 cursor-pointer shrink-0">
                    Upload
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === "string") setEditPlCover(reader.result);
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsEditingPlaylist(false)}
                className="px-4 py-2 rounded-full text-xs font-semibold text-zinc-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-full bg-violet-500 hover:bg-violet-400 text-black text-xs font-extrabold cursor-pointer transition"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Tracks Table */}
      {selectedPlaylist && (
        <div className="bg-zinc-900/40 md:bg-zinc-900/30 border border-white/[0.06] md:border-zinc-800/40 rounded-2xl md:rounded-xl overflow-hidden p-2.5 sm:p-4 mt-4 md:mt-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3 md:mb-4 px-1">
            <h4 className="text-base md:text-lg font-bold font-sans text-zinc-200">
              Songs {playlistSearch.trim() ? `(${displayedTracks.length} of ${tracksToShow.length})` : ""}
            </h4>
            {tracksToShow.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                <div className="relative flex items-center">
                  <Search size={13} className="absolute left-2.5 text-zinc-500 pointer-events-none" />
                  <input
                    type="text"
                    value={playlistSearch}
                    onChange={(e) => setPlaylistSearch(e.target.value)}
                    placeholder="Find in playlist..."
                    className="bg-zinc-950/70 border border-white/10 focus:border-violet-500/50 rounded-lg pl-8 pr-3 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 outline-none w-44 sm:w-48"
                  />
                </div>
                <select
                  value={playlistSort}
                  onChange={(e) => setPlaylistSort(e.target.value as any)}
                  className="bg-zinc-950/70 border border-white/10 focus:border-violet-500/50 rounded-lg px-2.5 py-1.5 text-xs text-zinc-300 outline-none cursor-pointer"
                >
                  <option value="custom">Custom order</option>
                  <option value="title">Title (A–Z)</option>
                  <option value="artist">Artist (A–Z)</option>
                  <option value="album">Album (A–Z)</option>
                  <option value="duration">Duration</option>
                </select>
              </div>
            )}
          </div>

        {tracksToShow.length === 0 ? (
          <div className="text-center py-12 text-zinc-500">
            <Music size={40} className="mx-auto mb-3 opacity-30 animate-pulse" />
            <p className="text-sm">This playlist is currently empty.</p>
            {selectedPlaylist?.id === "liked-songs" && (
              <p className="text-xs text-zinc-600 mt-1">Tap the heart icon on any song across the app to save them here!</p>
            )}
          </div>
        ) : (
          <table className="w-full table-fixed text-left border-collapse text-zinc-300">
            <thead>
              <tr className="border-b border-zinc-800/60 text-zinc-500 text-xs font-mono font-bold tracking-wider uppercase">
                <th className="py-3 px-2 text-center w-11 hidden sm:table-cell">#</th>
                <th className="py-2.5 sm:py-3 px-2">Title</th>
                <th className="py-3 px-2 hidden md:table-cell w-[22%]">Album</th>
                <th className="py-3 px-2 hidden lg:table-cell w-[14%]">Genre</th>
                <th className="py-3 px-2 text-center w-16 hidden sm:table-cell">
                  <Clock size={15} className="inline-block" />
                </th>
                <th className="py-2.5 sm:py-3 px-2 text-center w-32 sm:w-36"></th>
              </tr>
            </thead>
            <tbody>
              {displayedTracks.map((track, index) => {
                const isSelected = currentTrack?.id === track.id || (
                  !!currentTrack &&
                  currentTrack.title === track.title &&
                  currentTrack.artist === track.artist
                );
                const liked = isTrackLiked(track);
                const inAnyPl = playlistTrackIds ? playlistTrackIds.has(track.id) : false;

                return (
                  <tr
                    key={track.id + "-" + index}
                    className={`border-b border-zinc-900/40 hover:bg-zinc-800/30 transition text-sm group ${
                      isSelected ? "bg-zinc-800/20 text-violet-400" : ""
                    }`}
                  >
                    {/* Index / Play Hover */}
                    <td className="py-3.5 px-3 text-center align-middle font-mono text-zinc-500 font-medium hidden sm:table-cell">
                      <span className="group-hover:hidden">{index + 1}</span>
                      <button
                        onClick={() => {
                          if (isSelected) {
                            onPlayPauseToggle();
                          } else {
                            onTrackSelect(track, tracksToShow);
                          }
                        }}
                        className="hidden group-hover:inline-block hover:scale-110 text-white cursor-pointer"
                      >
                        {isSelected && isPlaying ? (
                          <Pause size={14} fill="white" />
                        ) : (
                          <Play size={14} fill="white" />
                        )}
                      </button>
                    </td>

                    {/* Title & Artist */}
                    <td className="py-3.5 px-2 align-middle overflow-hidden">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 bg-zinc-800 rounded overflow-hidden shrink-0 border border-zinc-800">
                          <img
                            src={track.thumbnail}
                            alt={track.title}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        </div>
                        <div className="min-w-0 flex-1 pr-1">
                          <p
                            className={`font-semibold cursor-pointer line-clamp-2 leading-snug break-words flex items-center gap-1.5 ${
                              isSelected ? "text-violet-400" : "text-white"
                            }`}
                            onClick={() => onTrackSelect(track, tracksToShow)}
                          >
                            <span className="min-w-0">{track.title}</span>
                            <ExplicitBadge track={track} />
                          </p>
                          <p className="text-zinc-500 text-xs truncate">
                            <ArtistLinks artist={track.artist} onArtistClick={onArtistClick} linkClassName="hover:underline cursor-pointer hover:text-zinc-300 transition" />
                          </p>
                        </div>
                        {isSelected && isPlaying && (
                          <div className="flex items-end gap-0.5 h-3.5 pb-0.5 shrink-0 ml-1">
                            <span className="w-0.5 bg-violet-500 rounded-full animate-[equalizer_0.8s_ease-in-out_infinite_alternate]" style={{ animationDelay: "0.1s" }} />
                            <span className="w-0.5 bg-violet-500 rounded-full animate-[equalizer_1.2s_ease-in-out_infinite_alternate]" style={{ animationDelay: "0.4s" }} />
                            <span className="w-0.5 bg-violet-500 rounded-full animate-[equalizer_0.6s_ease-in-out_infinite_alternate]" style={{ animationDelay: "0.2s" }} />
                          </div>
                        )}
                      </div>
                    </td>

                    {/* Album */}
                    <td className="py-3.5 px-2 align-middle hidden md:table-cell text-zinc-400 overflow-hidden">
                      <span 
                        onClick={() => onAlbumClick && onAlbumClick(track.album || "Single", track.artist, track.thumbnail)}
                        className="hover:underline cursor-pointer hover:text-zinc-200 transition block truncate"
                      >
                        {track.album}
                      </span>
                    </td>

                    {/* Genre */}
                    <td className="py-3.5 px-2 align-middle hidden lg:table-cell text-zinc-500 font-medium overflow-hidden">
                      <span className="bg-white/[0.06] border border-white/[0.08] px-2 py-0.5 rounded text-xs inline-block max-w-full truncate align-middle">
                        {track.genre || "Music"}
                      </span>
                    </td>

                    {/* Duration */}
                    <td className="py-3.5 px-3 text-center align-middle font-mono text-zinc-500 text-xs hidden sm:table-cell">
                      {track.duration}
                    </td>

                    {/* Like / Playlist / Reorder / Remove / Download Actions */}
                    <td className="py-3 px-1 sm:py-3.5 sm:px-2 text-center align-middle">
                      <div className="flex items-center justify-center gap-1.5 sm:gap-2">
                        {canReorder && (
                          <div className="hidden md:flex flex-col gap-0.5 opacity-0 group-hover:opacity-100 transition">
                            <button
                              disabled={index === 0}
                              onClick={() => onMoveTrackInPlaylist && selectedPlaylist && onMoveTrackInPlaylist(selectedPlaylist.id, index, index - 1)}
                              className="text-zinc-500 hover:text-white disabled:opacity-20 cursor-pointer"
                              title="Move up"
                            >
                              <ArrowUp size={12} />
                            </button>
                            <button
                              disabled={index === displayedTracks.length - 1}
                              onClick={() => onMoveTrackInPlaylist && selectedPlaylist && onMoveTrackInPlaylist(selectedPlaylist.id, index, index + 1)}
                              className="text-zinc-500 hover:text-white disabled:opacity-20 cursor-pointer"
                              title="Move down"
                            >
                              <ArrowDown size={12} />
                            </button>
                          </div>
                        )}
                        <button
                          onClick={() => onToggleLike(track)}
                          className={`transition cursor-pointer ${
                            liked ? "text-violet-500 scale-110" : "text-zinc-600 hover:text-zinc-300"
                          }`}
                          title={liked ? "Unlike Song" : "Like Song"}
                        >
                          <Heart size={15} fill={liked ? "currentColor" : "none"} />
                        </button>
                        {onAddToPlaylist && (
                          <button
                            onClick={() => onAddToPlaylist(track)}
                            className={`transition cursor-pointer ${
                              inAnyPl ? "text-violet-400" : "text-zinc-600 hover:text-zinc-300"
                            }`}
                            title={inAnyPl ? "In a playlist — click to manage" : "Add to playlist"}
                          >
                            {inAnyPl ? <ListChecks size={15} /> : <ListPlus size={15} />}
                          </button>
                        )}
                        {isCustomPlaylist && onRemoveTrackFromPlaylist && selectedPlaylist && (
                          <button
                            onClick={() => onRemoveTrackFromPlaylist(selectedPlaylist.id, track.id)}
                            className="text-zinc-600 hover:text-red-400 transition cursor-pointer"
                            title="Remove from this playlist"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                        {selectedPlaylist?.id === "downloaded-songs" ? (
                          <button
                            onClick={() => onDeleteDownloadedTrack && onDeleteDownloadedTrack(track)}
                            className="text-red-500 hover:text-red-400 transition cursor-pointer"
                            title="Delete downloaded song"
                          >
                            <Trash2 size={15} />
                          </button>
                        ) : (
                          <button
                            onClick={() => onDownloadTrack(track)}
                            className={`transition cursor-pointer ${
                              downloadedTracks.some((t) => t.id === track.id)
                                ? "text-violet-400"
                                : "text-zinc-600 hover:text-zinc-300"
                            }`}
                            title={downloadedTracks.some((t) => t.id === track.id) ? "Downloaded for Offline Playback" : "Download MP3 / Offline"}
                          >
                            {downloadedTracks.some((t) => t.id === track.id) ? (
                              <Check size={15} className="stroke-[3]" />
                            ) : (
                              <Download size={15} />
                            )}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      )}



      {/* Centralized Media Export Hub */}
      <div id="media-export-hub" className="mt-8 bg-zinc-900/40 border border-zinc-800/40 rounded-xl p-6">
        <div className="flex items-center gap-2.5 mb-2">
          <FolderArchive className="text-violet-400" size={22} />
          <h4 className="text-lg font-bold font-sans text-zinc-100">Media & Playlist Export Hub</h4>
        </div>
        <p className="text-zinc-400 text-xs leading-relaxed max-w-3xl mb-6">
          Download your personal playlists and libraries as standard <span className="text-violet-400 font-mono">.M3U</span> files for universal audio player compatibility, or compile high-fidelity, metadata-tagged placeholder <span className="text-violet-400 font-mono">.MP3</span> files into a single <span className="text-violet-400 font-mono">.ZIP</span> archive for offline playback.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Default/System Playlists */}
          <div className="bg-zinc-900/60 rounded-xl p-4 border border-zinc-800/60 flex flex-col justify-between">
            <div>
              <span className="text-[10px] font-mono uppercase font-bold text-violet-400 tracking-wider">Library Channels</span>
              <h5 className="text-sm font-bold text-zinc-200 mt-1 mb-3">Core Curations & Likes</h5>
              
              <div className="space-y-3">
                {/* Liked Tracks Row */}
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-zinc-800/20 hover:bg-zinc-800/40 transition">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Heart size={14} className="text-violet-500 shrink-0" fill="currentColor" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-zinc-300 truncate">Liked Tracks</p>
                      <p className="text-[10px] font-mono text-zinc-500">{likedTracks.length} tracks</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => handleExportM3U("Liked Tracks", likedTracks)}
                      className="p-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-violet-400 rounded transition cursor-pointer"
                      title="Export Liked Tracks as M3U"
                    >
                      <FileDown size={14} />
                    </button>
                    <button
                      onClick={() => handleExportZIP("Liked Tracks", likedTracks)}
                      disabled={isExportingZip !== null}
                      className="p-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-violet-400 rounded transition cursor-pointer disabled:opacity-50"
                      title="Export Liked Tracks as ZIP of MP3s"
                    >
                      {isExportingZip === "Liked Tracks" ? (
                        <span className="w-3.5 h-3.5 block border-2 border-violet-400 border-t-transparent rounded-full animate-spin"></span>
                      ) : (
                        <FolderArchive size={14} />
                      )}
                    </button>
                  </div>
                </div>

                {/* Offline Downloads Row */}
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-zinc-800/20 hover:bg-zinc-800/40 transition">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Download size={14} className="text-violet-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-zinc-300 truncate">Offline Saved Songs</p>
                      <p className="text-[10px] font-mono text-zinc-500">{downloadedTracks.length} tracks</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => handleExportM3U("Offline Downloads", downloadedTracks)}
                      className="p-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-violet-400 rounded transition cursor-pointer"
                      title="Export Offline Saved Songs as M3U"
                    >
                      <FileDown size={14} />
                    </button>
                    <button
                      onClick={() => handleExportZIP("Offline Downloads", downloadedTracks)}
                      disabled={isExportingZip !== null}
                      className="p-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-violet-400 rounded transition cursor-pointer disabled:opacity-50"
                      title="Export Offline Saved Songs as ZIP of MP3s"
                    >
                      {isExportingZip === "Offline Downloads" ? (
                        <span className="w-3.5 h-3.5 block border-2 border-violet-400 border-t-transparent rounded-full animate-spin"></span>
                      ) : (
                        <FolderArchive size={14} />
                      )}
                    </button>
                  </div>
                </div>

              </div>
            </div>
          </div>

          {/* User Playlists */}
          <div className="bg-zinc-900/60 rounded-xl p-4 border border-zinc-800/60 flex flex-col justify-between">
            <div>
              <span className="text-[10px] font-mono uppercase font-bold text-violet-400 tracking-wider">Dynamic Mixes</span>
              <h5 className="text-sm font-bold text-zinc-200 mt-1 mb-3">Custom Playlists</h5>
              
              {playlists.length === 0 ? (
                <div className="text-center py-8 text-zinc-600 flex flex-col items-center justify-center">
                  <Music size={24} className="opacity-20 mb-2" />
                  <p className="text-xs font-medium">No custom playlists created yet.</p>
                  <p className="text-[10px] text-zinc-500 mt-1">Import from Spotify or create your own custom list!</p>
                </div>
              ) : (
                <div className="space-y-3 max-h-[145px] overflow-y-auto pr-1">
                  {playlists.map((pl) => (
                    <div key={pl.id} className="flex items-center justify-between p-2.5 rounded-lg bg-zinc-800/20 hover:bg-zinc-800/40 transition">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-6 h-6 rounded overflow-hidden shrink-0 bg-zinc-800">
                          <img src={getPlaceholderUrl(pl.coverUrl || "")} alt={pl.name} className="w-full h-full object-cover" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-zinc-300 truncate">{pl.name}</p>
                          <p className="text-[10px] font-mono text-zinc-500">{(pl.tracks || []).length} tracks</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => handleExportM3U(pl.name, pl.tracks || [])}
                          className="p-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-violet-400 rounded transition cursor-pointer"
                          title={`Export ${pl.name} as M3U`}
                        >
                          <FileDown size={14} />
                        </button>
                        <button
                          onClick={() => handleExportZIP(pl.name, pl.tracks || [])}
                          disabled={isExportingZip !== null}
                          className="p-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-violet-400 rounded transition cursor-pointer disabled:opacity-50"
                          title={`Export ${pl.name} as ZIP of MP3s`}
                        >
                          {isExportingZip === pl.name ? (
                            <span className="w-3.5 h-3.5 block border-2 border-violet-400 border-t-transparent rounded-full animate-spin"></span>
                          ) : (
                            <FolderArchive size={14} />
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Informative Guidance Footer */}
        <div className="mt-4 p-3 rounded-lg bg-violet-500/5 border border-violet-500/10 flex items-start gap-2.5">
          <CheckCircle size={15} className="text-violet-400 shrink-0 mt-0.5" />
          <div className="text-[11px] text-zinc-400 leading-relaxed">
            <span className="font-semibold text-violet-400">Metadata Calibration Enabled:</span> Every exported MP3 contains high-fidelity <span className="font-mono text-zinc-300 font-bold">ID3v2.3</span> tags embedding the correct Title, Artist, and Album parameters. Media players like VLC, iTunes, or car receivers will parse track titles instantly. To play, simply load the M3U playlist file directly in your preferred external media player.
          </div>
        </div>
      </div>
    </div>
  );
}
