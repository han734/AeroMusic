import { useState, useEffect, useCallback, useRef, useMemo, lazy, Suspense } from "react";
import { registerPlugin, Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import Sidebar from "./components/Sidebar";
import MobileNav from "./components/MobileNav";
import HomeDashboard from "./components/HomeDashboard";
import SearchDashboard from "./components/SearchDashboard";
import MusicPlayerBar from "./components/MusicPlayerBar";
import YoutubeStreamPlayer from "./components/YoutubeStreamPlayer";
import MyLibrary from "./components/MyLibrary";
import MiniPlayer from "./components/MiniPlayer";
import ExtendedPlayer from "./components/ExtendedPlayer";
import ArtistProfile from "./components/ArtistProfile";
import AuthPanel from "./components/AuthPanel";
import AlbumView from "./components/AlbumView";
import GlobalHeader from "./components/GlobalHeader";
import LandingPage from "./components/LandingPage";
import UserProfileView from "./components/UserProfileView";
import type { FmStation } from "./components/RadioHub";

// Lazy-loaded heavy tabs and modals to shrink the initial JS bundle
const LyricsAnalyzer = lazy(() => import("./components/LyricsAnalyzer"));
const SpotifyImporter = lazy(() => import("./components/SpotifyImporter"));
const SettingsPanel = lazy(() => import("./components/SettingsPanel"));
const ListeningRoom = lazy(() => import("./components/ListeningRoom"));
const AeroWrapped = lazy(() => import("./components/AeroWrapped"));
const RadioHub = lazy(() => import("./components/RadioHub"));
const FmExtendedPlayer = lazy(() => import("./components/FmExtendedPlayer"));
const FmIdentifyModal = lazy(() => import("./components/FmIdentifyModal"));
const ConnectDevicesModal = lazy(() => import("./components/ConnectDevicesModal"));
const AddToPlaylistModal = lazy(() => import("./components/AddToPlaylistModal"));

function TabLoadingFallback() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3 text-white/50">
      <Loader2 className="w-6 h-6 animate-spin text-white/70" />
      <span className="text-xs font-medium tracking-wider uppercase">Loading...</span>
    </div>
  );
}
import { AnimatePresence } from "motion/react";
import Hls from "hls.js";
import ShareSongModal from "./components/ShareSongModal";
import type { ConnectedDeviceInfo } from "./components/ConnectDevicesModal";
import { Track, Playlist, UserProfile, ListeningStats, SupportTicket, SystemAnnouncement } from "./types";
import { aeroFetch, getWebSocketUrl, getApiBaseUrl, probeEndpoint, saveApiBaseUrl, CLOUD_API_ENDPOINT } from "./lib/api";
import { splitArtists as splitArtistCredits } from "./lib/artistUtils";
import { preloadNextTrack } from "./lib/streamPreloader";
import { isUnresolvedTrackId, resolveTrackVideoId } from "./lib/exportUtils";
import { initOfflineStorage, saveTrackOffline, getLocalTrackUri } from "./lib/offlineStorage";
import { resolveBestYouTubeTrack } from "./lib/youtubeResolver";
import { getAllowExplicitContent } from "./lib/contentFilter";
import { recordListeningHistory } from "./lib/recommendationEngine";
import { ytMusicGetCharts, ytMusicGetNewReleases, ytMusicGetTrackRadio } from "./lib/ytMusicService";
import CarModeModal from "./components/CarModeModal";
import KeyboardShortcutsModal from "./components/KeyboardShortcutsModal";
import { Check, X, Loader2, MessageSquare, RefreshCw, Radio, Square, Volume2, VolumeX, WifiOff, Moon } from "lucide-react";
import { appToast, appConfirm } from "./components/ToastProvider";
import { triggerHaptic } from "./lib/haptics";

// Helper function to merge cumulative listening stats across devices and sessions
// Respects statsResetAt timestamps so cleared stats are never resurrected by stale local caches
function mergeListeningStats(base?: ListeningStats | null, incoming?: ListeningStats | null): ListeningStats {
  const baseReset = Number(base?.statsResetAt) || 0;
  const incReset = Number(incoming?.statsResetAt) || 0;
  if (baseReset > incReset) {
    return {
      totalDuration: base?.totalDuration || 0,
      statsResetAt: baseReset,
      songPlays: { ...(base?.songPlays || {}) },
      artistPlays: { ...(base?.artistPlays || {}) },
      genrePlays: { ...(base?.genrePlays || {}) }
    };
  }
  if (incReset > baseReset) {
    return {
      totalDuration: incoming?.totalDuration || 0,
      statsResetAt: incReset,
      songPlays: { ...(incoming?.songPlays || {}) },
      artistPlays: { ...(incoming?.artistPlays || {}) },
      genrePlays: { ...(incoming?.genrePlays || {}) }
    };
  }

  const result: ListeningStats = {
    totalDuration: Math.max(base?.totalDuration || 0, incoming?.totalDuration || 0),
    statsResetAt: Math.max(baseReset, incReset) || undefined,
    songPlays: { ...(base?.songPlays || {}) },
    artistPlays: { ...(base?.artistPlays || {}) },
    genrePlays: { ...(base?.genrePlays || {}) }
  };

  if (incoming?.songPlays && typeof incoming.songPlays === "object") {
    for (const [id, song] of Object.entries(incoming.songPlays)) {
      if (!result.songPlays[id]) {
        result.songPlays[id] = { ...song };
      } else {
        result.songPlays[id] = {
          ...result.songPlays[id],
          count: Math.max(Number(result.songPlays[id].count) || 0, Number((song as any).count) || 0)
        };
      }
    }
  }

  if (incoming?.artistPlays && typeof incoming.artistPlays === "object") {
    for (const [artist, count] of Object.entries(incoming.artistPlays)) {
      const existing = Number(result.artistPlays[artist]) || 0;
      const inc = Number(count) || 0;
      result.artistPlays[artist] = Math.max(existing, inc);
    }
  }

  if (incoming?.genrePlays && typeof incoming.genrePlays === "object") {
    for (const [genre, count] of Object.entries(incoming.genrePlays)) {
      const existing = Number(result.genrePlays[genre]) || 0;
      const inc = Number(count) || 0;
      result.genrePlays[genre] = Math.max(existing, inc);
    }
  }

  return result;
}

import { MediaNotification } from "./lib/mediaNotification";

export default function App() {
  const [activeTab, setActiveTab] = useState<string>("home");
  const [catalog, setCatalog] = useState<Track[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  
  // Artist & Album selection state
  const [selectedArtistName, setSelectedArtistName] = useState<string | null>(null);
  const [selectedAlbum, setSelectedAlbum] = useState<{ title: string; artist: string; thumbnail?: string } | null>(null);

  const handleArtistClick = useCallback((artistName: string) => {
    setSelectedArtistName(artistName);
    setActiveTab("artist");
  }, []);

  const handleAlbumClick = useCallback((albumName: string, artistName: string, thumbnail?: string) => {
    setSelectedAlbum({ title: albumName, artist: artistName, thumbnail });
    setActiveTab("album");
  }, []);
  
  // Player state
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [tracksContext, setTracksContext] = useState<Track[]>([]);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [volume, setVolume] = useState<number>(50);
  const [progress, setProgress] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [newReleases, setNewReleases] = useState<Track[]>([]);
  const [shuffle, setShuffle] = useState<boolean>(false);
  const [repeat, setRepeat] = useState<boolean>(false);
  const [showVideo, setShowVideo] = useState<boolean>(false);
  const [seekToTime, setSeekToTime] = useState<number | null>(null);

  // Compact & Extended Player states
  const [activeVideoIdOverride, setActiveVideoIdOverride] = useState<string | null>(null);
  const [isMiniPlayer, setIsMiniPlayer] = useState<boolean>(false);
  const [isExtendedPlayer, setIsExtendedPlayer] = useState<boolean>(false);
  const [shareTrack, setShareTrack] = useState<Track | null>(null);
  const [playlistModalTrack, setPlaylistModalTrack] = useState<Track | null>(null);
  const [undoPlaylistRemove, setUndoPlaylistRemove] = useState<{ playlistId: string; playlistName: string; track: Track; index: number } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Co-Listening Room States
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [roomMembers, setRoomMembers] = useState<Array<{ id: string; username: string; avatar: string; isHost?: boolean; verified?: boolean }>>([]);
  const [roomMessages, setRoomMessages] = useState<Array<{ id: string; username: string; avatar: string; text: string; timestamp: string }>>([]);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [lastRemoteSync, setLastRemoteSync] = useState<{ track: Track | null; isPlaying: boolean; progressSeconds: number; timestamp: number } | null>(null);
  const [pendingRoomCode, setPendingRoomCode] = useState<string | null>(() => {
    try {
      const raw = new URLSearchParams(window.location.search).get("room");
      if (!raw) return null;
      const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 32);
      return cleaned.length >= 3 ? cleaned : null;
    } catch {
      return null;
    }
  });
  const [guestJoinName, setGuestJoinName] = useState<string>(() => localStorage.getItem("aero-listening-username") || "");
  const [guestJoinAvatar, setGuestJoinAvatar] = useState<string>(() => localStorage.getItem("aero-listening-avatar") || "🎧");
  const [showAuthInsteadOfGuest, setShowAuthInsteadOfGuest] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [isOfflineMode, setIsOfflineMode] = useState<boolean>(false);
  const [sleepTimerEndAt, setSleepTimerEndAt] = useState<number | null>(null);
  const [sleepAtEndOfTrack, setSleepAtEndOfTrack] = useState<boolean>(false);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number>(0);
  const lastNonZeroVolumeRef = useRef<number>(75);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [normalizeAudio, setNormalizeAudio] = useState<boolean>(() => {
    try { return localStorage.getItem("aero_loudness_norm") === "true"; } catch { return false; }
  });
  const [isCarModeOpen, setIsCarModeOpen] = useState<boolean>(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);
  const autoplayFetchingRef = useRef<boolean>(false);

  useEffect(() => {
    const syncNorm = () => {
      try { setNormalizeAudio(localStorage.getItem("aero_loudness_norm") === "true"); } catch {}
    };
    window.addEventListener("aero-settings-updated", syncNorm);
    return () => window.removeEventListener("aero-settings-updated", syncNorm);
  }, []);
  const [explicitLogout, setExplicitLogout] = useState<boolean>(false);
  const [showLandingPage, setShowLandingPage] = useState<boolean>(false);

  // Support complaint box & two-way ticket communication states
  const [showSupportModal, setShowSupportModal] = useState<boolean>(false);
  const [supportModalTab, setSupportModalTab] = useState<"new" | "list">("new");
  const [supportTitle, setSupportTitle] = useState<string>("");
  const [supportDesc, setSupportDesc] = useState<string>("");
  const [isSubmittingSupport, setIsSubmittingSupport] = useState<boolean>(false);
  const [supportError, setSupportError] = useState<string>("");
  const [supportSuccess, setSupportSuccess] = useState<boolean>(false);
  const [myTickets, setMyTickets] = useState<SupportTicket[]>([]);
  const [loadingTickets, setLoadingTickets] = useState<boolean>(false);

  const fetchMyTickets = useCallback(async () => {
    setLoadingTickets(true);
    try {
      const headers: Record<string, string> = {};
      const token = localStorage.getItem("aero-session-token");
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }

      let ids: string[] = [];
      try {
        ids = JSON.parse(localStorage.getItem("aero-my-ticket-ids") || "[]");
      } catch {}

      const params = new URLSearchParams();
      if (currentUser?.username) {
        params.set("username", currentUser.username);
      }
      if (ids.length > 0) {
        params.set("ids", ids.join(","));
      }

      const query = params.toString() ? `?${params.toString()}` : "";
      const res = await aeroFetch(`/api/support/my-tickets${query}`, { headers });
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.tickets)) {
        setMyTickets(data.tickets);
      }
    } catch (err) {
      console.warn("Failed to fetch support tickets:", err);
    } finally {
      setLoadingTickets(false);
    }
  }, [currentUser?.username]);

  // Fetch tickets whenever the support modal is opened or user logs in
  useEffect(() => {
    if (showSupportModal) {
      fetchMyTickets();
    }
  }, [showSupportModal, fetchMyTickets]);

  const handleSubmitSupport = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supportTitle.trim() || !supportDesc.trim()) {
      setSupportError("Please fill in both fields.");
      return;
    }
    setSupportError("");
    setIsSubmittingSupport(true);

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json"
      };
      const token = localStorage.getItem("aero-session-token");
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }

      const res = await aeroFetch("/api/support/ticket", {
        method: "POST",
        headers,
        body: JSON.stringify({
          title: supportTitle,
          description: supportDesc
        })
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setSupportSuccess(true);
        if (data.ticketId) {
          try {
            const existing = JSON.parse(localStorage.getItem("aero-my-ticket-ids") || "[]");
            if (!existing.includes(data.ticketId)) {
              existing.unshift(data.ticketId);
              localStorage.setItem("aero-my-ticket-ids", JSON.stringify(existing));
            }
          } catch {}
        }
        setSupportTitle("");
        setSupportDesc("");
        // Refresh ticket list and navigate to view tickets after brief success prompt
        fetchMyTickets();
        setTimeout(() => {
          setSupportSuccess(false);
          setSupportModalTab("list");
        }, 1200);
      } else {
        setSupportError(data.error || "Submission failed.");
      }
    } catch (err) {
      setSupportError("Connection error. Try again.");
    } finally {
      setIsSubmittingSupport(false);
    }
  }, [supportTitle, supportDesc, fetchMyTickets]);

  const offlineGuestUser = useMemo(() => ({
    username: "Offline Guest",
    avatar: "📴",
    bio: "Listening in offline-resilient mode.",
    tier: "Standard",
    playlistsPublic: false,
    likedSongsPublic: false,
    playlists: [],
    likedTracks: []
  }), []);
  const [selectedProfileUsername, setSelectedProfileUsername] = useState<string | null>(null);

  // Hardware back button navigation history & exit confirmation
  const [showExitToast, setShowExitToast] = useState<boolean>(false);
  const tabHistoryRef = useRef<string[]>(["home"]);
  const isBackNavigatingRef = useRef<boolean>(false);
  const lastBackPressRef = useRef<number>(0);

  // Track tab navigation history
  useEffect(() => {
    if (isBackNavigatingRef.current) {
      isBackNavigatingRef.current = false;
      return;
    }
    const history = tabHistoryRef.current;
    if (history[history.length - 1] !== activeTab) {
      history.push(activeTab);
      if (history.length > 30) history.shift();
    }
  }, [activeTab]);

  const backButtonHandlerRef = useRef<() => void>(() => {});

  useEffect(() => {
    backButtonHandlerRef.current = () => {
      // 1. Support complaint modal
      if (showSupportModal) {
        setShowSupportModal(false);
        return;
      }

      // 2. MV / Video Fullscreen View
      if (showVideo) {
        setShowVideo(false);
        return;
      }

      // 3. Extended Player modal
      if (isFmIdentifyOpen) {
        setIsFmIdentifyOpen(false);
        return;
      }
      if (isFmExtendedOpen) {
        setIsFmExtendedOpen(false);
        return;
      }
      if (isExtendedPlayer) {
        setIsExtendedPlayer(false);
        return;
      }

      // 4. Mini Player
      if (isMiniPlayer) {
        setIsMiniPlayer(false);
        return;
      }

      // 5. Deep-dive sub-views
      if (selectedProfileUsername) {
        setSelectedProfileUsername(null);
        return;
      }
      if (selectedAlbum) {
        setSelectedAlbum(null);
        if (activeTab === "album") {
          if (tabHistoryRef.current.length > 1) {
            tabHistoryRef.current.pop();
            const prev = tabHistoryRef.current[tabHistoryRef.current.length - 1];
            isBackNavigatingRef.current = true;
            setActiveTab(prev);
          } else {
            isBackNavigatingRef.current = true;
            setActiveTab("home");
          }
        }
        return;
      }
      if (selectedArtistName) {
        setSelectedArtistName(null);
        if (activeTab === "artist") {
          if (tabHistoryRef.current.length > 1) {
            tabHistoryRef.current.pop();
            const prev = tabHistoryRef.current[tabHistoryRef.current.length - 1];
            isBackNavigatingRef.current = true;
            setActiveTab(prev);
          } else {
            isBackNavigatingRef.current = true;
            setActiveTab("home");
          }
        }
        return;
      }
      if (selectedPlaylist) {
        setSelectedPlaylist(null);
        return;
      }

      // 6. Navigation tabs history
      if (tabHistoryRef.current.length > 1) {
        tabHistoryRef.current.pop(); // pop current tab
        const prevTab = tabHistoryRef.current[tabHistoryRef.current.length - 1];
        isBackNavigatingRef.current = true;
        setActiveTab(prevTab);
        return;
      } else if (activeTab !== "home") {
        isBackNavigatingRef.current = true;
        setActiveTab("home");
        return;
      }

      // 7. At root (Home): double tap back within 2 seconds to exit or minimize
      const now = Date.now();
      if (now - lastBackPressRef.current < 2000) {
        if (isPlaying || currentTrack) {
          // If music is playing or active, minimize to background like Spotify/Apple Music
          // so background audio playback and notifications continue uninterrupted
          if (Capacitor.isNativePlatform()) {
            MediaNotification.minimizeApp().catch(() => CapApp.exitApp());
          } else {
            CapApp.exitApp();
          }
        } else {
          CapApp.exitApp();
        }
      } else {
        lastBackPressRef.current = now;
        setShowExitToast(true);
        setTimeout(() => setShowExitToast(false), 2000);
      }
    };
  });

  // Register Android hardware back button listener once
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let backSub: any = null;
    CapApp.addListener("backButton", () => {
      backButtonHandlerRef.current?.();
    }).then((sub) => {
      backSub = sub;
    }).catch((err) => {
      console.warn("Failed to register backButton listener:", err);
    });

    return () => {
      try { backSub?.remove?.(); } catch (_) {}
    };
  }, []);
  
  const [theme, setTheme] = useState<string>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("aero-theme") || "dark";
    }
    return "dark";
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "light") {
      root.classList.add("light");
      root.classList.remove("dark");
    } else {
      root.classList.add("dark");
      root.classList.remove("light");
    }
    localStorage.setItem("aero-theme", theme);
  }, [theme]);

  const handleLogout = useCallback(() => {
    // Flush latest account stats before logout if available
    if (currentUser) {
      const key = `aero-listening-stats_${currentUser.username}`;
      const statsJson = localStorage.getItem(key);
      const token = localStorage.getItem("aero-session-token");
      if (statsJson && token) {
        try {
          aeroFetch("/api/auth/sync-listening-stats", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({ listeningStats: JSON.parse(statsJson) })
          }).catch(() => {});
        } catch (e) {}
      }
    }
    setCurrentUser(null);
    setPlaylists([]);
    setLikedTracks([]);
    localStorage.removeItem("aero-session-token");
    localStorage.removeItem("aero-listening-username");
    localStorage.removeItem("aero-listening-avatar");
    localStorage.removeItem("aero-cached-profile");
    setIsOfflineMode(false);
    setExplicitLogout(true);
  }, [currentUser]);

  const handleLoginSuccess = useCallback((user: UserProfile) => {
    setIsOfflineMode(false);
    setExplicitLogout(false);
    setCurrentUser(user);
    localStorage.setItem("aero-listening-username", user.username);
    localStorage.setItem("aero-listening-avatar", user.avatar || "🎵");
    
    // Merge local playlists with server user playlists
    let mergedPlaylists = [...(user.playlists || [])];
    const localPlaylistsRaw = localStorage.getItem("premium-custom-playlists");
    if (localPlaylistsRaw) {
      try {
        const localPlaylists = JSON.parse(localPlaylistsRaw);
        if (Array.isArray(localPlaylists)) {
          localPlaylists.forEach((lp) => {
            if (lp && lp.id && !mergedPlaylists.some((p) => p.id === lp.id)) {
              mergedPlaylists.push(lp);
            }
          });
        }
      } catch (e) {
        console.warn("Failed to merge local playlists:", e);
      }
    }
    setPlaylists(mergedPlaylists);
    localStorage.setItem("premium-custom-playlists", JSON.stringify(mergedPlaylists));

    // Merge local liked tracks with server user liked tracks
    let mergedLiked = [...(user.likedTracks || [])];
    const localLikedRaw = localStorage.getItem("premium-liked-tracks");
    if (localLikedRaw) {
      try {
        const localLiked = JSON.parse(localLikedRaw);
        if (Array.isArray(localLiked)) {
          localLiked.forEach((lt) => {
            if (lt && lt.id && !mergedLiked.some((t) => t.id === lt.id)) {
              mergedLiked.push(lt);
            }
          });
        }
      } catch (e) {
        console.warn("Failed to merge local liked tracks:", e);
      }
    }
    setLikedTracks(mergedLiked);
    localStorage.setItem("premium-liked-tracks", JSON.stringify(mergedLiked));

    // Merge listening stats: server stats + local account stats + legacy stats
    const userStatsKey = `aero-listening-stats_${user.username}`;
    let localUserStats: ListeningStats | null = null;
    try {
      const stored = localStorage.getItem(userStatsKey);
      if (stored) localUserStats = JSON.parse(stored);
    } catch (e) {}

    let legacyStats: ListeningStats | null = null;
    try {
      const legacyRaw = localStorage.getItem("aero-listening-stats");
      if (legacyRaw) {
        legacyStats = JSON.parse(legacyRaw);
        localStorage.removeItem("aero-listening-stats");
      }
    } catch (e) {}

    let mergedStats = mergeListeningStats(user.listeningStats, localUserStats);
    if (legacyStats) {
      mergedStats = mergeListeningStats(mergedStats, legacyStats);
    }
    localStorage.setItem(userStatsKey, JSON.stringify(mergedStats));

    // Cache merged profile
    const mergedProfile = { ...user, playlists: mergedPlaylists, likedTracks: mergedLiked, listeningStats: mergedStats };
    localStorage.setItem("aero-cached-profile", JSON.stringify(mergedProfile));

    // Sync back to server
    const token = localStorage.getItem("aero-session-token");
    if (token) {
      aeroFetch("/api/auth/update-profile", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          playlists: mergedPlaylists,
          likedTracks: mergedLiked,
          listeningStats: mergedStats
        })
      }).catch(err => console.warn("Failed to sync merged library on login success:", err));
    }
  }, []);

  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(() => {
    return typeof window !== "undefined" && !!localStorage.getItem("aero-session-token");
  });
  const [myClientId, setMyClientId] = useState<string | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptsRef = useRef<number>(0);
  const joinParamsRef = useRef<{ roomId: string; username: string; avatar: string } | null>(null);

  const [bulkDownloadProgress, setBulkDownloadProgress] = useState<{ active: boolean; current: number; total: number; playlistName: string } | null>(null);
  const cancelDownloadRef = useRef<boolean>(false);

  // Single track download progress & cancellation state
  const [downloadProgress, setDownloadProgress] = useState<{
    trackId: string;
    title: string;
    artist: string;
    thumbnail?: string;
    percent: number;
    statusText: string;
    isComplete?: boolean;
    isError?: boolean;
  } | null>(null);
  const downloadAbortControllerRef = useRef<AbortController | null>(null);
  const downloadTickerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Draggable download blob state
  const [blobPos, setBlobPos] = useState<{ x: number; y: number } | null>(null);
  const blobDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  // Downloaded Playlists state (separate from downloadedTracks)
  const [downloadedPlaylists, setDownloadedPlaylists] = useState<Playlist[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  // Spotify-style Private Session: starts OFF on every app launch and resets after 6 hours
  const [privateSession, setPrivateSession] = useState<boolean>(false);
  const privateSessionRef = useRef<boolean>(false);
  privateSessionRef.current = privateSession;

  useEffect(() => {
    try { localStorage.removeItem("aero-private-session"); } catch {}
  }, []);

  useEffect(() => {
    if (!privateSession) return;
    const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
    const timer = setTimeout(() => {
      setPrivateSession(false);
    }, SIX_HOURS_MS);
    return () => clearTimeout(timer);
  }, [privateSession]);

  const [activeAnnouncement, setActiveAnnouncement] = useState<SystemAnnouncement | null>(null);
  const [isAnnouncementDismissed, setIsAnnouncementDismissed] = useState<boolean>(false);

  const socketRef = useRef<WebSocket | null>(null);
  const isRemoteUpdateRef = useRef<boolean>(false);
  const progressRef = useRef<number>(0);
  const silentAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeRoomIdRef = useRef<string | null>(null);
  activeRoomIdRef.current = activeRoomId;

  const isHost = !activeRoomId || (roomMembers.length > 0 && roomMembers[0].id === myClientId);

  const isElectron = typeof window !== "undefined" && (
    window.navigator.userAgent.toLowerCase().includes("electron") ||
    !!(window as any).electronAPI
  );
  const isMobileWebView = typeof window !== "undefined" && !isElectron && (
    !!(window as any).Capacitor ||
    window.location.hostname === "aero-music.app" ||
    window.location.protocol === "file:" ||
    /Android|iPhone|iPad|iPod|webOS/i.test(window.navigator.userAgent)
  );

  const handleBroadcastPlayback = useCallback((track: Track | null, playing: boolean, progressSec: number) => {
    if (socketRef.current && socketRef.current.readyState === 1 && activeRoomId) { // WebSocket.OPEN is 1
      socketRef.current.send(JSON.stringify({
        type: "playback_change",
        track,
        isPlaying: playing,
        progressSeconds: progressSec,
        token: localStorage.getItem("aero-session-token") || undefined
      }));
    }
  }, [activeRoomId]);

  // Auto-open Co-Listening Room tab when arriving via a ?room=CODE invite link
  useEffect(() => {
    if (pendingRoomCode && (currentUser || isOfflineMode)) {
      setActiveTab("listening-room");
    }
  }, [pendingRoomCode, currentUser, isOfflineMode]);

  // Auto re-sync with host when returning to a backgrounded browser tab
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && activeRoomIdRef.current && socketRef.current?.readyState === 1) {
        socketRef.current.send(JSON.stringify({
          type: "request_sync",
          token: localStorage.getItem("aero-session-token") || undefined
        }));
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  const handleJoinRoom = (roomId: string, username: string, avatar: string, isReconnect = false) => {
    // Clear any previous error
    setRoomError(null);
    setIsConnecting(true);
    
    // Store join params for potential reconnection
    joinParamsRef.current = { roomId, username, avatar };
    if (!isReconnect) {
      reconnectAttemptsRef.current = 0;
    }
    
    if (socketRef.current) {
      socketRef.current.close();
    }

    const socketUrl = getWebSocketUrl();
    
    // Validate the WebSocket URL before attempting connection
    if (!socketUrl || socketUrl === "ws://" || socketUrl === "wss://") {
      setRoomError("Cannot connect: Backend server URL is not configured. Go to Settings and enter your server address.");
      setIsConnecting(false);
      return;
    }
    
    const ws = new WebSocket(socketUrl);
    socketRef.current = ws;

    // Set a connection timeout
    const connectionTimeout = setTimeout(() => {
      if (ws.readyState === 0) { // WebSocket.CONNECTING
        ws.close();
        setRoomError("Connection timed out. Make sure the server is running and the address is correct.");
        setIsConnecting(false);
      }
    }, 10000);

    ws.onopen = () => {
      clearTimeout(connectionTimeout);
      // Reset reconnect attempts on successful connection
      reconnectAttemptsRef.current = 0;
      setIsConnecting(false);
      setActiveRoomId(roomId);
      ws.send(JSON.stringify({
        type: "join",
        roomId,
        username,
        avatar,
        token: localStorage.getItem("aero-session-token") || undefined
      }));
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        switch (data.type) {
          case "room_state": {
            const { members, chatHistory, currentTrack: rTrack, isPlaying: rPlaying, progressSeconds: rProg, lastUpdated, yourId } = data;
            setRoomMembers(members);
            setRoomMessages(chatHistory || []);
            setMyClientId(yourId);
            
            if (rTrack) {
              const latency = (Date.now() - lastUpdated) / 1000;
              const targetSeek = Math.max(0, rProg + (rPlaying ? latency : 0));
              
              isRemoteUpdateRef.current = true;
              setCurrentTrack(rTrack);
              setIsPlaying(rPlaying);
              setSeekToTime(targetSeek);
              setProgress(targetSeek);
              progressRef.current = targetSeek;
              setTimeout(() => { isRemoteUpdateRef.current = false; }, 0);
              
              setLastRemoteSync({
                track: rTrack,
                isPlaying: rPlaying,
                progressSeconds: rProg,
                timestamp: lastUpdated
              });
            }
            break;
          }
          case "user_joined": {
            setRoomMembers(data.members);
            break;
          }
          case "user_left": {
            setRoomMembers(data.members);
            break;
          }
          case "chat_message": {
            setRoomMessages((prev) => [...prev, data.message]);
            break;
          }
          case "playback_sync": {
            const { track, isPlaying: rPlaying, progressSeconds: rProg, lastUpdated } = data;
            const latency = (Date.now() - lastUpdated) / 1000;
            const targetSeek = Math.max(0, rProg + (rPlaying ? latency : 0));
            
            isRemoteUpdateRef.current = true;
            setCurrentTrack(track);
            setIsPlaying(rPlaying);
            setSeekToTime(targetSeek);
            setProgress(targetSeek);
            progressRef.current = targetSeek;
            setTimeout(() => { isRemoteUpdateRef.current = false; }, 0);
            
            setLastRemoteSync({
              track: track || null,
              isPlaying: rPlaying,
              progressSeconds: rProg,
              timestamp: lastUpdated
            });
            break;
          }
          case "room_error": {
            setRoomError(data.message || "Unable to join room.");
            setActiveRoomId(null);
            setIsConnecting(false);
            break;
          }
          case "system_announcement": {
            setActiveAnnouncement(data.announcement);
            setIsAnnouncementDismissed(false);
            break;
          }
          case "system_announcement_cleared": {
            setActiveAnnouncement(null);
            break;
          }
        }
      } catch (err) {
        console.error("Error decoding WS message:", err);
      }
    };

    ws.onclose = () => {
      clearTimeout(connectionTimeout);
      if (socketRef.current !== ws) return;
      
      // If we were in a room and the connection drops unexpectedly, attempt reconnection
      if (activeRoomIdRef.current && joinParamsRef.current && reconnectAttemptsRef.current < 5) {
        const delay = Math.min(1000 * Math.pow(2, reconnectAttemptsRef.current), 10000);
        reconnectAttemptsRef.current++;
        console.log(`WebSocket disconnected. Reconnecting in ${delay}ms (attempt ${reconnectAttemptsRef.current}/5)...`);
        
        reconnectTimeoutRef.current = setTimeout(() => {
          if (joinParamsRef.current) {
            handleJoinRoom(
              joinParamsRef.current.roomId,
              joinParamsRef.current.username,
              joinParamsRef.current.avatar,
              true
            );
          }
        }, delay);
        return; // Don't reset state yet, we're reconnecting
      }
      
      // Full cleanup if not reconnecting
      setActiveRoomId(null);
      setRoomMembers([]);
      setRoomMessages([]);
      setLastRemoteSync(null);
      setIsConnecting(false);
      setMyClientId(null);
      joinParamsRef.current = null;
    };

    ws.onerror = () => {
      clearTimeout(connectionTimeout);
      if (socketRef.current !== ws) return;
      // In standalone APK builds, provide more helpful guidance
      if (isMobileWebView) {
        setRoomError("Cannot connect to server. Go to Settings and configure your server endpoint.");
      } else {
        setRoomError("Failed to connect to the server. Check that the server is running and the address is correct.");
      }
      setIsConnecting(false);
    };
  };

  const handleLeaveRoom = () => {
    // Cancel any pending reconnection
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }
    reconnectAttemptsRef.current = 0;
    joinParamsRef.current = null;
    
    if (socketRef.current) {
      if (socketRef.current.readyState === 1) {
        try { socketRef.current.send(JSON.stringify({ type: "leave" })); } catch {}
      }
      socketRef.current.close();
      socketRef.current = null;
    }
    setActiveRoomId(null);
    setRoomMembers([]);
    setRoomMessages([]);
    setLastRemoteSync(null);
    setMyClientId(null);
    setRoomError(null);
    isRemoteUpdateRef.current = false;
  };

  const handleRequestSync = () => {
    if (socketRef.current && socketRef.current.readyState === 1) {
      socketRef.current.send(JSON.stringify({ type: "request_sync" }));
    }
  };

  const handleSendMessage = (text: string) => {
    if (socketRef.current && socketRef.current.readyState === 1) { // WebSocket.OPEN is 1
      const avatar = localStorage.getItem("aero-listening-avatar") || "🎵";
      socketRef.current.send(JSON.stringify({
        type: "chat",
        text,
        avatar
      }));
    }
  };

  // Clean up socket on unmount
  useEffect(() => {
    return () => {
      if (socketRef.current) {
        socketRef.current.close();
      }
    };
  }, []);

  // Background listener for real-time system announcements
  useEffect(() => {
    // 1. Initial REST fetch for active announcement
    aeroFetch("/api/announcements/active")
      .then((res) => res.json())
      .then((data) => {
        if (data.success && data.announcement) {
          setActiveAnnouncement(data.announcement);
        }
      })
      .catch((err) => console.warn("Failed to query active announcements:", err));

    // 2. Background WebSocket connection for push broadcasts
    let bgWs: WebSocket | null = null;
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
    let isDisposed = false;

    const connectBgWs = () => {
      if (isDisposed) return;
      const url = getWebSocketUrl();
      if (!url || url === "ws://" || url === "wss://") return;

      try {
        bgWs = new WebSocket(url);

        bgWs.onopen = () => {
          bgWs?.send(JSON.stringify({ type: "client_subscribe" }));
        };

        bgWs.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            if (data.type === "system_announcement") {
              setActiveAnnouncement(data.announcement);
              setIsAnnouncementDismissed(false);
            } else if (data.type === "system_announcement_cleared") {
              setActiveAnnouncement(null);
            }
          } catch (e) {
            console.error("Error decoding background WS notification:", e);
          }
        };

        bgWs.onclose = () => {
          if (!isDisposed) {
            reconnectTimeout = setTimeout(connectBgWs, 5000);
          }
        };

        bgWs.onerror = () => {
          try { bgWs?.close(); } catch (e) {}
        };
      } catch (err) {
        if (!isDisposed) {
          reconnectTimeout = setTimeout(connectBgWs, 6000);
        }
      }
    };

    connectBgWs();

    return () => {
      isDisposed = true;
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      if (bgWs) {
        try { bgWs.close(); } catch (e) {}
      }
    };
  }, []);

  // User Library states (liked tracks stored in localStorage)
  const [likedTracks, setLikedTracks] = useState<Track[]>([]);
  const [downloadedTracks, setDownloadedTracks] = useState<Track[]>([]);

  // Load liked songs and downloaded songs on mount
  useEffect(() => {
    initOfflineStorage();

    try {
      const stored = localStorage.getItem("premium-liked-tracks");
      if (stored) {
        setLikedTracks(JSON.parse(stored));
      }
    } catch (e) {
      console.warn("Could not load liked songs from local storage:", e);
    }

    try {
      const storedDl = localStorage.getItem("premium-downloaded-tracks");
      if (storedDl) {
        setDownloadedTracks(JSON.parse(storedDl));
      }
    } catch (e) {
      console.warn("Could not load downloaded songs from local storage:", e);
    }

    try {
      const storedPl = localStorage.getItem("premium-custom-playlists");
      if (storedPl) {
        const parsed = JSON.parse(storedPl);
        if (Array.isArray(parsed)) {
          const filtered = parsed.filter((p: any) => p.id !== "pl-default-rock" && p.id !== "pl-default-lofi");
          setPlaylists(filtered);
          if (filtered.length !== parsed.length) {
            localStorage.setItem("premium-custom-playlists", JSON.stringify(filtered));
          }
        } else {
          setPlaylists([]);
        }
      }
    } catch (e) {
      console.warn("Could not load custom playlists from local storage:", e);
    }

    // Load downloaded playlists from localStorage
    try {
      const storedDlPl = localStorage.getItem("premium-downloaded-playlists");
      if (storedDlPl) {
        setDownloadedPlaylists(JSON.parse(storedDlPl));
      }
    } catch (e) {
      console.warn("Could not load downloaded playlists from local storage:", e);
    }

    // Apply previously saved Developer Tools state on startup
    const isElectron = typeof window !== "undefined" && !!(window as any).electronAPI;
    if (isElectron) {
      const show = localStorage.getItem("aero-show-devtools") === "true";
      (window as any).electronAPI.toggleDevTools(show);
    }
  }, []);

  // Sync liked tracks to local storage
  const handleToggleLike = (track: Track) => {
    let updated;
    const exists = likedTracks.some((t) => t.id === track.id);
    if (exists) {
      updated = likedTracks.filter((t) => t.id !== track.id);
    } else {
      updated = [...likedTracks, track];
    }
    setLikedTracks(updated);
    try {
      localStorage.setItem("premium-liked-tracks", JSON.stringify(updated));
    } catch (e) {
      console.warn("Could not save liked songs to local storage:", e);
    }

    // Sync liked songs to server
    const token = localStorage.getItem("aero-session-token");
    if (token && currentUser) {
      aeroFetch("/api/auth/update-profile", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          likedTracks: updated,
          mergeLikedTracks: true,
          ...(exists ? { removedLikedTrackId: track.id } : {}),
        })
      }).catch(err => console.warn("Failed to sync liked songs to server:", err));
    }

    // If currently playing Liked Songs playlist, update current context
    if (selectedPlaylist && selectedPlaylist.id === "liked-songs") {
      setTracksContext(updated);
    }
  };

  const handleCancelDownload = useCallback(() => {
    if (downloadAbortControllerRef.current) {
      downloadAbortControllerRef.current.abort();
      downloadAbortControllerRef.current = null;
    }
    if (downloadTickerRef.current) {
      clearInterval(downloadTickerRef.current);
      downloadTickerRef.current = null;
    }
    setDownloadProgress(null);
  }, []);

  // Handle song downloads with live progress indication and client-side offline listing
  const handleDownloadTrack = async (track: Track) => {
    // 1. Check if already downloading
    if (downloadProgress && !downloadProgress.isComplete && !downloadProgress.isError) {
      if (downloadProgress.trackId === track.id) {
        return; // Already downloading this track
      }
      appToast(`"${downloadProgress.title}" is currently downloading (${downloadProgress.percent}%). Please wait for it to complete.`, "info");
      return;
    }

    // 2. Check if already in offline library
    if (downloadedTracks.some((t) => t.id === track.id)) {
      appToast(`"${track.title}" is already stored in your offline downloads.`, "info");
      return;
    }

    const abortController = new AbortController();
    downloadAbortControllerRef.current = abortController;

    // Initialize progress at 5%
    setDownloadProgress({
      trackId: track.id,
      title: track.title,
      artist: track.artist,
      thumbnail: track.thumbnail,
      percent: 5,
      statusText: "Preparing download...",
    });

    try {
      // 3. Resolve audio stream ID if needed (including Spotify, dynamic, and pending imports)
      let resolvedId = track.id;
      setDownloadProgress(prev => prev ? { ...prev, percent: 15, statusText: "Resolving stream..." } : null);

      if (isUnresolvedTrackId(track.id)) {
        try {
          const videoId = await resolveTrackVideoId(track);
          if (videoId && !isUnresolvedTrackId(videoId)) {
            resolvedId = videoId;
          } else {
            throw new Error("Could not resolve stream ID");
          }
        } catch (err: any) {
          if (abortController.signal.aborted) return;
          console.error("Error resolving track for download:", err);
          throw err;
        }
      }

      if (abortController.signal.aborted) return;

      // 4. On Android, resolve direct audio stream on-device via InnerTubeResolver first
      // (zero Render dependency, zero datacenter IP blocks), falling back to /api/download only if needed.
      let data: any = { success: false };
      let directDownloadUrl: string | null = null;
      let directDownloadUserAgent: string | undefined = undefined;

      if (Capacitor.isNativePlatform()) {
        setDownloadProgress(prev => prev ? { ...prev, percent: 25, statusText: "Resolving direct audio stream..." } : null);
        try {
          const nativeRes = await MediaNotification.resolveAudioStream({ videoId: resolvedId });
          if (nativeRes?.success && nativeRes?.url) {
            directDownloadUrl = String(nativeRes.url);
            directDownloadUserAgent = nativeRes.userAgent || undefined;
          }
        } catch (err) {
          console.warn("[Download] Native InnerTube resolve failed, falling back to server:", err);
        }
        if (abortController.signal.aborted) return;
      }

      if (!directDownloadUrl) {
        setDownloadProgress(prev => prev ? { ...prev, percent: 25, statusText: "Extracting high-quality audio..." } : null);

        // Smooth simulated ticker advancing 25% -> 48% while server processes
        let curSim = 25;
        const ticker = setInterval(() => {
          if (curSim < 48) {
            curSim += curSim < 38 ? 3 : 1;
            setDownloadProgress(prev => prev && !prev.isComplete && !prev.isError ? {
              ...prev,
              percent: curSim,
              statusText: curSim < 38 ? "Extracting audio stream..." : "Converting to MP3..."
            } : null);
          }
        }, 350);
        downloadTickerRef.current = ticker;

        const response = await aeroFetch("/api/download", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ track: { ...track, id: resolvedId } }),
          signal: abortController.signal
        });

        clearInterval(ticker);
        downloadTickerRef.current = null;

        if (abortController.signal.aborted) return;

        data = await response.json().catch(() => ({ success: false }));
        if (!data.success) {
          if (Capacitor.isNativePlatform()) {
            try {
              const sRes = await aeroFetch(`/api/stream-url?id=${encodeURIComponent(resolvedId)}`, { signal: abortController.signal });
              const sData = await sRes.json().catch(() => null);
              if (sData?.success && (sData.directUrl || sData.url)) {
                directDownloadUrl = sData.directUrl || `${getApiBaseUrl() || ""}${sData.url}`;
              }
            } catch {}
          }
          if (!directDownloadUrl) {
            throw new Error(data.error || "The offline cache could not be created for this track.");
          }
        }
      }

      // ─── Android/Native Local Storage Sync ───
      // Stream bytes from direct InnerTube (chunked 512KB) or server into device filesystem with byte-level progress
      if (Capacitor.isNativePlatform() && (data.offlineFile || directDownloadUrl)) {
        const serverUrl = directDownloadUrl || (
          data.offlineFile.startsWith("http")
            ? data.offlineFile
            : `${getApiBaseUrl() || ""}${data.offlineFile}`
        );

        setDownloadProgress(prev => prev ? { ...prev, percent: 50, statusText: "Syncing to device storage..." } : null);

        await saveTrackOffline(
          resolvedId,
          serverUrl,
          (fraction, received, total) => {
            const syncPercent = Math.min(95, Math.round(50 + fraction * 45));
            const mbReceived = (received / (1024 * 1024)).toFixed(1);
            const mbTotal = total > 0 ? (total / (1024 * 1024)).toFixed(1) : "";
            const sizeStr = mbTotal ? `${mbReceived} / ${mbTotal} MB` : `${mbReceived} MB`;

            setDownloadProgress(prev => prev && !prev.isComplete && !prev.isError ? {
              ...prev,
              percent: syncPercent,
              statusText: `Saving to device: ${sizeStr} (${syncPercent}%)`
            } : null);
          },
          abortController.signal,
          directDownloadUserAgent
        );
      }

      if (abortController.signal.aborted) return;

      // 5. Finalize Success (100%)
      setDownloadProgress(prev => prev ? {
        ...prev,
        percent: 100,
        statusText: "Saved to offline library!",
        isComplete: true,
      } : null);

      const trackToDownload = {
        ...track,
        id: resolvedId,
        offlineReady: true,
        offlineFile: data.offlineFile || undefined,
      };
      const updated = [...downloadedTracks.filter(t => t.id !== resolvedId), trackToDownload];
      setDownloadedTracks(updated);
      try {
        localStorage.setItem("premium-downloaded-tracks", JSON.stringify(updated));
      } catch (e) {
        console.warn("Could not save downloaded songs to local storage:", e);
      }

      if (selectedPlaylist && selectedPlaylist.id === "downloaded-songs") {
        setTracksContext(updated);
      }

      // Auto-dismiss completed card after 2 seconds
      setTimeout(() => {
        setDownloadProgress(prev => (prev?.isComplete ? null : prev));
      }, 2000);
    } catch (err: any) {
      if (downloadTickerRef.current) {
        clearInterval(downloadTickerRef.current);
        downloadTickerRef.current = null;
      }
      if (abortController.signal.aborted || err?.message === "ABORTED" || err?.name === "AbortError") {
        setDownloadProgress(null);
        return;
      }
      console.error("Error downloading track for offline playback:", err);
      setDownloadProgress(prev => prev ? {
        ...prev,
        isError: true,
        percent: 0,
        statusText: err?.message === "STORAGE_FULL"
          ? "Storage full! Delete some songs first."
          : (err?.message || "Download failed")
      } : null);

      // Auto-dismiss error card after 3.5 seconds
      setTimeout(() => {
        setDownloadProgress(null);
      }, 3500);
    }
  };

  const handleDeleteDownloadedTrack = async (track: Track) => {
    const choice = await appConfirm({
      title: "Delete Downloaded Track",
      message: `Remove "${track.title}" from your local Downloads folder as well?\n\nChoose "Delete File" to delete from BOTH disk & list, or "List Only" to keep the file.`,
      confirmLabel: "Delete File",
      cancelLabel: "List Only",
      destructive: true,
    });
    
    // We will delete from list in both cases.
    // If choice is true, we send deleteFile=true to the server.
    const deleteFile = choice ? "true" : "false";

    try {
      const response = await aeroFetch(`/api/downloaded/${track.id}?deleteFile=${deleteFile}`, {
        method: "DELETE",
      });
      const data = await response.json();
      if (data.success) {
        // Success, now update client state
        const updated = downloadedTracks.filter((t) => t.id !== track.id);
        setDownloadedTracks(updated);
        localStorage.setItem("premium-downloaded-tracks", JSON.stringify(updated));
        
        // If currently viewing downloaded playlist, sync context
        if (selectedPlaylist && selectedPlaylist.id === "downloaded-songs") {
          setTracksContext(updated);
        }
        appToast(`Removed "${track.title}" from offline downloads.`, "info");
      } else {
        appToast("Failed to delete track from server database.", "error");
      }
    } catch (err) {
      console.error("Error deleting downloaded track:", err);
      // Fallback: delete client-side anyway
      const updated = downloadedTracks.filter((t) => t.id !== track.id);
      setDownloadedTracks(updated);
      localStorage.setItem("premium-downloaded-tracks", JSON.stringify(updated));
      if (selectedPlaylist && selectedPlaylist.id === "downloaded-songs") {
        setTracksContext(updated);
      }
    }
  };

  // Download tracks as a playlist (separate from individual downloaded tracks)
  const handleDownloadTracksBulk = async (tracksToDl: Track[], sourceName: string) => {
    if (tracksToDl.length === 0) {
      appToast("No tracks to download.", "warning");
      return;
    }

    cancelDownloadRef.current = false;
    setBulkDownloadProgress({ active: true, current: 0, total: tracksToDl.length, playlistName: sourceName });

    const downloadedTracksList: Track[] = [];
    let savedCount = 0;

    for (let i = 0; i < tracksToDl.length; i++) {
      // Check if user cancelled
      if (cancelDownloadRef.current) break;

      const track = tracksToDl[i];
      setBulkDownloadProgress(prev => prev ? { ...prev, current: i + 1 } : null);

      let resolvedId = track.id;
      if (isUnresolvedTrackId(track.id)) {
        try {
          const videoId = await resolveTrackVideoId(track);
          if (videoId && !isUnresolvedTrackId(videoId)) resolvedId = videoId;
        } catch (err) {
          console.error(`Bulk download resolve error for "${track.title}":`, err);
        }
      }

      try {
        let data: any = { success: false };
        let nativeSaved = false;

        if (Capacitor.isNativePlatform()) {
          // Resolve direct audio URL on-device via InnerTubeResolver first (zero Render dependency)
          let downloadTarget: string | null = null;
          let downloadUa: string | undefined = undefined;
          try {
            const nativeRes = await MediaNotification.resolveAudioStream({ videoId: resolvedId });
            if (nativeRes?.success && nativeRes?.url) {
              downloadTarget = String(nativeRes.url);
              downloadUa = nativeRes.userAgent || undefined;
            }
          } catch {}

          if (!downloadTarget) {
            try {
              const response = await aeroFetch("/api/download", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ track: { ...track, id: resolvedId } })
              });
              data = await response.json().catch(() => ({ success: false }));
              if (data?.offlineFile) {
                downloadTarget = data.offlineFile.startsWith("http")
                  ? data.offlineFile
                  : `${getApiBaseUrl() || ""}${data.offlineFile}`;
              }
            } catch {}
          }

          if (!downloadTarget) {
            try {
              const sRes = await aeroFetch(`/api/stream-url?id=${encodeURIComponent(resolvedId)}`);
              const sData = await sRes.json().catch(() => null);
              if (sData?.success && (sData.directUrl || sData.url)) {
                downloadTarget = sData.directUrl || `${getApiBaseUrl() || ""}${sData.url}`;
              }
            } catch {}
          }

          if (downloadTarget) {
            try {
              await saveTrackOffline(resolvedId, downloadTarget, undefined, undefined, downloadUa);
              nativeSaved = true;
            } catch (syncErr) {
              console.warn(`[BulkDownload] Failed to sync ${resolvedId} to phone storage:`, syncErr);
            }
          }
        } else {
          const response = await aeroFetch("/api/download", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ track: { ...track, id: resolvedId } })
          });
          data = await response.json().catch(() => ({ success: false }));
        }

        const trackToDownload = {
          ...track,
          id: resolvedId,
          offlineReady: Boolean(data.success || nativeSaved),
          offlineFile: data.offlineFile || undefined,
        };
        downloadedTracksList.push(trackToDownload);
        if (data.success || nativeSaved) savedCount++;
      } catch (err) {
        console.error(`Bulk download failed for "${track.title}":`, err);
      }
    }

    // Create a new downloaded playlist with the tracks
    if (savedCount > 0 && !cancelDownloadRef.current) {
      const newPlaylist: Playlist = {
        id: "dl-pl-" + Date.now(),
        name: sourceName,
        description: "Downloaded playlist for offline listening",
        tracks: downloadedTracksList,
        coverUrl: downloadedTracksList[0]?.thumbnail || ""
      };

      setDownloadedPlaylists(prev => {
        const next = [newPlaylist, ...prev];
        try {
          localStorage.setItem("premium-downloaded-playlists", JSON.stringify(next));
        } catch (e) {
          console.warn("Could not save downloaded playlists to local storage:", e);
        }
        return next;
      });
    }

    setBulkDownloadProgress(null);
    setBlobPos(null);
    if (!cancelDownloadRef.current) {
      triggerHaptic([20, 40, 20]);
      appToast(`Saved ${savedCount} tracks from "${sourceName}" to your offline library!`, "success", 4500);
    }
  };

  const handleDeleteDownloadedTracksBulk = async (tracksToDelete: Track[]) => {
    if (tracksToDelete.length === 0) return;
    
    const deleteFile = await appConfirm({
      title: `Delete ${tracksToDelete.length} Offline Tracks`,
      message: `Also delete the local files from your Downloads folder?\n\nChoose "Delete Files" to remove from BOTH disk & list, or "List Only" to keep the files.`,
      confirmLabel: "Delete Files",
      cancelLabel: "List Only",
      destructive: true,
    });
    const ids = tracksToDelete.map(t => t.id);
    
    try {
      const response = await aeroFetch(`/api/downloaded/bulk-delete?deleteFile=${deleteFile}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids })
      });
      
      const data = await response.json();
      if (data.success) {
        const updated = downloadedTracks.filter((t) => !ids.includes(t.id));
        setDownloadedTracks(updated);
        localStorage.setItem("premium-downloaded-tracks", JSON.stringify(updated));
        
        if (selectedPlaylist && selectedPlaylist.id === "downloaded-songs") {
          setTracksContext(updated);
        }
        appToast(`Successfully deleted ${tracksToDelete.length} offline tracks.`, "success");
      } else {
        console.error("Bulk delete failed on server:", data.error);
        const updated = downloadedTracks.filter((t) => !ids.includes(t.id));
        setDownloadedTracks(updated);
        localStorage.setItem("premium-downloaded-tracks", JSON.stringify(updated));
      }
    } catch (err) {
      console.error("Error bulk deleting downloaded tracks:", err);
      const updated = downloadedTracks.filter((t) => !ids.includes(t.id));
      setDownloadedTracks(updated);
      localStorage.setItem("premium-downloaded-tracks", JSON.stringify(updated));
    }
  };

  // Load standard songs & live releases on mount, with auto-retry for Render spin-up tolerance
  useEffect(() => {
    let active = true;

    const fetchCatalog = async () => {
      try {
        const response = await aeroFetch("/api/catalog");
        const data = await response.json();
        if (data.success && data.tracks && data.tracks.length > 0 && active) {
          setCatalog(data.tracks);
          setTracksContext(data.tracks);
          return;
        }
      } catch (e) {
        console.warn("Failed to load catalog from server, falling back to YouTube Music charts:", e);
      }

      // Direct client-side YouTube Music charts fallback
      try {
        const ytTracks = await ytMusicGetCharts("IN", 50);
        if (ytTracks && ytTracks.length > 0 && active) {
          setCatalog(ytTracks);
          setTracksContext(ytTracks);
        }
      } catch (err) {
        console.error("Failed to load fallback catalog from YouTube Music:", err);
      }
    };

    const fetchNewReleases = async () => {
      try {
        const response = await aeroFetch("/api/new-releases");
        const data = await response.json();
        if (data.success && data.tracks && data.tracks.length > 0 && active) {
          setNewReleases(data.tracks);
          return;
        }
      } catch (e) {
        console.warn("Failed to load new releases from server, falling back to YouTube Music:", e);
      }

      // Direct client-side YouTube Music new releases fallback
      try {
        const ytTracks = await ytMusicGetNewReleases(30);
        if (ytTracks && ytTracks.length > 0 && active) {
          setNewReleases(ytTracks);
        }
      } catch (err) {
        console.error("Failed to load fallback new releases from YouTube Music:", err);
      }
    };

    const fetchDownloaded = async () => {
      try {
        const response = await aeroFetch("/api/downloaded");
        const data = await response.json();
        if (data.success && data.tracks && active) {
          setDownloadedTracks((prev) => {
            const merged = [...prev];
            data.tracks.forEach((srvTrack: any) => {
              if (!merged.some((t) => t.id === srvTrack.id)) {
                merged.push(srvTrack);
              }
            });
            localStorage.setItem("premium-downloaded-tracks", JSON.stringify(merged));
            return merged;
          });
        }
      } catch (e) {
        console.error("Failed to load downloaded tracks from server:", e);
      }
    };

    fetchCatalog();
    fetchNewReleases();
    fetchDownloaded();

    const interval = setInterval(() => {
      if (catalog.length === 0) {
        fetchCatalog();
      }
      if (newReleases.length === 0) {
        fetchNewReleases();
      }
    }, 10000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [catalog.length, newReleases.length]);

  // Restore authenticated session on mount
  useEffect(() => {
    const restoreSession = async () => {
      const isMobileNative = typeof window !== "undefined" && (
        !!(window as any).Capacitor ||
        window.location.protocol === "file:" ||
        /Android/i.test(navigator.userAgent)
      );
      if (isMobileNative) {
        // If a stale private LAN endpoint was previously saved, verify it quickly and fall back to cloud if unreachable
        const savedEndpoint = localStorage.getItem("aero-api-endpoint");
        if (savedEndpoint && /^https?:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(savedEndpoint)) {
          probeEndpoint(savedEndpoint, 1000).then((ok) => {
            if (!ok) {
              saveApiBaseUrl(CLOUD_API_ENDPOINT);
            }
          }).catch(() => {});
        }
      }

      const token = localStorage.getItem("aero-session-token");
      if (!token) {
        setIsRestoringSession(false);
        return;
      }

      // Optimistically load cached session to avoid blocking startup (Render spin-up delays)
      let hasCachedSession = false;
      const cached = localStorage.getItem("aero-cached-profile");
      if (cached) {
        try {
          const parsed = JSON.parse(cached);
          setCurrentUser(parsed);
          if (parsed.playlists) setPlaylists(parsed.playlists);
          if (parsed.likedTracks) setLikedTracks(parsed.likedTracks);
          if (parsed.listeningStats && parsed.username) {
            const key = `aero-listening-stats_${parsed.username}`;
            if (!localStorage.getItem(key)) {
              localStorage.setItem(key, JSON.stringify(parsed.listeningStats));
            }
          }
          hasCachedSession = true;
        } catch (e) {
          console.warn("Corrupted cached profile on startup:", e);
        }
      }

      // If we have a cached profile, we can unblock the loader instantly!
      if (hasCachedSession) {
        setIsRestoringSession(false);
      }

      try {
        const res = await aeroFetch("/api/auth/me", {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        if (data.success && data.user) {
          setCurrentUser(data.user);
          localStorage.setItem("aero-listening-username", data.user.username);
          localStorage.setItem("aero-listening-avatar", data.user.avatar);
          if (data.user.playlists) {
            setPlaylists(data.user.playlists);
            localStorage.setItem("premium-custom-playlists", JSON.stringify(data.user.playlists));
          }
          if (data.user.likedTracks) {
            setLikedTracks(data.user.likedTracks);
            localStorage.setItem("premium-liked-tracks", JSON.stringify(data.user.likedTracks));
          }

          // Sync & merge listening stats on session restoration
          const userStatsKey = `aero-listening-stats_${data.user.username}`;
          let localUserStats: ListeningStats | null = null;
          try {
            const stored = localStorage.getItem(userStatsKey);
            if (stored) localUserStats = JSON.parse(stored);
          } catch (e) {}

          let legacyStats: ListeningStats | null = null;
          try {
            const legacyRaw = localStorage.getItem("aero-listening-stats");
            if (legacyRaw) {
              legacyStats = JSON.parse(legacyRaw);
              localStorage.removeItem("aero-listening-stats");
            }
          } catch (e) {}

          let mergedStats = mergeListeningStats(data.user.listeningStats, localUserStats);
          if (legacyStats) {
            mergedStats = mergeListeningStats(mergedStats, legacyStats);
          }
          localStorage.setItem(userStatsKey, JSON.stringify(mergedStats));

          const mergedProfile = { ...data.user, listeningStats: mergedStats };
          localStorage.setItem("aero-cached-profile", JSON.stringify(mergedProfile));

          // Only push local stats if the cloud was NOT reset more recently than local cache
          const cloudResetAt = Number(data.user.listeningStats?.statsResetAt) || 0;
          const localResetAt = Math.max(Number(localUserStats?.statsResetAt) || 0, Number(legacyStats?.statsResetAt) || 0);
          if ((localUserStats || legacyStats) && localResetAt >= cloudResetAt) {
            aeroFetch("/api/auth/sync-listening-stats", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`
              },
              body: JSON.stringify({ listeningStats: mergedStats })
            }).catch(err => console.warn("Failed to sync listening stats on session restore:", err));
          }
        } else {
          // Only remove session token if explicitly unauthorized or forbidden by server
          if (res.status === 401 || res.status === 403) {
            localStorage.removeItem("aero-session-token");
            localStorage.removeItem("aero-cached-profile");
            setCurrentUser(null);
            setPlaylists([]);
            setLikedTracks([]);
          } else {
            // Otherwise, treat as a temporary server issue and fallback to cached session
            throw new Error(`Temporary server error (${res.status})`);
          }
        }
      } catch (err) {
        console.error("Session verification failed, continuing with cached session:", err);
        // Fallback: if we didn't have cached session during startup (e.g. first time but token exists), load cache now
        if (!hasCachedSession) {
          const cachedFallback = localStorage.getItem("aero-cached-profile");
          if (cachedFallback) {
            try {
              const parsed = JSON.parse(cachedFallback);
              setCurrentUser(parsed);
              if (parsed.playlists) setPlaylists(parsed.playlists);
              if (parsed.likedTracks) setLikedTracks(parsed.likedTracks);
              setIsOfflineMode(true);
            } catch {
              // Ignore
            }
          } else {
            const isMobileNative = typeof window !== "undefined" && (
              !!(window as any).Capacitor ||
              window.location.protocol === "file:" ||
              /Android/i.test(navigator.userAgent)
            );
            if (isMobileNative) {
              setCurrentUser(offlineGuestUser);
              setIsOfflineMode(true);
            }
          }
        }
      } finally {
        setIsRestoringSession(false);
      }
    };
    restoreSession();
  }, []);

  // Initialize Android background audio playback service (if running in Capacitor Cordova mode)
  useEffect(() => {
    // Background mode is now handled entirely by the native MediaNotificationService.
    // No Cordova plugin init needed here.
  }, []);



  const statsSyncCounterRef = useRef<number>(0);

  // Persistent Live FM Radio state (stays alive when switching tabs)
  const [activeFm, setActiveFm] = useState<FmStation | null>(null);
  const [isFmPlaying, setIsFmPlaying] = useState(false);
  const [isFmBuffering, setIsFmBuffering] = useState(false);
  const [isFmExtendedOpen, setIsFmExtendedOpen] = useState(false);
  const [isFmIdentifyOpen, setIsFmIdentifyOpen] = useState(false);

  // ── AeroConnect (Spotify Connect-style multi-device state) ──
  const [isConnectModalOpen, setIsConnectModalOpen] = useState(false);
  const [connectDevices, setConnectDevices] = useState<ConnectedDeviceInfo[]>([]);
  const connectWsRef = useRef<WebSocket | null>(null);
  const connectDeviceIdRef = useRef<string>("");
  if (!connectDeviceIdRef.current && typeof window !== "undefined") {
    try {
      let id = localStorage.getItem("aero-device-id");
      if (!id) {
        id = `dev-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
        localStorage.setItem("aero-device-id", id);
      }
      connectDeviceIdRef.current = id;
    } catch {
      connectDeviceIdRef.current = `dev-${Math.random().toString(36).slice(2, 10)}`;
    }
  }
  const [fmStationsList, setFmStationsList] = useState<FmStation[]>([]);
  const [fmError, setFmError] = useState<string | null>(null);
  const [fmCorsBlockedIds, setFmCorsBlockedIds] = useState<string[]>([]);
  const [fmVolume, setFmVolume] = useState(0.85);
  const [fmMuted, setFmMuted] = useState(false);
  const fmAudioRef = useRef<HTMLAudioElement | null>(null);
  const fmHlsRef = useRef<Hls | null>(null);

  const stopFmPlayback = useCallback((keepNativeAlive = false) => {
    if (fmHlsRef.current) {
      fmHlsRef.current.destroy();
      fmHlsRef.current = null;
    }
    if (fmAudioRef.current) {
      fmAudioRef.current.pause();
      fmAudioRef.current.removeAttribute("src");
      fmAudioRef.current.load();
    }
    if (keepNativeAlive !== true && Capacitor.isNativePlatform() && (isFmPlaying || isFmBuffering) && activeFm) {
      MediaNotification.update({
        title: activeFm.name || "Live FM Radio",
        artist: `${activeFm.country || "Global"} • ${activeFm.genre || "Live FM"}`,
        album: "AeroMusic Live FM",
        artwork: activeFm.logo || "",
        isPlaying: false,
        url: activeFm.streamUrl,
        duration: 0,
        position: 0,
      }).catch(() => {});
    }
    setIsFmPlaying(false);
    setIsFmBuffering(false);
  }, [activeFm, isFmPlaying, isFmBuffering]);

  const playFmStation = useCallback(async (station: FmStation) => {
    if (activeFm?.id === station.id && (isFmPlaying || isFmBuffering)) {
      stopFmPlayback();
      return;
    }
    setIsPlaying(false);
    stopFmPlayback(Capacitor.isNativePlatform());
    setActiveFm(station);
    setFmError(null);
    setIsFmBuffering(true);

    // On Android, route ALL Live FM streams (MP3/AAC + HLS .m3u8) directly through
    // MediaNotificationService's Media3 ExoPlayer for rock-solid background playback.
    if (Capacitor.isNativePlatform()) {
      try {
        await MediaNotification.update({
          title: station.name || "Live FM Radio",
          artist: `${station.country || "Global"} • ${station.genre || "Live FM"}`,
          album: "AeroMusic Live FM",
          artwork: station.logo || "",
          isPlaying: true,
          url: station.streamUrl,
          volume: fmMuted ? 0 : fmVolume,
          duration: 0,
          position: 0,
        });
        setIsFmPlaying(true);
      } catch (e: any) {
        setFmError(`"${station.name}" stream could not start on Android.`);
        setIsFmPlaying(false);
        setIsFmBuffering(false);
      }
      return;
    }

    const audio = fmAudioRef.current;
    if (!audio) {
      setIsFmBuffering(false);
      return;
    }
    audio.volume = fmMuted ? 0 : fmVolume;

    const isHttpsPage = typeof window !== "undefined" && window.location.protocol === "https:";
    const isWebBrowser = !isElectron && !Capacitor.isNativePlatform();
    const supportsNativeHls =
      audio.canPlayType("application/vnd.apple.mpegurl") !== "" ||
      audio.canPlayType("application/x-mpegURL") !== "";

    if (isHttpsPage && !station.isHttps) {
      setFmError(`"${station.name}" uses an unencrypted HTTP stream which browsers block on HTTPS. Use the Desktop/Android app or choose an HTTPS station.`);
      setIsFmBuffering(false);
      return;
    }

    const markCorsBlocked = (stationId: string) => {
      setFmCorsBlockedIds((prev) => (prev.includes(stationId) ? prev : [...prev, stationId]));
    };

    // Known non-CORS HLS stream on Web: avoid hls.js XHR failure.
    // Fall back to plain <audio> on browsers with native HLS (e.g. Safari),
    // otherwise show a friendly message so the user can pick another station.
    if (isWebBrowser && station.isHls && (station.corsBlocked || fmCorsBlockedIds.includes(station.id))) {
      if (supportsNativeHls) {
        try {
          audio.src = station.streamUrl;
          await audio.play();
          setIsFmPlaying(true);
          setIsFmBuffering(false);
          return;
        } catch {
          setFmError(`"${station.name}" stream could not be played in this browser.`);
          setIsFmPlaying(false);
          setIsFmBuffering(false);
          return;
        }
      }
      setFmError(`"${station.name}" is blocked by browser CORS restrictions on Web. Please try another station or use the Desktop/Android app.`);
      setIsFmPlaying(false);
      setIsFmBuffering(false);
      return;
    }

    try {
      if (station.isHls && Hls.isSupported()) {
        const hls = new Hls({ enableWorker: true, lowLatencyMode: true });
        fmHlsRef.current = hls;
        hls.loadSource(station.streamUrl);
        hls.attachMedia(audio);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          audio.play().then(() => {
            setIsFmPlaying(true);
            setIsFmBuffering(false);
          }).catch(() => {
            setFmError(`Stream "${station.name}" could not auto-play or is offline.`);
            setIsFmBuffering(false);
          });
        });
        hls.on(Hls.Events.ERROR, (_e, data) => {
          if (data.fatal) {
            if (fmHlsRef.current === hls) {
              hls.destroy();
              fmHlsRef.current = null;
            }
            const isNetworkCorsError =
              data.type === Hls.ErrorTypes.NETWORK_ERROR &&
              (data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR ||
                data.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT ||
                data.details === Hls.ErrorDetails.LEVEL_LOAD_ERROR ||
                data.response?.code === 0);

            if (isWebBrowser && isNetworkCorsError) {
              markCorsBlocked(station.id);
              if (supportsNativeHls) {
                audio.src = station.streamUrl;
                audio.play().then(() => {
                  setIsFmPlaying(true);
                  setIsFmBuffering(false);
                }).catch(() => {
                  setFmError(`"${station.name}" is blocked by browser CORS restrictions on Web. Please try another station or use the Desktop/Android app.`);
                  setIsFmPlaying(false);
                  setIsFmBuffering(false);
                });
                return;
              }
              setFmError(`"${station.name}" is blocked by browser CORS restrictions on Web. Please try another station or use the Desktop/Android app.`);
            } else {
              setFmError(`"${station.name}" stream is currently unavailable.`);
            }
            setIsFmPlaying(false);
            setIsFmBuffering(false);
          }
        });
      } else {
        audio.src = station.streamUrl;
        await audio.play();
        setIsFmPlaying(true);
        setIsFmBuffering(false);
      }
    } catch {
      setFmError(`Unable to connect to "${station.name}". It may be offline right now.`);
      setIsFmPlaying(false);
      setIsFmBuffering(false);
    }
  }, [activeFm, isFmPlaying, isFmBuffering, fmMuted, fmVolume, fmCorsBlockedIds, isElectron, stopFmPlayback]);

  const handleFmNext = useCallback(() => {
    if (fmStationsList.length === 0) return;
    const currentIdx = activeFm ? fmStationsList.findIndex((s) => s.id === activeFm.id) : -1;
    for (let offset = 1; offset <= fmStationsList.length; offset++) {
      const candidate = fmStationsList[(currentIdx + offset) % fmStationsList.length];
      if (candidate && candidate.id !== activeFm?.id) {
        playFmStation(candidate);
        return;
      }
    }
  }, [fmStationsList, activeFm, playFmStation]);

  const handleFmPrevious = useCallback(() => {
    if (fmStationsList.length === 0) return;
    const currentIdx = activeFm ? fmStationsList.findIndex((s) => s.id === activeFm.id) : 0;
    for (let offset = 1; offset <= fmStationsList.length; offset++) {
      const idx = (currentIdx - offset + fmStationsList.length) % fmStationsList.length;
      const candidate = fmStationsList[idx];
      if (candidate && candidate.id !== activeFm?.id) {
        playFmStation(candidate);
        return;
      }
    }
  }, [fmStationsList, activeFm, playFmStation]);

  useEffect(() => {
    const vol = fmMuted ? 0 : fmVolume;
    if (fmAudioRef.current) {
      fmAudioRef.current.volume = vol;
    }
    if (Capacitor.isNativePlatform() && activeFm && (isFmPlaying || isFmBuffering)) {
      MediaNotification.update({
        title: activeFm.name || "Live FM Radio",
        artist: `${activeFm.country || "Global"} • ${activeFm.genre || "Live FM"}`,
        album: "AeroMusic Live FM",
        artwork: activeFm.logo || "",
        isPlaying: isFmPlaying,
        url: activeFm.streamUrl,
        volume: vol,
        duration: 0,
        position: 0,
      }).catch(() => {});
    }
  }, [fmVolume, fmMuted, activeFm, isFmPlaying, isFmBuffering]);

  useEffect(() => {
    if (isPlaying && isFmPlaying) {
      stopFmPlayback();
    }
  }, [isPlaying, isFmPlaying, stopFmPlayback]);

  useEffect(() => {
    return () => {
      if (fmHlsRef.current) {
        fmHlsRef.current.destroy();
        fmHlsRef.current = null;
      }
    };
  }, []);

  // Track real-time listening duration stats (paused during Private Session)
  useEffect(() => {
    if (!isPlaying || !currentTrack || privateSession) return;
    let lastCountedProgress = progressRef.current;
    const interval = setInterval(() => {
      const cur = progressRef.current;
      // Only count time when playback is genuinely advancing (never count stalled/buffering/frozen progress)
      if (cur <= 0 || Math.abs(cur - lastCountedProgress) < 0.25) return;
      const delta = cur - lastCountedProgress;
      lastCountedProgress = cur;
      if (delta <= 0 || delta > 10) return; // Ignore seeks / jumps
      try {
        const statsKey = currentUser?.username ? `aero-listening-stats_${currentUser.username}` : "aero-listening-stats_guest";
        const statsJson = localStorage.getItem(statsKey) || (!currentUser ? localStorage.getItem("aero-listening-stats") : null);
        let stats: ListeningStats = statsJson ? JSON.parse(statsJson) : {
          totalDuration: 0,
          songPlays: {},
          artistPlays: {},
          genrePlays: {}
        };
        stats.totalDuration = (stats.totalDuration || 0) + Math.round(delta);
        localStorage.setItem(statsKey, JSON.stringify(stats));

        // Periodically sync stats to server every 20 seconds when user is logged in
        statsSyncCounterRef.current += 2;
        if (statsSyncCounterRef.current >= 20 && currentUser && !isOfflineMode) {
          statsSyncCounterRef.current = 0;
          const token = localStorage.getItem("aero-session-token");
          if (token) {
            aeroFetch("/api/auth/sync-listening-stats", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`
              },
              body: JSON.stringify({ listeningStats: stats })
            }).catch(() => {});
          }
        }
      } catch (e) {
        console.error("Failed to update duration stats:", e);
      }
    }, 2000);
    return () => clearInterval(interval);
  }, [isPlaying, currentTrack, currentUser, isOfflineMode, privateSession]);

  // Pre-resolve and pre-warm the next queued track while currentTrack plays for instant gapless transitions
  useEffect(() => {
    if (!isPlaying || !currentTrack || tracksContext.length < 2) return;
    const idx = tracksContext.findIndex(
      (t) => t.id === currentTrack.id || (t.title === currentTrack.title && t.artist === currentTrack.artist)
    );
    if (idx === -1) return;
    const nextTrack = tracksContext[(idx + 1) % tracksContext.length];
    if (!nextTrack || nextTrack.id === currentTrack.id) return;

    const timer = setTimeout(() => {
      preloadNextTrack(nextTrack).catch(() => {});
    }, 1500);
    return () => clearTimeout(timer);
  }, [isPlaying, currentTrack, tracksContext]);

  // Reset video override when track changes
  useEffect(() => {
    setActiveVideoIdOverride(null);
    setShowVideo(false);
  }, [currentTrack]);

  const isTrackMatch = useCallback((a: Track, b: Track | null) => {
    if (!b) return false;
    return a.id === b.id || (
      a.title === b.title &&
      a.artist === b.artist &&
      a.album === b.album
    );
  }, []);

  const getTrackIndex = useCallback((context: Track[], track: Track | null) => {
    if (!track) return -1;
    const exact = context.findIndex((t) => t.id === track.id);
    if (exact !== -1) return exact;
    return context.findIndex((t) => isTrackMatch(t, track));
  }, [isTrackMatch]);

  const trackSelectionSeqRef = useRef(0);
  const currentUserRef = useRef<UserProfile | null>(null);
  currentUserRef.current = currentUser;
  const isOfflineModeRef = useRef<boolean>(false);
  isOfflineModeRef.current = isOfflineMode;

  const handleTrackSelect = useCallback(async (track: Track, context: Track[]) => {
    const selectionSeq = ++trackSelectionSeqRef.current;
    const activeUser = currentUserRef.current;
    const offlineNow = isOfflineModeRef.current;
    // Record listening pattern history and play statistics (skipped during Private Session)
    if (track && !privateSessionRef.current) {
      try {
        recordListeningHistory(track, activeUser?.username);

        // 1. Sliding window of last 20 played genres (for search personalization)
        if (track.genre) {
          const historyJson = localStorage.getItem("aero-playback-genre-history");
          let history: string[] = historyJson ? JSON.parse(historyJson) : [];
          history.push(track.genre.toLowerCase());
          if (history.length > 20) {
            history = history.slice(-20);
          }
          localStorage.setItem("aero-playback-genre-history", JSON.stringify(history));
        }

        // 2. Cumulative listening stats (for AeroWrapped)
        const statsKey = activeUser?.username ? `aero-listening-stats_${activeUser.username}` : "aero-listening-stats_guest";
        const statsJson = localStorage.getItem(statsKey) || (!activeUser ? localStorage.getItem("aero-listening-stats") : null);
        let stats: ListeningStats = statsJson ? JSON.parse(statsJson) : {
          totalDuration: 0,
          songPlays: {},
          artistPlays: {},
          genrePlays: {}
        };

        if (!stats.songPlays) stats.songPlays = {};
        if (!stats.artistPlays) stats.artistPlays = {};
        if (!stats.genrePlays) stats.genrePlays = {};

        const sId = track.id;
        if (!stats.songPlays[sId]) {
          stats.songPlays[sId] = {
            id: track.id,
            title: track.title,
            artist: track.artist,
            album: track.album,
            thumbnail: track.thumbnail,
            genre: track.genre,
            count: 0
          };
        }
        stats.songPlays[sId].count = (stats.songPlays[sId].count || 0) + 1;

        const rawArtist = (track.artist || "").trim();
        if (rawArtist && rawArtist !== "Unknown Artist") {
          const splitArtists = splitArtistCredits(rawArtist);
          for (const a of (splitArtists.length > 0 ? splitArtists : [rawArtist])) {
            stats.artistPlays[a] = (stats.artistPlays[a] || 0) + 1;
          }
        }

        if (track.genre && !["music", "audio track", "unknown"].includes(track.genre.toLowerCase().trim())) {
          const genre = track.genre.trim();
          stats.genrePlays[genre] = (stats.genrePlays[genre] || 0) + 1;
        }

        localStorage.setItem(statsKey, JSON.stringify(stats));

        if (activeUser) {
          setCurrentUser((prev) => (prev ? { ...prev, listeningStats: stats } : prev));
        }

        // Sync to cloud account immediately upon starting a track
        if (activeUser && !offlineNow) {
          const token = localStorage.getItem("aero-session-token");
          if (token) {
            aeroFetch("/api/auth/sync-listening-stats", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`
              },
              body: JSON.stringify({ listeningStats: stats })
            }).catch(() => {});
          }
        }
      } catch (e) {
        console.error("Failed to record play stats:", e);
      }
    }

    let resolvedTrack = { ...track };

    if (
      track.id.startsWith("itunes-") ||
      track.id.startsWith("spotify-") ||
      track.id.startsWith("dyn-") ||
      track.id.startsWith("pending-") ||
      track.id.startsWith("saavn-") ||
      track.id.startsWith("deezer-")
    ) {
      // Immediately pause the outgoing track while resolving the new track so it doesn't keep playing
      const cacheKeyPre = `resolved-yt-v7-${track.id}`;
      if (!localStorage.getItem(cacheKeyPre)) {
        setIsPlaying(false);
      }
      try {
        const cacheKey = `resolved-yt-v7-${track.id}`;
        const cachedId = localStorage.getItem(cacheKey);
        if (cachedId) {
          resolvedTrack.id = cachedId;
          if (!resolvedTrack.thumbnail || resolvedTrack.thumbnail.includes("unsplash.com")) {
            resolvedTrack.thumbnail = `https://i.ytimg.com/vi/${cachedId}/hqdefault.jpg`;
          }
        } else {
          const videoId = await resolveBestYouTubeTrack(track.title, track.artist, track.duration);
          if (trackSelectionSeqRef.current !== selectionSeq) return;
          if (videoId) {
            resolvedTrack.id = videoId;
            if (!resolvedTrack.thumbnail || resolvedTrack.thumbnail.includes("unsplash.com")) {
              resolvedTrack.thumbnail = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
            }
            localStorage.setItem(cacheKey, videoId);
          }
        }
      } catch (err) {
        console.error("Error resolving track stream:", err);
      }
    }

    if (trackSelectionSeqRef.current !== selectionSeq) return;

    // Safety guard: if resolution failed to find a valid YouTube ID, do not pass invalid IDs to the player
    const isStillUnresolved =
      resolvedTrack.id.startsWith("itunes-") ||
      resolvedTrack.id.startsWith("spotify-") ||
      resolvedTrack.id.startsWith("dyn-") ||
      resolvedTrack.id.startsWith("pending-") ||
      resolvedTrack.id.startsWith("saavn-") ||
      resolvedTrack.id.startsWith("deezer-");

    if (isStillUnresolved) {
      console.warn(`[App] Could not resolve playable stream for: "${track.title}" by "${track.artist}"`);
      setIsPlaying(false);
      appToast(`Unable to stream "${track.title}" right now. Please try another track.`, "error");
      return;
    }

    const offlineMatch = downloadedTracks.find((t) => t.id === resolvedTrack.id || (t.title === resolvedTrack.title && t.artist === resolvedTrack.artist && t.album === resolvedTrack.album));
    if (offlineMatch?.offlineReady) {
      resolvedTrack = { ...resolvedTrack, offlineReady: true, offlineFile: offlineMatch.offlineFile };
    }

    const normalizedContext = context.map((t) =>
      isTrackMatch(t, resolvedTrack) ? resolvedTrack : t
    );

    setCurrentTrack(resolvedTrack);
    setTracksContext(normalizedContext);
    setIsPlaying(true);
    setProgress(0);
    progressRef.current = 0;
    setDuration(0);
    setSeekToTime(null);

    if (activeRoomId && isHost && !isRemoteUpdateRef.current) {
      handleBroadcastPlayback(resolvedTrack, true, 0);
    }
    isRemoteUpdateRef.current = false;
  }, [activeRoomId, handleBroadcastPlayback, isTrackMatch, isHost]);

  const handlePlayPauseToggle = useCallback(() => {
    if (!currentTrack && catalog.length > 0) {
      // Auto-play first track in catalog
      handleTrackSelect(catalog[0], catalog);
      return;
    }
    setIsPlaying((prev) => {
      const nextPlaying = !prev;
      if (activeRoomId && isHost && !isRemoteUpdateRef.current) {
        handleBroadcastPlayback(currentTrack, nextPlaying, progressRef.current);
      }
      isRemoteUpdateRef.current = false;
      return nextPlaying;
    });
  }, [currentTrack, catalog, handleTrackSelect, activeRoomId, handleBroadcastPlayback, isHost]);

  const handleNext = useCallback(() => {
    if (tracksContext.length === 0) return;

    if (activeRoomId && !isHost) {
      // Listeners do not advance on end-of-track events; they wait for host's transition
      return;
    }

    if (sleepAtEndOfTrack) {
      setSleepAtEndOfTrack(false);
      setSleepTimerEndAt(null);
      setSleepRemainingSec(0);
      setIsPlaying(false);
      appToast("Sleep timer paused playback.", "info");
      return;
    }

    if (repeat) {
      // Seek back to zero and keep playing
      setSeekToTime(0);
      setProgress(0);
      progressRef.current = 0;
      setIsPlaying(true);
      return;
    }

    let nextIdx = 0;
    if (shuffle) {
      const currentIdx = getTrackIndex(tracksContext, currentTrack);
      if (tracksContext.length > 1) {
        do {
          nextIdx = Math.floor(Math.random() * tracksContext.length);
        } while (nextIdx === currentIdx);
      }
    } else {
      const currentIdx = getTrackIndex(tracksContext, currentTrack);
      if (currentIdx !== -1 && currentIdx < tracksContext.length - 1) {
        nextIdx = currentIdx + 1;
      } else {
        // Infinite Autoplay Radio: when reaching the end of the queue, fetch similar tracks seamlessly
        const autoplayOn = (() => {
          try { return localStorage.getItem("aero_autoplay_enabled") !== "false"; } catch { return true; }
        })();
        if (autoplayOn && currentTrack && !autoplayFetchingRef.current) {
          autoplayFetchingRef.current = true;
          ytMusicGetTrackRadio(currentTrack.id)
            .then((radioTracks) => {
              if (!Array.isArray(radioTracks) || radioTracks.length === 0) return;
              const existingIds = new Set(tracksContext.map((t) => t.id));
              const fresh = radioTracks.filter((t) => t?.id && !existingIds.has(t.id)).slice(0, 12);
              if (fresh.length > 0) {
                const extended = [...tracksContext, ...fresh];
                appToast(`Autoplay queued ${fresh.length} similar songs`, "info", 2500);
                handleTrackSelect(fresh[0], extended);
              }
            })
            .catch(() => {})
            .finally(() => { autoplayFetchingRef.current = false; });
          return;
        }
      }
    }

    const nextTrack = tracksContext[nextIdx];
    if (nextTrack) {
      handleTrackSelect(nextTrack, tracksContext);
    }
  }, [tracksContext, currentTrack, shuffle, repeat, sleepAtEndOfTrack, handleTrackSelect, getTrackIndex, activeRoomId, isHost]);

  const handlePrevious = useCallback(() => {
    if (tracksContext.length === 0) return;
    if (activeRoomId && !isHost) return;

    const currentIdx = getTrackIndex(tracksContext, currentTrack);
    let prevIdx = tracksContext.length - 1;

    if (currentIdx > 0) {
      prevIdx = currentIdx - 1;
    }

    const prevTrack = tracksContext[prevIdx];
    if (prevTrack) {
      handleTrackSelect(prevTrack, tracksContext);
    }
  }, [tracksContext, currentTrack, handleTrackSelect, getTrackIndex, activeRoomId, isHost]);

  const handleProgress = useCallback((current: number, total: number) => {
    setProgress(current);
    progressRef.current = current;
    setDuration(total);
    setSeekToTime(null); // Reset seek trigger once applied

    // Sync position state with the OS Media Session
    if (typeof window !== "undefined" && "mediaSession" in navigator && navigator.mediaSession.setPositionState && total > 0) {
      try {
        navigator.mediaSession.setPositionState({
          duration: total,
          playbackRate: 1.0,
          position: Math.min(Math.max(0, current), total)
        });
      } catch (err) {
        console.warn("Failed to set MediaSession position state:", err);
      }
    }
  }, []);

  const handleSeek = (seconds: number) => {
    setSeekToTime(seconds);
    setProgress(seconds);
    progressRef.current = seconds;

    if (activeRoomId && isHost && !isRemoteUpdateRef.current) {
      handleBroadcastPlayback(currentTrack, isPlaying, seconds);
    }
    isRemoteUpdateRef.current = false;

    // Sync position state immediately with OS Media Session on user seek
    if (typeof window !== "undefined" && "mediaSession" in navigator && navigator.mediaSession.setPositionState && duration > 0) {
      try {
        navigator.mediaSession.setPositionState({
          duration: duration,
          playbackRate: 1.0,
          position: Math.min(Math.max(0, seconds), duration)
        });
      } catch (err) {
        console.warn("Failed to set MediaSession position state on seek:", err);
      }
    }

    // Windows Taskbar & Discord RPC sync on seek
    if (typeof window !== "undefined" && window.electronAPI?.updateThumbarState && currentTrack) {
      const discordEnabled = !privateSession && localStorage.getItem("aero_discord_rpc_enabled") !== "false";
      const customDiscordId = localStorage.getItem("aero_discord_client_id") || "";
      window.electronAPI.updateThumbarState({
        isPlaying,
        hasTrack: true,
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album || "AeroMusic Premium",
        thumbnail: currentTrack.thumbnail || "",
        progress: seconds,
        duration: duration || 0,
        enabled: discordEnabled,
        clientId: customDiscordId || undefined
      });
    }
  };

  // Update Native Media Notification (Android) & HTML5 Media Session in sync (supports both Songs & Live FM Radio)
  useEffect(() => {
    // Priority: Live FM Radio when actively playing
    if (activeFm && isFmPlaying) {
      const subtitle = `${activeFm.country || "Global"} • ${activeFm.genre || "Live FM"}`;
      if (Capacitor.isNativePlatform()) {
        MediaNotification.update({
          title: activeFm.name || "Live FM Radio",
          artist: subtitle,
          album: "AeroMusic Live FM",
          artwork: activeFm.logo || "",
          isPlaying: true,
          url: activeFm.streamUrl || "__WEBVIEW__",
          volume: fmMuted ? 0 : fmVolume,
          duration: 0,
          position: 0,
        }).catch((e: any) => console.warn("Native Live FM MediaNotification update failed:", e));
      }

      if (typeof window !== "undefined" && window.electronAPI?.updateThumbarState) {
        const discordEnabled = !privateSession && localStorage.getItem("aero_discord_rpc_enabled") !== "false";
        const customDiscordId = localStorage.getItem("aero_discord_client_id") || "";
        window.electronAPI.updateThumbarState({
          isPlaying: true,
          hasTrack: true,
          title: activeFm.name,
          artist: subtitle,
          album: "AeroMusic Live FM",
          thumbnail: activeFm.logo || "",
          progress: 0,
          duration: 0,
          enabled: discordEnabled,
          clientId: customDiscordId || undefined
        });
      }

      if (typeof window !== "undefined" && "mediaSession" in navigator) {
        try {
          if (typeof MediaMetadata !== "undefined") {
            navigator.mediaSession.metadata = new MediaMetadata({
              title: activeFm.name,
              artist: subtitle,
              album: "AeroMusic Live FM",
              artwork: activeFm.logo
                ? [{ src: activeFm.logo, sizes: "512x512", type: "image/png" }]
                : [],
            });
          }
          navigator.mediaSession.playbackState = "playing";
        } catch (_) {}
      }
      return;
    }

    if (!currentTrack) {
      if (activeFm && (isFmPlaying || isFmBuffering)) return;
      MediaNotification.dismiss().catch(() => {});
      if (typeof window !== "undefined" && window.electronAPI?.updateThumbarState) {
        window.electronAPI.updateThumbarState({ isPlaying: false, hasTrack: false });
      }
      return;
    }

    if (Capacitor.isNativePlatform()) {
      MediaNotification.update({
        title: currentTrack.title || "AeroMusic",
        artist: currentTrack.artist || "",
        album: currentTrack.album || "AeroMusic Premium",
        artwork: currentTrack.thumbnail || "",
        isPlaying: isPlaying,
        duration: duration || 0,
        position: progressRef.current || 0,
      }).catch((e: any) => console.warn("Native MediaNotification update failed:", e));

      // Sync active queue to native MediaNotificationService using a sliding 100-track window
      // centered around the current track so long playlists (>100 tracks) keep auto-advancing.
      if (tracksContext.length > 0) {
        const fullIdx = tracksContext.findIndex((t) => t.id === currentTrack.id);
        const WINDOW_SIZE = 100;
        const start = fullIdx >= 0
          ? Math.max(0, Math.min(fullIdx - Math.floor(WINDOW_SIZE / 2), Math.max(0, tracksContext.length - WINDOW_SIZE)))
          : 0;
        const end = Math.min(tracksContext.length, start + WINDOW_SIZE);
        const queuePayload = tracksContext.slice(start, end).map((t) => ({
          id: t.id,
          title: t.title || "AeroMusic",
          artist: t.artist || "",
          thumbnail: t.thumbnail || "",
        }));
        const localIdx = fullIdx >= start && fullIdx < end ? fullIdx - start : -1;
        MediaNotification.setQueue({
          queue: JSON.stringify(queuePayload),
          index: localIdx,
        }).catch(() => {});
      }
    }

    // Windows Taskbar Thumbnail Toolbar Controls & Discord Rich Presence (Electron)
    if (typeof window !== "undefined" && window.electronAPI?.updateThumbarState) {
      const discordEnabled = !privateSession && localStorage.getItem("aero_discord_rpc_enabled") !== "false";
      const customDiscordId = localStorage.getItem("aero_discord_client_id") || "";
      window.electronAPI.updateThumbarState({
        isPlaying,
        hasTrack: true,
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album || "AeroMusic Premium",
        thumbnail: currentTrack.thumbnail || "",
        progress: progressRef.current || 0,
        duration: duration || 0,
        enabled: discordEnabled,
        clientId: customDiscordId || undefined
      });
    }

    if (typeof window !== "undefined" && "mediaSession" in navigator) {
      try {
        if (typeof MediaMetadata !== "undefined") {
          navigator.mediaSession.metadata = new MediaMetadata({
            title:  currentTrack.title,
            artist: currentTrack.artist,
            album:  currentTrack.album || "AeroMusic Premium",
            artwork: [
              { src: currentTrack.thumbnail, sizes: "512x512", type: "image/png" },
            ],
          });
        }
        navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
      } catch (_) {}
    }
  }, [isPlaying, currentTrack, duration, privateSession, activeFm, isFmPlaying]);

  // Register native notification button callbacks + HTML5 Media Session handlers.
  // IMPORTANT: the listener is registered ONCE (empty deps) to avoid thrashing.
  // All actual handlers are stored in a ref so they always see the latest state.
  const mediaActionHandlerRef = useRef<((data: { action: string; position?: number; videoId?: string; index?: number }) => void) | null>(null);

  useEffect(() => {
    mediaActionHandlerRef.current = (data) => {
      if (data.action === "queueAdvance" && data.videoId) {
        const nextTrack = tracksContext.find((t) => t.id === data.videoId);
        if (nextTrack && nextTrack.id !== currentTrack?.id) {
          setCurrentTrack(nextTrack);
          setIsPlaying(true);
          setProgress(0);
        }
        return;
      }
      if (isFmPlaying || isFmBuffering) {
        if (data.action === "prepared") {
          setIsFmBuffering(false);
          setIsFmPlaying(true);
          setFmError(null);
          return;
        }
        if (data.action === "buffering") {
          setIsFmBuffering(true);
          return;
        }
        if (data.action === "error") {
          setIsFmBuffering(false);
          setIsFmPlaying(false);
          setFmError(`"${activeFm?.name || "Station"}" stream is currently unavailable.`);
          return;
        }
        if (data.action === "pause" || data.action === "stop") { stopFmPlayback(); return; }
        if (data.action === "play") return;
      }
      if (data.action === "play" && !isPlaying && !currentTrack && activeFm) {
        playFmStation(activeFm);
        return;
      }
      if (data.action === "play")  { setIsPlaying(true);  if (activeRoomId && isHost) handleBroadcastPlayback(currentTrack, true,  progressRef.current); }
      if (data.action === "pause") { setIsPlaying(false); if (activeRoomId && isHost) handleBroadcastPlayback(currentTrack, false, progressRef.current); }
      if (data.action === "next")  handleNext();
      if (data.action === "prev")  handlePrevious();
      if (data.action === "like" && currentTrack) {
        handleToggleLike(currentTrack);
        triggerHaptic(18);
      }
      if (data.action === "seek" && data.position !== undefined) handleSeek(data.position);
    };
  }, [handlePrevious, handleNext, currentTrack, tracksContext, activeRoomId, isHost, handleBroadcastPlayback, handleSeek, isFmPlaying, isFmBuffering, isPlaying, activeFm, playFmStation, stopFmPlayback]);

  useEffect(() => {
    // Register the native listener ONCE — delegate to the ref for the actual logic
    const sub = MediaNotification.addListener("mediaAction", (data) => {
      mediaActionHandlerRef.current?.(data);
    });

    // Windows Taskbar Thumbnail Toolbar listener (Electron)
    let unsubThumbar: (() => void) | undefined;
    if (typeof window !== "undefined" && window.electronAPI?.onThumbarAction) {
      unsubThumbar = window.electronAPI.onThumbarAction((action: string) => {
        mediaActionHandlerRef.current?.({ action });
      });
    }

    // HTML5 Media Session action handlers (desktop / PWA fallback)
    if (typeof window !== "undefined" && "mediaSession" in navigator) {
      try {
        navigator.mediaSession.setActionHandler("play",          () => mediaActionHandlerRef.current?.({ action: "play" }));
        navigator.mediaSession.setActionHandler("pause",         () => mediaActionHandlerRef.current?.({ action: "pause" }));
        navigator.mediaSession.setActionHandler("previoustrack", () => mediaActionHandlerRef.current?.({ action: "prev" }));
        navigator.mediaSession.setActionHandler("nexttrack",     () => mediaActionHandlerRef.current?.({ action: "next" }));
        navigator.mediaSession.setActionHandler("seekto",        (d) => { if (d.seekTime !== undefined) handleSeek(d.seekTime); });
      } catch (_) {}
    }

    return () => {
      try { sub?.remove?.(); } catch (_) {}
      unsubThumbar?.();
      if (typeof window !== "undefined" && "mediaSession" in navigator) {
        try {
          navigator.mediaSession.setActionHandler("play",          null);
          navigator.mediaSession.setActionHandler("pause",         null);
          navigator.mediaSession.setActionHandler("previoustrack", null);
          navigator.mediaSession.setActionHandler("nexttrack",     null);
          navigator.mediaSession.setActionHandler("seekto",        null);
        } catch (_) {}
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Register once only — handler logic lives in the ref above

  // ── AeroConnect: Persistent multi-device WebSocket sync (Spotify Connect-style) ──
  const connectHandlersRef = useRef<{
    onCommand: (cmd: string, value?: any) => void;
    onTransfer: (payload: any) => void;
  }>({ onCommand: () => {}, onTransfer: () => {} });

  connectHandlersRef.current = {
    onCommand: (cmd: string, value?: any) => {
      if (cmd === "play") setIsPlaying(true);
      else if (cmd === "pause") setIsPlaying(false);
      else if (cmd === "next") handleNext();
      else if (cmd === "prev") handlePrevious();
      else if (cmd === "seek" && typeof value === "number") handleSeek(value);
      else if (cmd === "volume" && typeof value === "number") setVolume(Math.max(0, Math.min(100, value)));
    },
    onTransfer: (payload: any) => {
      if (Array.isArray(payload?.queue) && payload.queue.length > 0) {
        setTracksContext(payload.queue);
      }
      if (payload?.track) {
        setCurrentTrack(payload.track);
        setIsPlaying(payload.isPlaying !== false);
        const targetSec = Math.max(0, Math.floor(Number(payload.progressSeconds) || 0));
        if (targetSec > 0) {
          setTimeout(() => setSeekToTime(targetSec), 350);
        }
      }
    },
  };

  useEffect(() => {
    const username = currentUser?.username;
    if (!username) {
      setConnectDevices([]);
      return;
    }

    let disposed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    const isCap = Capacitor.isNativePlatform();
    const isElec = typeof window !== "undefined" && (window.navigator.userAgent.toLowerCase().includes("electron") || !!(window as any).electronAPI);
    const platform = isCap ? "Android" : isElec ? "Windows" : "Web";
    const defaultDeviceName = isCap ? "AeroMusic Android" : isElec ? "AeroMusic Desktop" : "AeroMusic Web";

    const getEffectiveDeviceName = async () => {
      try {
        const saved = localStorage.getItem("aero-device-name")?.trim();
        if (saved) return saved;
        const api = (window as any).electronAPI;
        if (isElec && typeof api?.getDeviceName === "function") {
          const host = String(await api.getDeviceName() || "").trim();
          if (host) return host;
        }
      } catch {}
      return defaultDeviceName;
    };

    const connect = () => {
      if (disposed) return;
      try {
        const ws = new WebSocket(getWebSocketUrl());
        connectWsRef.current = ws;

        ws.onopen = async () => {
          const token = localStorage.getItem("aero-session-token") || undefined;
          const resolvedName = await getEffectiveDeviceName();
          if (ws.readyState !== WebSocket.OPEN) return;
          ws.send(JSON.stringify({
            type: "connect_register",
            deviceId: connectDeviceIdRef.current,
            deviceName: resolvedName,
            platform,
            username,
            token,
            track: currentTrack,
            isPlaying,
            progressSeconds: progressRef.current || 0,
            durationSeconds: duration || 0,
            volume,
          }));
        };

        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data));
            if (msg.type === "connect_devices" && Array.isArray(msg.devices)) {
              setConnectDevices(msg.devices);
            } else if (msg.type === "connect_command") {
              connectHandlersRef.current.onCommand(msg.command, msg.value);
            } else if (msg.type === "connect_transfer") {
              connectHandlersRef.current.onTransfer(msg);
            }
          } catch {}
        };

        ws.onclose = () => {
          if (connectWsRef.current === ws) connectWsRef.current = null;
          if (!disposed) {
            reconnectTimer = setTimeout(connect, 5000);
          }
        };
      } catch {
        if (!disposed) reconnectTimer = setTimeout(connect, 8000);
      }
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try { connectWsRef.current?.close(); } catch {}
      connectWsRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.username]);

  // Broadcast live state on track / play / pause / volume changes
  useEffect(() => {
    const ws = connectWsRef.current;
    if (!currentUser?.username || !ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({
      type: "connect_state",
      track: currentTrack,
      isPlaying,
      progressSeconds: progressRef.current || 0,
      durationSeconds: duration || 0,
      volume,
    }));
  }, [currentUser?.username, currentTrack, isPlaying, duration, volume]);

  // Heartbeat progress every 5s while actively playing
  useEffect(() => {
    if (!currentUser?.username || !isPlaying) return;
    const t = setInterval(() => {
      const ws = connectWsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          type: "connect_state",
          progressSeconds: progressRef.current || 0,
          durationSeconds: duration || 0,
          isPlaying: true,
        }));
      }
    }, 5000);
    return () => clearInterval(t);
  }, [currentUser?.username, isPlaying, duration]);


  const handleClearQueue = useCallback(() => {
    if (currentTrack) {
      setTracksContext([currentTrack]);
    } else {
      setTracksContext([]);
    }
    appToast("Cleared upcoming queue.", "info");
  }, [currentTrack]);

  const handleRemoveFromQueue = useCallback((trackId: string) => {
    setTracksContext((prev) => prev.filter((t) => t.id !== trackId));
  }, []);

  const handleMoveQueueItem = useCallback((fromIdx: number, toIdx: number) => {
    setTracksContext((prev) => {
      if (fromIdx < 0 || toIdx < 0 || fromIdx >= prev.length || toIdx >= prev.length || fromIdx === toIdx) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  }, []);

  const handleSetSleepTimer = useCallback((mode: "off" | "end" | number) => {
    if (mode === "off") {
      setSleepTimerEndAt(null);
      setSleepAtEndOfTrack(false);
      setSleepRemainingSec(0);
      appToast("Sleep timer turned off.", "info");
    } else if (mode === "end") {
      setSleepTimerEndAt(null);
      setSleepAtEndOfTrack(true);
      setSleepRemainingSec(0);
      appToast("Sleep timer: pausing after this track.", "info");
    } else {
      const endAt = Date.now() + mode * 60 * 1000;
      setSleepAtEndOfTrack(false);
      setSleepTimerEndAt(endAt);
      setSleepRemainingSec(mode * 60);
      appToast(`Sleep timer set for ${mode} min.`, "info");
    }
  }, []);

  // Sleep timer countdown ticker
  useEffect(() => {
    if (!sleepTimerEndAt) return;
    const tick = () => {
      const rem = Math.max(0, Math.ceil((sleepTimerEndAt - Date.now()) / 1000));
      setSleepRemainingSec(rem);
      if (rem <= 0) {
        setSleepTimerEndAt(null);
        setIsPlaying(false);
        appToast("Sleep timer finished — playback paused.", "info");
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [sleepTimerEndAt]);

  // Global Desktop Keyboard Shortcuts (ignored when typing in inputs/textareas/selects)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isEditable =
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        Boolean(target?.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setActiveTab("search");
        setTimeout(() => {
          const searchInput = document.querySelector<HTMLInputElement>('input[placeholder*="What do you want to play"], input[type="search"]');
          searchInput?.focus();
        }, 60);
        return;
      }

      if (e.key === "Escape") {
        if (showShortcutsModal) setShowShortcutsModal(false);
        else if (isCarModeOpen) setIsCarModeOpen(false);
        else if (isExtendedPlayer) setIsExtendedPlayer(false);
        else if (isFmExtendedOpen) setIsFmExtendedOpen(false);
        else if (playlistModalTrack) setPlaylistModalTrack(null);
        else if (shareTrack) setShareTrack(null);
        return;
      }

      if (isEditable) return;

      if (e.key === "?") {
        e.preventDefault();
        setShowShortcutsModal((p) => !p);
        return;
      }

      if (e.key === "/") {
        e.preventDefault();
        setActiveTab("search");
        setTimeout(() => {
          const searchInput = document.querySelector<HTMLInputElement>('input[placeholder*="What do you want to play"], input[type="search"]');
          searchInput?.focus();
        }, 60);
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        handlePlayPauseToggle();
        return;
      }

      if (e.shiftKey && e.key === "ArrowRight") {
        e.preventDefault();
        handleNext();
        return;
      }
      if (e.shiftKey && e.key === "ArrowLeft") {
        e.preventDefault();
        handlePrevious();
        return;
      }

      if (e.key === "ArrowRight" && currentTrack) {
        e.preventDefault();
        handleSeek(Math.min(duration || progressRef.current + 5, progressRef.current + 5));
        return;
      }
      if (e.key === "ArrowLeft" && currentTrack) {
        e.preventDefault();
        handleSeek(Math.max(0, progressRef.current - 5));
        return;
      }

      if (e.key === "ArrowUp") {
        e.preventDefault();
        setVolume((v) => {
          const next = Math.min(100, v + 5);
          if (next > 0) lastNonZeroVolumeRef.current = next;
          return next;
        });
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setVolume((v) => Math.max(0, v - 5));
        return;
      }

      if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        setVolume((v) => {
          if (v > 0) {
            lastNonZeroVolumeRef.current = v;
            return 0;
          }
          return lastNonZeroVolumeRef.current || 75;
        });
        return;
      }

      if (e.key.toLowerCase() === "l" && currentTrack) {
        e.preventDefault();
        handleToggleLike(currentTrack);
        triggerHaptic(15);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    showShortcutsModal,
    isCarModeOpen,
    isExtendedPlayer,
    isFmExtendedOpen,
    playlistModalTrack,
    shareTrack,
    currentTrack,
    duration,
    handlePlayPauseToggle,
    handleNext,
    handlePrevious,
    handleSeek,
    handleToggleLike,
  ]);

  // Drag-and-drop Spotify CSV/JSON file anywhere on desktop window to open Spotify Importer
  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes("Files")) {
        e.preventDefault();
      }
    };
    const onDrop = (e: DragEvent) => {
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;
      const first = files[0];
      if (first.name.endsWith(".csv") || first.name.endsWith(".json")) {
        e.preventDefault();
        setActiveTab("spotify-import");
        appToast(`Opened Spotify Importer — drop "${first.name}" to import.`, "info");
      }
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  const getFadedVolume = useCallback(() => {
    if (activeRoomId) return volume;

    const crossfadeSec = parseInt(localStorage.getItem("setting-crossfade") || "4", 10);
    if (crossfadeSec <= 0) return volume;

    if (duration > 0) {
      const remaining = duration - progress;
      // Fade out in the last crossfadeSec seconds
      if (remaining > 0 && remaining <= crossfadeSec) {
        const scale = remaining / crossfadeSec;
        return Math.round(volume * scale);
      }
      
      // Fade in during the first crossfadeSec seconds
      if (progress >= 0 && progress < crossfadeSec) {
        const scale = progress / crossfadeSec;
        return Math.round(volume * scale);
      }
    }

    return volume;
  }, [volume, progress, duration, activeRoomId]);

  const handleAddPlaylist = (newPl: Playlist) => {
    setPlaylists((prev) => {
      const next = [newPl, ...prev];
      try {
        localStorage.setItem("premium-custom-playlists", JSON.stringify(next));
      } catch (e) {
        console.warn("Could not save playlists to local storage:", e);
      }

      // Sync playlists to cloud server (merge by id so other devices never get overwritten)
      const token = localStorage.getItem("aero-session-token");
      if (token && currentUser) {
        aeroFetch("/api/auth/update-profile", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ playlists: next, mergePlaylists: true })
        }).catch(err => console.warn("Failed to sync playlists to server:", err));
      }

      return next;
    });
  };

  const handleDeletePlaylist = (playlistId: string) => {
    setPlaylists((prev) => {
      const next = prev.filter((p) => p.id !== playlistId);
      try {
        localStorage.setItem("premium-custom-playlists", JSON.stringify(next));
      } catch (e) {
        console.warn("Could not save playlists to local storage:", e);
      }

      // Sync playlists to cloud server (merge by id so other devices never get overwritten)
      const token = localStorage.getItem("aero-session-token");
      if (token && currentUser) {
        aeroFetch("/api/auth/update-profile", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ playlists: next, mergePlaylists: true, deletedPlaylistIds: [playlistId] })
        }).catch(err => console.warn("Failed to sync playlists to server:", err));
      }

      setCurrentUser((u) => (u ? { ...u, playlists: next } : u));
      return next;
    });
    if (selectedPlaylist && selectedPlaylist.id === playlistId) {
      setSelectedPlaylist(null);
    }
  };

  const handleToggleTrackInPlaylist = (playlistId: string, track: Track) => {
    setPlaylists((prev) => {
      const next = prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const exists = (pl.tracks || []).some((t) => t.id === track.id);
        const updatedTracks = exists
          ? (pl.tracks || []).filter((t) => t.id !== track.id)
          : [track, ...(pl.tracks || [])];
        const updatedPl: Playlist = {
          ...pl,
          tracks: updatedTracks,
          coverUrl: pl.coverUrl || track.thumbnail || "",
        };
        if (selectedPlaylist?.id === playlistId) {
          setSelectedPlaylist(updatedPl);
        }
        return updatedPl;
      });
      try {
        localStorage.setItem("premium-custom-playlists", JSON.stringify(next));
      } catch {}
      const token = localStorage.getItem("aero-session-token");
      if (token && currentUser) {
        aeroFetch("/api/auth/update-profile", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ playlists: next, mergePlaylists: true }),
        }).catch((err) => console.warn("Failed to sync playlist track update:", err));
      }
      return next;
    });
  };

  const playlistTrackIds = useMemo(() => {
    const ids = new Set<string>();
    for (const pl of playlists) {
      for (const t of pl.tracks || []) {
        if (t?.id) ids.add(t.id);
      }
    }
    return ids;
  }, [playlists]);

  const persistPlaylists = (next: Playlist[], mergePlaylists = true) => {
    try {
      localStorage.setItem("premium-custom-playlists", JSON.stringify(next));
    } catch {}
    const token = localStorage.getItem("aero-session-token");
    if (token && currentUser) {
      aeroFetch("/api/auth/update-profile", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ playlists: next, mergePlaylists }),
      }).catch((err) => console.warn("Failed to sync playlists:", err));
    }
  };

  const handleRemoveTrackFromPlaylist = (playlistId: string, trackId: string) => {
    let removedTrack: Track | null = null;
    let removedIndex = -1;
    let plName = "";
    setPlaylists((prev) => {
      const next = prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        plName = pl.name;
        const tracks = pl.tracks || [];
        const idx = tracks.findIndex((t) => t.id === trackId);
        if (idx === -1) return pl;
        removedTrack = tracks[idx];
        removedIndex = idx;
        const updated = { ...pl, tracks: tracks.filter((_, i) => i !== idx) };
        if (selectedPlaylist?.id === playlistId) setSelectedPlaylist(updated);
        return updated;
      });
      persistPlaylists(next, true);
      return next;
    });
    if (removedTrack) {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      setUndoPlaylistRemove({ playlistId, playlistName: plName, track: removedTrack, index: removedIndex });
      undoTimerRef.current = setTimeout(() => setUndoPlaylistRemove(null), 5000);
    }
  };

  const handleUndoRemoveTrack = () => {
    if (!undoPlaylistRemove) return;
    const { playlistId, track, index } = undoPlaylistRemove;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoPlaylistRemove(null);
    setPlaylists((prev) => {
      const next = prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const tracks = [...(pl.tracks || [])];
        if (!tracks.some((t) => t.id === track.id)) {
          tracks.splice(Math.max(0, Math.min(index, tracks.length)), 0, track);
        }
        const updated = { ...pl, tracks };
        if (selectedPlaylist?.id === playlistId) setSelectedPlaylist(updated);
        return updated;
      });
      persistPlaylists(next, true);
      return next;
    });
  };

  const handleUpdatePlaylist = (playlistId: string, updates: { name?: string; description?: string; coverUrl?: string }) => {
    setPlaylists((prev) => {
      const next = prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const updated: Playlist = {
          ...pl,
          ...(updates.name !== undefined ? { name: updates.name.trim() || pl.name } : {}),
          ...(updates.description !== undefined ? { description: updates.description } : {}),
          ...(updates.coverUrl !== undefined ? { coverUrl: updates.coverUrl } : {}),
        };
        if (selectedPlaylist?.id === playlistId) setSelectedPlaylist(updated);
        return updated;
      });
      persistPlaylists(next, true);
      return next;
    });
  };

  const handleMoveTrackInPlaylist = (playlistId: string, fromIndex: number, toIndex: number) => {
    setPlaylists((prev) => {
      const next = prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const tracks = [...(pl.tracks || [])];
        if (fromIndex < 0 || toIndex < 0 || fromIndex >= tracks.length || toIndex >= tracks.length) return pl;
        const [moved] = tracks.splice(fromIndex, 1);
        tracks.splice(toIndex, 0, moved);
        const updated = { ...pl, tracks };
        if (selectedPlaylist?.id === playlistId) setSelectedPlaylist(updated);
        return updated;
      });
      persistPlaylists(next, true);
      return next;
    });
  };

  const handleDuplicatePlaylist = (playlist: Playlist) => {
    const copy: Playlist = {
      id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${playlist.name} (Copy)`,
      description: playlist.description || "Copied playlist",
      coverUrl: playlist.coverUrl || playlist.tracks?.[0]?.thumbnail || "",
      tracks: [...(playlist.tracks || [])],
    };
    handleAddPlaylist(copy);
    setSelectedPlaylist(copy);
  };

  const handleCreatePlaylistWithTrack = (name: string, track: Track) => {
    const newPl: Playlist = {
      id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      description: "Custom playlist",
      coverUrl: track.thumbnail || "",
      tracks: [track],
    };
    handleAddPlaylist(newPl);
  };

  const handleSelectPlaylist = (pl: Playlist) => {
    setSelectedPlaylist(pl);
  };

  if (isRestoringSession) {
    return (
      <div className="h-screen w-screen bg-black flex flex-col items-center justify-center text-white select-none">
        <div className="w-10 h-10 border-4 border-violet-500 border-t-transparent rounded-full animate-spin mb-4"></div>
        <p className="text-zinc-400 text-xs font-mono tracking-widest uppercase">Restoring Premium Session...</p>
      </div>
    );
  }

  if (!currentUser && !isOfflineMode) {
    if (pendingRoomCode && !showAuthInsteadOfGuest) {
      const GUEST_AVATARS = ["🎧", "🎵", "🎸", "🎹", "🎙️", "📻", "⚡", "🔥", "🌈", "🐱", "🦊", "👽"];
      const handleQuickGuestJoin = (e: React.FormEvent) => {
        e.preventDefault();
        const cleanName = guestJoinName.trim().slice(0, 24);
        if (!cleanName) return;
        localStorage.setItem("aero-listening-username", cleanName);
        localStorage.setItem("aero-listening-avatar", guestJoinAvatar);
        setCurrentUser({ ...offlineGuestUser, username: cleanName });
        setIsOfflineMode(true);
        setExplicitLogout(false);
        setActiveTab("listening-room");
        handleJoinRoom(pendingRoomCode, cleanName, guestJoinAvatar);
      };
      return (
        <div className="h-[100dvh] w-screen bg-zinc-950 flex flex-col items-center p-4 py-6 sm:py-8 select-none relative overflow-y-auto custom-scrollbar text-white font-sans">
          <div className="fixed top-1/4 left-1/4 w-96 h-96 bg-violet-600/15 rounded-full filter blur-[110px] pointer-events-none animate-pulse" />
          <div className="fixed bottom-1/4 right-1/4 w-96 h-96 bg-fuchsia-600/10 rounded-full filter blur-[110px] pointer-events-none animate-pulse" style={{ animationDelay: "2s" }} />
          <div className="w-full max-w-md relative z-10 my-auto">
            <div className="flex flex-col items-center mb-5">
              <div className="w-14 h-14 rounded-2xl overflow-hidden border border-white/10 shadow-xl shadow-violet-500/20 mb-2.5 bg-zinc-900">
                <img src="/logo.png" alt="AeroMusic" className="w-full h-full object-cover" />
              </div>
              <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-violet-300 bg-violet-500/15 border border-violet-500/30 px-2.5 py-0.5 rounded-full mb-2">
                Invited to Co-Listening Room
              </span>
              <h1 className="text-2xl font-black font-mono tracking-wider text-white">{pendingRoomCode}</h1>
              <p className="text-zinc-400 text-xs mt-1 text-center">Enter a guest name to join instantly — no account needed</p>
            </div>
            <form onSubmit={handleQuickGuestJoin} className="bg-zinc-900/60 border border-zinc-800/80 rounded-3xl p-5 sm:p-6 backdrop-blur-md shadow-2xl space-y-5">
              <div className="space-y-2">
                <label className="text-[10px] font-mono font-bold text-zinc-400 uppercase tracking-wider">Guest Name</label>
                <input
                  type="text"
                  value={guestJoinName}
                  onChange={(e) => setGuestJoinName(e.target.value)}
                  placeholder="e.g. Alex"
                  maxLength={24}
                  autoFocus
                  className="w-full bg-zinc-950 border border-zinc-800 focus:border-violet-500/60 rounded-xl px-4 py-3 text-sm text-zinc-100 outline-none transition"
                />
              </div>
              <div className="space-y-2">
                <label className="text-[10px] font-mono font-bold text-zinc-400 uppercase tracking-wider">Pick Avatar</label>
                <div className="grid grid-cols-6 gap-2 bg-zinc-950 p-2.5 rounded-2xl border border-zinc-800/60">
                  {GUEST_AVATARS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => setGuestJoinAvatar(emoji)}
                      className={`text-lg p-1.5 rounded-xl transition cursor-pointer ${
                        guestJoinAvatar === emoji
                          ? "bg-violet-500/20 border-2 border-violet-500 scale-105"
                          : "hover:bg-zinc-800/50 border-2 border-transparent"
                      }`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="submit"
                disabled={!guestJoinName.trim()}
                className="w-full bg-violet-500 hover:bg-violet-400 text-black font-extrabold py-3.5 rounded-xl shadow-lg transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed text-sm"
              >
                Join Room &amp; Sync Audio
              </button>
              <button
                type="button"
                onClick={() => setShowAuthInsteadOfGuest(true)}
                className="w-full text-center text-xs text-zinc-400 hover:text-violet-300 transition cursor-pointer pt-1"
              >
                Have an AeroMusic account? <span className="underline font-semibold">Sign in instead</span>
              </button>
            </form>
          </div>
        </div>
      );
    }
    if (!isElectron && !Capacitor.isNativePlatform() && showLandingPage) {
      return (
        <LandingPage
          onLaunchWebPlayer={() => {
            setCurrentUser(offlineGuestUser);
            setIsOfflineMode(true);
          }}
          onSignIn={() => setShowLandingPage(false)}
        />
      );
    }
    return (
      <div className="h-[100dvh] w-screen bg-zinc-950 flex flex-col items-center p-4 py-6 sm:py-8 select-none relative overflow-y-auto custom-scrollbar text-white font-sans">
        <div className="fixed top-1/4 left-1/4 w-96 h-96 bg-violet-600/10 rounded-full filter blur-[100px] pointer-events-none animate-pulse" />
        <div className="fixed bottom-1/4 right-1/4 w-96 h-96 bg-fuchsia-600/10 rounded-full filter blur-[100px] pointer-events-none animate-pulse" style={{ animationDelay: "2s" }} />
        
        <div className="w-full max-w-md relative z-10 my-auto">
          <div className="flex flex-col items-center mb-5">
            <div className="w-14 h-14 rounded-2xl overflow-hidden border border-white/10 shadow-xl shadow-violet-500/20 mb-2.5 bg-zinc-900">
              <img src="/logo.png" alt="AeroMusic" className="w-full h-full object-cover" />
            </div>
            <h1 className="text-2xl font-black tracking-tight bg-gradient-to-r from-white to-zinc-400 bg-clip-text text-transparent">
              Aero<span className="text-violet-400">Music</span>
            </h1>
            <p className="text-zinc-500 text-xs mt-1 text-center">Sign in to sync your library, or continue as Guest</p>
            {!isElectron && !Capacitor.isNativePlatform() && (
              <button
                type="button"
                onClick={() => setShowLandingPage(true)}
                className="mt-2 text-[11px] font-semibold text-violet-400 hover:text-violet-300 underline cursor-pointer"
              >
                Explore Features &amp; Download Apps →
              </button>
            )}
          </div>
          <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-3xl p-5 sm:p-6 backdrop-blur-md shadow-2xl">
            <AuthPanel 
              currentUser={null}
              onLoginSuccess={handleLoginSuccess}
              onLogout={handleLogout}
              onContinueOffline={() => {
                const cached = localStorage.getItem("aero-cached-profile");
                if (cached) {
                  try {
                    const parsed = JSON.parse(cached);
                    setCurrentUser(parsed);
                    if (parsed.playlists) setPlaylists(parsed.playlists);
                    if (parsed.likedTracks) setLikedTracks(parsed.likedTracks);
                  } catch (e) {
                    setCurrentUser(offlineGuestUser);
                  }
                } else {
                  setCurrentUser(offlineGuestUser);
                }
                setIsOfflineMode(true);
                setExplicitLogout(false);
              }}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-screen bg-zinc-950 flex flex-col overflow-hidden text-white font-sans selection:bg-violet-500/30 animate-fade-in">
      
      {/* Full Body Dashboard (Sidebar + Active tab) */}
      <div className={`flex-1 flex min-h-0 overflow-hidden p-0 md:p-2 md:pb-0 gap-0 md:gap-2 transition-all duration-500 ${
        isMiniPlayer ? "opacity-15 blur-lg pointer-events-none scale-[0.98]" : ""
      }`}>
        
        {/* Sidebar Navigation */}
        <Sidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          playlists={playlists}
          onSelectPlaylist={handleSelectPlaylist}
          selectedPlaylistId={selectedPlaylist ? selectedPlaylist.id : null}
          likedCount={likedTracks.length}
          downloadedCount={downloadedTracks.length}
          isWebOnly={!isElectron && !Capacitor.isNativePlatform()}
          connectedDevicesCount={connectDevices.length}
          onOpenConnectModal={() => setIsConnectModalOpen(true)}
        />

        {/* Dynamic Display Panel */}
        <main className="flex-1 bg-zinc-950 md:bg-[#121212] border-0 md:border md:border-zinc-900/60 rounded-none md:rounded-2xl overflow-hidden flex flex-col relative">
          
          <GlobalHeader
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            currentUser={currentUser}
            onLogout={handleLogout}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            privateSession={privateSession}
            setPrivateSession={setPrivateSession}
            onUserProfileClick={(username) => {
              setSelectedProfileUsername(username);
              setActiveTab("user-profile");
            }}
            connectedDevicesCount={connectDevices.length}
            onOpenConnectModal={() => setIsConnectModalOpen(true)}
            onSupportClick={() => setShowSupportModal(true)}
          />

          {/* Active System Announcement Banner */}
          {activeAnnouncement && !isAnnouncementDismissed && (
            <div className={`border-b px-4 py-2.5 text-xs flex items-center justify-between gap-3 shrink-0 z-40 transition-all ${
              activeAnnouncement.type === "alert"
                ? "bg-red-950/60 border-red-500/30 text-red-200"
                : activeAnnouncement.type === "warning"
                ? "bg-amber-950/60 border-amber-500/30 text-amber-200"
                : activeAnnouncement.type === "update"
                ? "bg-emerald-950/60 border-emerald-500/30 text-emerald-200"
                : "bg-violet-950/60 border-violet-500/30 text-violet-200"
            }`}>
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span className="text-base shrink-0">
                  {activeAnnouncement.type === "alert" ? "🚨" : activeAnnouncement.type === "warning" ? "⚠️" : activeAnnouncement.type === "update" ? "🚀" : "📢"}
                </span>
                <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center sm:gap-2">
                  <span className="font-bold text-white tracking-wide shrink-0">
                    {activeAnnouncement.title}:
                  </span>
                  <span className="truncate opacity-90 text-[11px] sm:text-xs">
                    {activeAnnouncement.message}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {activeAnnouncement.actionUrl && (
                  <a
                    href={activeAnnouncement.actionUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-md transition shadow-sm ${
                      activeAnnouncement.type === "alert"
                        ? "bg-red-500 hover:bg-red-400 text-white"
                        : activeAnnouncement.type === "warning"
                        ? "bg-amber-500 hover:bg-amber-400 text-black"
                        : activeAnnouncement.type === "update"
                        ? "bg-emerald-500 hover:bg-emerald-400 text-black"
                        : "bg-violet-600 hover:bg-violet-500 text-white"
                    }`}
                  >
                    {activeAnnouncement.actionLabel || "Open"}
                  </a>
                )}
                <button
                  onClick={() => setIsAnnouncementDismissed(true)}
                  className="p-1 text-zinc-400 hover:text-white transition rounded-md hover:bg-white/10 cursor-pointer"
                  title="Dismiss notice"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          )}



          {/* Non-blocking Offline Mode Status Banner */}
          {isOfflineMode && (
            <div className="mb-3 mx-3 md:mx-0 flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-100 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <WifiOff size={15} className="text-amber-400 shrink-0" />
                <span className="truncate font-medium">
                  Offline mode — showing your downloaded music.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveTab("library")}
                  className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-semibold transition cursor-pointer"
                >
                  Library
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsOfflineMode(false);
                    appToast("Checking connection...", "info", 2000);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold transition cursor-pointer"
                >
                  Retry
                </button>
              </div>
            </div>
          )}

          {/* Tabs switchboard */}
          {activeTab === "home" && (
            <HomeDashboard
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              onTrackSelect={handleTrackSelect}
              onPlayPauseToggle={handlePlayPauseToggle}
              catalog={catalog}
              selectedPlaylist={selectedPlaylist}
              likedTracks={likedTracks}
              onToggleLike={handleToggleLike}
              onSelectPlaylist={handleSelectPlaylist}
              setActiveTab={setActiveTab}
              downloadedTracks={downloadedTracks}
              onDownloadTrack={handleDownloadTrack}
              onDeleteDownloadedTrack={handleDeleteDownloadedTrack}
              onDownloadTracksBulk={handleDownloadTracksBulk}
              playlists={playlists}
              newReleases={newReleases}
              onArtistClick={handleArtistClick}
              onAlbumClick={handleAlbumClick}
              playlistTrackIds={playlistTrackIds}
              onAddToPlaylist={(t) => setPlaylistModalTrack(t)}
              onRemoveTrackFromPlaylist={handleRemoveTrackFromPlaylist}
              onUpdatePlaylist={handleUpdatePlaylist}
              onMoveTrackInPlaylist={handleMoveTrackInPlaylist}
              onDuplicatePlaylist={handleDuplicatePlaylist}
              currentUser={null}
              onLogout={() => {}}
            />
          )}

          {activeTab === "search" && (
            <SearchDashboard
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              onTrackSelect={handleTrackSelect}
              onPlayPauseToggle={handlePlayPauseToggle}
              likedTracks={likedTracks}
              onToggleLike={handleToggleLike}
              downloadedTracks={downloadedTracks}
              onDownloadTrack={handleDownloadTrack}
              onArtistClick={handleArtistClick}
              onAlbumClick={handleAlbumClick}
              onUserProfileClick={(username) => {
                setSelectedProfileUsername(username);
                setActiveTab("user-profile");
              }}
              globalSearchQuery={searchQuery}
              setGlobalSearchQuery={setSearchQuery}
            />
          )}


          {(!isElectron && !Capacitor.isNativePlatform() && ["lyrics", "spotify-import", "listening-room", "wrapped"].includes(activeTab)) && (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center bg-zinc-950/90 select-none">
              <div className="max-w-md w-full bg-zinc-900/70 border border-white/10 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-4">
                <div className="inline-flex items-center px-3 py-1 rounded-full bg-violet-500/15 border border-violet-500/30 text-violet-300 text-[10px] font-mono font-bold uppercase tracking-widest">
                  App-Only Feature
                </div>
                <h3 className="text-2xl font-black text-white tracking-tight">
                  {activeTab === "wrapped"
                    ? "AeroWrapped"
                    : activeTab === "listening-room"
                    ? "Co-Listening Rooms"
                    : activeTab === "spotify-import"
                    ? "Spotify Importer"
                    : "Lyrics Explorer"}
                </h3>
                <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
                  The AeroMusic website is for streaming music in your browser. Download the free Windows or Android app to unlock AeroWrapped, Co-Listening Rooms, Spotify Importer, Live Lyrics, and Offline Downloads.
                </p>
                <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                  <a
                    href="https://github.com/han734/AeroMusic/releases/download/Initial-release/AeroMusicInstaller.exe"
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 py-2.5 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-black font-extrabold text-xs transition text-center"
                  >
                    Windows (.exe)
                  </a>
                  <a
                    href="https://github.com/han734/AeroMusic/releases/download/Initial-release/AeroMusic.apk"
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-extrabold text-xs transition text-center"
                  >
                    Android (.apk)
                  </a>
                </div>
                <button
                  onClick={() => setActiveTab("home")}
                  className="text-xs font-semibold text-zinc-400 hover:text-white transition cursor-pointer pt-1"
                >
                  ← Back to Music Player
                </button>
              </div>
            </div>
          )}

          {activeTab === "lyrics" && (isElectron || Capacitor.isNativePlatform()) && (
            <Suspense fallback={<TabLoadingFallback />}>
              <LyricsAnalyzer 
                currentTrack={currentTrack} 
                currentTime={progress}
                duration={duration}
                onSeek={handleSeek}
              />
            </Suspense>
          )}

          {activeTab === "spotify-import" && (isElectron || Capacitor.isNativePlatform()) && (
            <Suspense fallback={<TabLoadingFallback />}>
              <SpotifyImporter
                onAddPlaylist={handleAddPlaylist}
                onTrackSelect={handleTrackSelect}
                likedTracks={likedTracks}
                onToggleLike={handleToggleLike}
                downloadedTracks={downloadedTracks}
                onDownloadTrack={handleDownloadTrack}
                onArtistClick={handleArtistClick}
                onAlbumClick={handleAlbumClick}
                currentTrack={currentTrack}
              />
            </Suspense>
          )}

          {activeTab === "library" && (
            <MyLibrary
              likedTracks={likedTracks}
              playlists={playlists}
              downloadedPlaylists={downloadedPlaylists}
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              onTrackSelect={handleTrackSelect}
              onPlayPauseToggle={handlePlayPauseToggle}
              onToggleLike={handleToggleLike}
              onSelectPlaylist={handleSelectPlaylist}
              setActiveTab={setActiveTab}
              downloadedTracks={downloadedTracks}
              onDownloadTrack={handleDownloadTrack}
              onDownloadTracksBulk={handleDownloadTracksBulk}
              onAddPlaylist={handleAddPlaylist}
              onDeletePlaylist={handleDeletePlaylist}
              onArtistClick={handleArtistClick}
              onDeleteDownloadedTrack={handleDeleteDownloadedTrack}
              onDeleteDownloadedTracksBulk={handleDeleteDownloadedTracksBulk}
            />
          )}

          {activeTab === "radio" && (
            <Suspense fallback={<TabLoadingFallback />}>
              <RadioHub
                currentTrack={currentTrack}
                onTrackSelect={handleTrackSelect}
                likedTracks={likedTracks}
                onToggleLike={handleToggleLike}
                recentTracks={tracksContext.slice(0, 15)}
                topArtists={Object.entries(currentUser?.listeningStats?.artistPlays || {})
                  .sort((a, b) => Number(b[1]) - Number(a[1]))
                  .slice(0, 6)
                  .map(([name]) => name)}
                topGenres={Object.entries(currentUser?.listeningStats?.genrePlays || {})
                  .sort((a, b) => Number(b[1]) - Number(a[1]))
                  .slice(0, 4)
                  .map(([name]) => name)}
                allowExplicit={getAllowExplicitContent()}
                activeFm={activeFm}
                isFmPlaying={isFmPlaying}
                isFmBuffering={isFmBuffering}
                fmError={fmError}
                fmCorsBlockedIds={fmCorsBlockedIds}
                isWebOnly={!isElectron && !Capacitor.isNativePlatform()}
                fmVolume={fmVolume}
                fmMuted={fmMuted}
                onSetFmError={setFmError}
                onSetFmVolume={setFmVolume}
                onToggleFmMute={() => setFmMuted((m) => !m)}
                onPlayFmStation={playFmStation}
                onStopFmPlayback={stopFmPlayback}
                onOpenFmExtended={() => setIsFmExtendedOpen(true)}
                onIdentifyFm={() => setIsFmIdentifyOpen(true)}
                onFmStationsChange={setFmStationsList}
              />
            </Suspense>
          )}

          {activeTab === "wrapped" && (isElectron || Capacitor.isNativePlatform()) && (
            <Suspense fallback={<TabLoadingFallback />}>
              <AeroWrapped
                onTrackSelect={handleTrackSelect}
                tracksContext={tracksContext}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                onPlayPauseToggle={handlePlayPauseToggle}
                currentUser={currentUser}
                onResetStats={async () => {
                  const resetAt = Date.now();
                  const emptyStats: ListeningStats = { totalDuration: 0, songPlays: {}, artistPlays: {}, genrePlays: {}, statsResetAt: resetAt };
                  const key = currentUser?.username ? `aero-listening-stats_${currentUser.username}` : "aero-listening-stats_guest";
                  localStorage.setItem(key, JSON.stringify(emptyStats));
                  localStorage.removeItem("aero-listening-stats");
                  if (currentUser) {
                    const updatedUser = { ...currentUser, listeningStats: emptyStats };
                    setCurrentUser(updatedUser);
                    localStorage.setItem("aero-cached-profile", JSON.stringify(updatedUser));
                    const token = localStorage.getItem("aero-session-token");
                    if (token) {
                      try {
                        await aeroFetch("/api/auth/reset-listening-stats", {
                          method: "POST",
                          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                          body: JSON.stringify({ statsResetAt: resetAt })
                        });
                      } catch (e) {
                        console.warn("Failed to reset listening stats on server:", e);
                      }
                    }
                  }
                }}
              />
            </Suspense>
          )}


          {activeTab === "settings" && (
            <Suspense fallback={<TabLoadingFallback />}>
              <SettingsPanel
                currentUser={currentUser}
                onLoginSuccess={handleLoginSuccess}
                onLogout={handleLogout}
                theme={theme}
                onThemeChange={setTheme}
                onOpenSupportModal={(tab) => {
                  if (tab) setSupportModalTab(tab);
                  setShowSupportModal(true);
                }}
                supportTickets={myTickets}
                onRefreshTickets={fetchMyTickets}
              />
            </Suspense>
          )}

          {activeTab === "user-profile" && selectedProfileUsername && (
            <UserProfileView
              username={selectedProfileUsername}
              currentUser={currentUser}
              livePlaylists={playlists}
              liveLikedTracks={likedTracks}
              onLoginSuccess={handleLoginSuccess}
              onTrackSelect={handleTrackSelect}
              onSelectPlaylist={handleSelectPlaylist}
              setActiveTab={setActiveTab}
            />
          )}

          {activeTab === "listening-room" && (
            <Suspense fallback={<TabLoadingFallback />}>
              <ListeningRoom
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                progress={progress}
                catalog={catalog}
                onTrackSelect={handleTrackSelect}
                onPlayPauseToggle={handlePlayPauseToggle}
                onSeek={handleSeek}
                activeRoomId={activeRoomId}
                roomMembers={roomMembers}
                roomMessages={roomMessages}
                isConnecting={isConnecting}
                isHost={isHost}
                initialRoomCode={pendingRoomCode}
                onJoinRoom={handleJoinRoom}
                onLeaveRoom={handleLeaveRoom}
                onSendMessage={handleSendMessage}
                onBroadcastPlayback={handleBroadcastPlayback}
                onRequestSync={handleRequestSync}
                lastRemoteSync={lastRemoteSync}
                roomError={roomError}
              />
            </Suspense>
          )}

          {activeTab === "artist" && selectedArtistName && (
            <ArtistProfile
              artistName={selectedArtistName}
              onTrackSelect={handleTrackSelect}
              likedTracks={likedTracks}
              onToggleLike={handleToggleLike}
              downloadedTracks={downloadedTracks}
              onDownloadTrack={handleDownloadTrack}
              onAlbumClick={handleAlbumClick}
              onArtistClick={handleArtistClick}
            />
          )}

          {activeTab === "album" && selectedAlbum && (
            <AlbumView
              albumName={selectedAlbum.title}
              artistName={selectedAlbum.artist}
              thumbnail={selectedAlbum.thumbnail}
              onTrackSelect={handleTrackSelect}
              likedTracks={likedTracks}
              onToggleLike={handleToggleLike}
              downloadedTracks={downloadedTracks}
              onDownloadTrack={handleDownloadTrack}
              onDownloadTracksBulk={handleDownloadTracksBulk}
              onArtistClick={handleArtistClick}
              onAlbumClick={handleAlbumClick}
            />
          )}

          {/* Persistent Live FM Radio Audio Element (plays seamlessly across all tabs) */}
          <audio
            ref={fmAudioRef}
            className="hidden"
            preload="none"
            onLoadStart={() => {
              if (fmAudioRef.current?.getAttribute("src")) setIsFmBuffering(true);
            }}
            onWaiting={() => setIsFmBuffering(true)}
            onStalled={() => setIsFmBuffering(true)}
            onCanPlay={() => setIsFmBuffering(false)}
            onPlaying={() => {
              setIsFmBuffering(false);
              setIsFmPlaying(true);
              setFmError(null);
            }}
            onPause={() => setIsFmBuffering(false)}
            onEnded={() => {
              setIsFmBuffering(false);
              setIsFmPlaying(false);
            }}
            onError={() => {
              if (fmAudioRef.current?.getAttribute("src")) {
                setIsFmBuffering(false);
                setIsFmPlaying(false);
              }
            }}
          />

          {/* Persistent YouTube Streaming Player */}
          {currentTrack && (
            <YoutubeStreamPlayer
              videoId={activeVideoIdOverride || currentTrack.id}
              isPlaying={isPlaying}
              volume={getFadedVolume()}
              seekToTime={seekToTime}
              onProgress={handleProgress}
              onSongFinished={handleNext}
              showVideo={showVideo}
              forceVideoIframe={!!activeVideoIdOverride && showVideo}
              onCloseVideo={() => {
                setShowVideo(false);
                setActiveVideoIdOverride(null);
              }}
              offlineAudioUrl={currentTrack.offlineFile || null}
              trackTitle={currentTrack.title}
              trackArtist={currentTrack.artist}
              trackArtwork={currentTrack.thumbnail || ""}
              playbackRate={playbackRate}
              normalizeAudio={normalizeAudio}
            />
          )}
        </main>
      </div>

      {/* Floating Bottom Playback Controller */}
      <div className={`shrink-0 transition-all duration-500 ${isMiniPlayer ? "opacity-0 pointer-events-none translate-y-12" : ""}`}>
        <MusicPlayerBar
          currentTrack={currentTrack}
          tracksContext={tracksContext}
          isPlaying={isPlaying}
          volume={volume}
          progress={progress}
          duration={duration}
          shuffle={shuffle}
          repeat={repeat}
          showVideo={showVideo}
          likedTracks={likedTracks}
          onPlayPauseToggle={handlePlayPauseToggle}
          onNext={handleNext}
          onPrevious={handlePrevious}
          onVolumeChange={setVolume}
          onSeek={handleSeek}
          onToggleShuffle={() => setShuffle((p) => !p)}
          onToggleRepeat={() => setRepeat((p) => !p)}
          onToggleShowVideo={() => setShowVideo((v) => !v)}
          onToggleLike={handleToggleLike}
          onQueueTrackSelect={(track) => handleTrackSelect(track, tracksContext)}
          setActiveTab={setActiveTab}
          downloadedTracks={downloadedTracks}
          onDownloadTrack={handleDownloadTrack}
          downloadingTrackId={downloadProgress?.trackId}
          downloadPercent={downloadProgress?.percent}
          isMiniPlayer={isMiniPlayer}
          onToggleMiniPlayer={() => setIsMiniPlayer((prev) => !prev)}
          isExtendedPlayer={isExtendedPlayer || isFmExtendedOpen}
          onToggleExtendedPlayer={() => {
            if (activeFm && (isFmPlaying || isFmBuffering)) {
              setIsFmExtendedOpen((prev) => !prev);
            } else {
              setIsExtendedPlayer((prev) => !prev);
            }
          }}
          activeFm={activeFm}
          isFmPlaying={isFmPlaying}
          isFmBuffering={isFmBuffering}
          fmError={fmError}
          fmVolume={fmVolume}
          fmMuted={fmMuted}
          onFmPlayToggle={() => activeFm && playFmStation(activeFm)}
          onFmStop={stopFmPlayback}
          onFmNext={handleFmNext}
          onFmPrevious={handleFmPrevious}
          onFmVolumeChange={setFmVolume}
          onFmToggleMute={() => setFmMuted((m) => !m)}
          onIdentifyFm={() => setIsFmIdentifyOpen(true)}
          hasMultipleFmStations={fmStationsList.length > 1}
          onArtistClick={handleArtistClick}
          onClearQueue={handleClearQueue}
          onRemoveFromQueue={handleRemoveFromQueue}
          onMoveQueueItem={handleMoveQueueItem}
          sleepRemainingSec={sleepRemainingSec}
          sleepAtEndOfTrack={sleepAtEndOfTrack}
          onSetSleepTimer={handleSetSleepTimer}
          activeVideoIdOverride={activeVideoIdOverride}
          onShareTrack={(t) => setShareTrack(t)}
          onAddToPlaylist={(t) => setPlaylistModalTrack(t)}
          isInAnyPlaylist={currentTrack ? playlistTrackIds.has(currentTrack.id) : false}
          onToggleMv={async (enabled) => {
            if (enabled) {
              if (currentTrack) {
                try {
                  const videoId = await resolveBestYouTubeTrack(currentTrack.title, currentTrack.artist, currentTrack.duration, true);
                  if (videoId) {
                    setActiveVideoIdOverride(videoId);
                    setShowVideo(true);
                  }
                } catch (e) {
                  console.error("Failed to load music video:", e);
                }
              }
            } else {
              setActiveVideoIdOverride(null);
              setShowVideo(false);
            }
          }}
        />
      </div>

      {/* Mobile navigation dock (visible only on small screens) */}
      {!isMiniPlayer && (
        <MobileNav
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          selectedPlaylistId={selectedPlaylist ? selectedPlaylist.id : null}
          onClearPlaylist={() => setSelectedPlaylist(null)}
          isWebOnly={!isElectron && !Capacitor.isNativePlatform()}
        />
      )}

      {/* Render Floating Draggable Mini-Player */}
      {isMiniPlayer && (
        <MiniPlayer
          currentTrack={currentTrack}
          isPlaying={isPlaying}
          volume={volume}
          progress={progress}
          duration={duration}
          shuffle={shuffle}
          repeat={repeat}
          likedTracks={likedTracks}
          downloadedTracks={downloadedTracks}
          downloadingTrackId={downloadProgress?.trackId}
          downloadPercent={downloadProgress?.percent}
          onPlayPauseToggle={handlePlayPauseToggle}
          onNext={handleNext}
          onPrevious={handlePrevious}
          onVolumeChange={setVolume}
          onSeek={handleSeek}
          onToggleShuffle={() => setShuffle((p) => !p)}
          onToggleRepeat={() => setRepeat((p) => !p)}
          onToggleLike={handleToggleLike}
          onDownloadTrack={handleDownloadTrack}
          onRestore={() => setIsMiniPlayer(false)}
        />
      )}

      {/* Render Immersive Extended FM Radio Player Overlay */}
      <AnimatePresence>
        {isFmExtendedOpen && activeFm && (
          <Suspense fallback={null}>
            <FmExtendedPlayer
              station={activeFm}
              isPlaying={isFmPlaying}
              isBuffering={isFmBuffering}
              error={fmError}
              volume={fmVolume}
              muted={fmMuted}
              hasMultipleStations={fmStationsList.length > 1}
              onPlayToggle={() => playFmStation(activeFm)}
              onStop={stopFmPlayback}
              onNext={handleFmNext}
              onPrevious={handleFmPrevious}
              onVolumeChange={(v) => setFmVolume(v)}
              onToggleMute={() => setFmMuted((m) => !m)}
              onIdentify={() => setIsFmIdentifyOpen(true)}
              onOpenDirectory={() => setActiveTab("radio")}
              onClose={() => setIsFmExtendedOpen(false)}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Render Hybrid FM Song Identifier Modal */}
      <AnimatePresence>
        {isFmIdentifyOpen && activeFm && (
          <Suspense fallback={null}>
            <FmIdentifyModal
              station={activeFm}
              likedTracks={likedTracks}
              onToggleLike={handleToggleLike}
              onPlayTrack={(track, context) => {
                stopFmPlayback();
                setIsFmExtendedOpen(false);
                handleTrackSelect(track, context);
              }}
              onClose={() => setIsFmIdentifyOpen(false)}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Render Immersive Extended Player Overlay */}
      {isExtendedPlayer && (
        <ExtendedPlayer
          currentTrack={currentTrack}
          isPlaying={isPlaying}
          volume={volume}
          progress={progress}
          duration={duration}
          shuffle={shuffle}
          repeat={repeat}
          likedTracks={likedTracks}
          downloadedTracks={downloadedTracks}
          downloadingTrackId={downloadProgress?.trackId}
          downloadPercent={downloadProgress?.percent}
          onPlayPauseToggle={handlePlayPauseToggle}
          onNext={handleNext}
          onPrevious={handlePrevious}
          onVolumeChange={setVolume}
          onSeek={handleSeek}
          onToggleShuffle={() => setShuffle((p) => !p)}
          onToggleRepeat={() => setRepeat((p) => !p)}
          onToggleLike={handleToggleLike}
          onDownloadTrack={handleDownloadTrack}
          onClose={() => setIsExtendedPlayer(false)}
          onArtistClick={handleArtistClick}
          activeVideoIdOverride={activeVideoIdOverride}
          showVideo={showVideo}
          onShareTrack={(t) => setShareTrack(t)}
          onAddToPlaylist={(t) => setPlaylistModalTrack(t)}
          isInAnyPlaylist={currentTrack ? playlistTrackIds.has(currentTrack.id) : false}
          sleepRemainingSec={sleepRemainingSec}
          sleepAtEndOfTrack={sleepAtEndOfTrack}
          onSetSleepTimer={handleSetSleepTimer}
          playbackRate={playbackRate}
          onPlaybackRateChange={(rate) => {
            setPlaybackRate(rate);
            appToast(rate === 1 ? "Playback speed reset to 1x." : `Playback speed set to ${rate}x.`, "info", 2000);
          }}
          onOpenCarMode={() => setIsCarModeOpen(true)}
          onSwitchVersion={async (variant) => {
            if (!currentTrack) return;
            if (variant === "studio") {
              setActiveVideoIdOverride(null);
              setShowVideo(false);
              setPlaybackRate(1.0);
              appToast("Switched to Studio Audio.", "info");
              return;
            }
            if (variant === "mv") {
              try {
                const vid = await resolveBestYouTubeTrack(currentTrack.title, currentTrack.artist, currentTrack.duration, true);
                if (vid) {
                  setActiveVideoIdOverride(vid);
                  setShowVideo(true);
                  appToast("Switched to Music Video.", "info");
                }
              } catch {
                appToast("Could not find Music Video version.", "warning");
              }
              return;
            }
            if (variant === "slowed") {
              setPlaybackRate(0.85);
              appToast("Audio Lab: Slowed 0.85x enabled.", "info");
              return;
            }
            const suffixMap: Record<string, string> = {
              live: "live performance",
              acoustic: "acoustic version",
              instrumental: "karaoke instrumental",
            };
            const suffix = suffixMap[variant] || variant;
            try {
              const vid = await resolveBestYouTubeTrack(`${currentTrack.title} ${suffix}`, currentTrack.artist, undefined, false);
              if (vid) {
                setActiveVideoIdOverride(vid);
                setShowVideo(false);
                appToast(`Switched to ${variant} version.`, "success");
              } else {
                appToast(`No ${variant} version found.`, "warning");
              }
            } catch {
              appToast(`Failed to load ${variant} version.`, "error");
            }
          }}
          onToggleMv={async (enabled) => {
            if (enabled) {
              if (currentTrack) {
                try {
                  const videoId = await resolveBestYouTubeTrack(currentTrack.title, currentTrack.artist, currentTrack.duration, true);
                  if (videoId) {
                    setActiveVideoIdOverride(videoId);
                    setShowVideo(true);
                  }
                } catch (e) {
                  console.error("Failed to load music video:", e);
                }
              }
            } else {
              setActiveVideoIdOverride(null);
              setShowVideo(false);
            }
          }}
        />
      )}

      {/* Distraction-Free Car Mode Overlay */}
      {isCarModeOpen && currentTrack && (
        <CarModeModal
          track={currentTrack}
          isPlaying={isPlaying}
          isLiked={likedTracks.some((t) => t.id === currentTrack.id)}
          progress={progress}
          duration={duration}
          onPlayPauseToggle={handlePlayPauseToggle}
          onNext={handleNext}
          onPrevious={handlePrevious}
          onToggleLike={handleToggleLike}
          onClose={() => setIsCarModeOpen(false)}
        />
      )}

      {showShortcutsModal && (
        <KeyboardShortcutsModal onClose={() => setShowShortcutsModal(false)} />
      )}

      {/* Share Track Modal (Instagram Story Card, WhatsApp, Link) */}
      <ShareSongModal
        isOpen={Boolean(shareTrack)}
        onClose={() => setShareTrack(null)}
        track={shareTrack}
        roomId={activeRoomId}
      />

      {undoPlaylistRemove && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[140] bg-zinc-900/95 border border-white/15 backdrop-blur-md text-white px-4 py-2.5 rounded-full shadow-2xl flex items-center gap-3 text-xs animate-fade-in">
          <span className="text-zinc-200 max-w-[220px] truncate">
            Removed <strong className="text-white">{undoPlaylistRemove.track.title}</strong>
          </span>
          <button
            onClick={handleUndoRemoveTrack}
            className="text-violet-400 hover:text-violet-300 font-bold uppercase tracking-wider cursor-pointer shrink-0"
          >
            Undo
          </button>
        </div>
      )}

      {/* Add / Remove Track in Playlists */}
      <Suspense fallback={null}>
        <AddToPlaylistModal
          track={playlistModalTrack}
          playlists={playlists}
          onClose={() => setPlaylistModalTrack(null)}
          onToggleTrackInPlaylist={handleToggleTrackInPlaylist}
          onCreatePlaylistWithTrack={handleCreatePlaylistWithTrack}
        />
      </Suspense>

      {/* AeroConnect Multi-Device Switcher & Remote Control */}
      <Suspense fallback={null}>
        <ConnectDevicesModal
          isOpen={isConnectModalOpen}
          onClose={() => setIsConnectModalOpen(false)}
          selfDeviceId={connectDeviceIdRef.current}
          devices={connectDevices}
          onRenameDevice={(newName) => {
            const clean = newName.trim().slice(0, 32);
            if (!clean) return;
            try { localStorage.setItem("aero-device-name", clean); } catch {}
            setConnectDevices((prev) =>
              prev.map((d) => (d.deviceId === connectDeviceIdRef.current ? { ...d, deviceName: clean } : d))
            );
            if (connectWsRef.current?.readyState === WebSocket.OPEN && currentUser?.username) {
              const isCap = Capacitor.isNativePlatform();
              const isElec = typeof window !== "undefined" && (window.navigator.userAgent.toLowerCase().includes("electron") || !!(window as any).electronAPI);
              connectWsRef.current.send(JSON.stringify({
                type: "connect_register",
                deviceId: connectDeviceIdRef.current,
                deviceName: clean,
                platform: isCap ? "Android" : isElec ? "Windows" : "Web",
                username: currentUser.username,
                token: localStorage.getItem("aero-session-token") || undefined,
                track: currentTrack,
                isPlaying,
                progressSeconds: progressRef.current || 0,
                durationSeconds: duration || 0,
                volume,
              }));
            }
          }}
          isLoggedIn={Boolean(currentUser?.username)}
          currentTrack={currentTrack}
          isPlaying={isPlaying}
          onSendCommand={(targetDeviceId, command, value) => {
            if (connectWsRef.current?.readyState === WebSocket.OPEN) {
              connectWsRef.current.send(JSON.stringify({ type: "connect_command", targetDeviceId, command, value }));
            }
          }}
          onTransferToHere={(sourceDevice) => {
            if (!sourceDevice.track) return;
            // Pause the source device and start playing its exact track + position here
            if (connectWsRef.current?.readyState === WebSocket.OPEN) {
              connectWsRef.current.send(JSON.stringify({ type: "connect_command", targetDeviceId: sourceDevice.deviceId, command: "pause" }));
            }
            setCurrentTrack(sourceDevice.track);
            setIsPlaying(true);
            setSeekToTime(Math.max(0, Math.floor(sourceDevice.progressSeconds || 0)));
            setIsConnectModalOpen(false);
          }}
          onTransferHereToDevice={(targetDeviceId) => {
            if (!currentTrack || connectWsRef.current?.readyState !== WebSocket.OPEN) return;
            connectWsRef.current.send(JSON.stringify({
              type: "connect_transfer",
              targetDeviceId,
              track: currentTrack,
              isPlaying,
              progressSeconds: progressRef.current || 0,
              queue: tracksContext.slice(0, 50),
            }));
            setIsPlaying(false);
            setIsConnectModalOpen(false);
          }}
        />
      </Suspense>

      {/* Floating Single Track Download Progress Card — live percentage, draggable, cancellable */}
      {downloadProgress && (
        <div
          className="fixed bg-zinc-900/95 backdrop-blur-md border border-zinc-700/90 hover:border-violet-500/50 text-zinc-100 px-4 py-3 rounded-2xl shadow-2xl z-[9999] flex items-center gap-3.5 font-sans min-w-[280px] max-w-[92vw] sm:max-w-md select-none cursor-grab active:cursor-grabbing transition-all duration-200 animate-in fade-in slide-in-from-bottom-5"
          style={
            blobPos
              ? { left: blobPos.x, top: blobPos.y, bottom: "auto", right: "auto" }
              : { bottom: bulkDownloadProgress ? "12.5rem" : "6.5rem", right: "1.5rem" }
          }
          onMouseDown={(e) => {
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            blobDragRef.current = { startX: e.clientX, startY: e.clientY, origX: rect.left, origY: rect.top };
            const onMove = (me: MouseEvent) => {
              if (!blobDragRef.current) return;
              const dx = me.clientX - blobDragRef.current.startX;
              const dy = me.clientY - blobDragRef.current.startY;
              setBlobPos({ x: blobDragRef.current.origX + dx, y: blobDragRef.current.origY + dy });
            };
            const onUp = () => {
              blobDragRef.current = null;
              window.removeEventListener("mousemove", onMove);
              window.removeEventListener("mouseup", onUp);
            };
            window.addEventListener("mousemove", onMove);
            window.addEventListener("mouseup", onUp);
          }}
          onTouchStart={(e) => {
            const touch = e.touches[0];
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            blobDragRef.current = { startX: touch.clientX, startY: touch.clientY, origX: rect.left, origY: rect.top };
            const onTouchMove = (te: TouchEvent) => {
              if (!blobDragRef.current) return;
              const t = te.touches[0];
              const dx = t.clientX - blobDragRef.current.startX;
              const dy = t.clientY - blobDragRef.current.startY;
              setBlobPos({
                x: Math.max(10, Math.min(window.innerWidth - 290, blobDragRef.current.origX + dx)),
                y: Math.max(10, Math.min(window.innerHeight - 80, blobDragRef.current.origY + dy))
              });
            };
            const onTouchEnd = () => {
              blobDragRef.current = null;
              window.removeEventListener("touchmove", onTouchMove);
              window.removeEventListener("touchend", onTouchEnd);
            };
            window.addEventListener("touchmove", onTouchMove, { passive: false });
            window.addEventListener("touchend", onTouchEnd);
          }}
        >
          {/* Circular progress ring */}
          <div className="relative flex items-center justify-center shrink-0">
            <svg width="42" height="42" viewBox="0 0 42 42" className="-rotate-90">
              <circle cx="21" cy="21" r="17" fill="none" stroke="#27272a" strokeWidth="3.5" />
              <circle
                cx="21"
                cy="21"
                r="17"
                fill="none"
                stroke={downloadProgress.isError ? "#ef4444" : downloadProgress.isComplete ? "#10b981" : "#8b5cf6"}
                strokeWidth="3.5"
                strokeDasharray={`${2 * Math.PI * 17}`}
                strokeDashoffset={`${2 * Math.PI * 17 * (1 - Math.min(100, Math.max(0, downloadProgress.percent)) / 100)}`}
                strokeLinecap="round"
                style={{ transition: "stroke-dashoffset 0.3s ease, stroke 0.3s ease" }}
              />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center">
              {downloadProgress.isComplete ? (
                <Check size={18} className="text-emerald-400 stroke-[3]" />
              ) : downloadProgress.isError ? (
                <span className="text-red-400 font-bold text-sm">!</span>
              ) : (
                <span className="text-[10px] font-mono font-bold text-violet-300">
                  {downloadProgress.percent}%
                </span>
              )}
            </div>
          </div>

          {/* Text info & progress bar */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-1.5">
              <p className="text-xs font-bold text-white leading-tight truncate max-w-[180px] sm:max-w-[220px]">
                {downloadProgress.title}
              </p>
              <span className="text-[10px] font-mono font-bold text-zinc-400 shrink-0">
                {downloadProgress.percent}%
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 truncate mt-0.5">
              {downloadProgress.artist || "AeroMusic"}
            </p>

            {/* Horizontal progress bar */}
            <div className="w-full bg-zinc-800 h-1.5 rounded-full overflow-hidden mt-1.5">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  downloadProgress.isError
                    ? "bg-red-500"
                    : downloadProgress.isComplete
                    ? "bg-emerald-500"
                    : "bg-gradient-to-r from-violet-500 to-fuchsia-500"
                }`}
                style={{ width: `${Math.min(100, Math.max(0, downloadProgress.percent))}%` }}
              />
            </div>

            <p className={`text-[10px] font-mono mt-1 truncate ${
              downloadProgress.isError ? "text-red-400 font-semibold" : downloadProgress.isComplete ? "text-emerald-400 font-semibold" : "text-violet-400"
            }`}>
              {downloadProgress.statusText}
            </p>
          </div>

          {/* Cancel / Dismiss button */}
          {!downloadProgress.isComplete && (
            <button
              title="Cancel download"
              onClick={handleCancelDownload}
              className="shrink-0 w-6 h-6 rounded-full bg-zinc-800 hover:bg-rose-600 flex items-center justify-center text-zinc-400 hover:text-white transition-colors cursor-pointer"
            >
              <X size={12} />
            </button>
          )}
        </div>
      )}

      {/* Floating Bulk Download Progress Card — draggable, cancellable */}
      {bulkDownloadProgress && (
        <div
          className="fixed bg-zinc-900/95 backdrop-blur-sm border border-zinc-700 text-zinc-100 px-4 py-3 rounded-2xl shadow-2xl z-[9999] flex items-center gap-3 font-sans min-w-[260px] select-none cursor-grab active:cursor-grabbing"
          style={blobPos ? { left: blobPos.x, top: blobPos.y, bottom: "auto", right: "auto" } : { bottom: "6.5rem", right: "1.5rem" }}
          onMouseDown={(e) => {
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            blobDragRef.current = { startX: e.clientX, startY: e.clientY, origX: rect.left, origY: rect.top };
            const onMove = (me: MouseEvent) => {
              if (!blobDragRef.current) return;
              const dx = me.clientX - blobDragRef.current.startX;
              const dy = me.clientY - blobDragRef.current.startY;
              setBlobPos({ x: blobDragRef.current.origX + dx, y: blobDragRef.current.origY + dy });
            };
            const onUp = () => { blobDragRef.current = null; window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
            window.addEventListener("mousemove", onMove);
            window.addEventListener("mouseup", onUp);
          }}
        >
          {/* Circular progress ring */}
          <div className="relative flex items-center justify-center shrink-0">
            <svg width="38" height="38" viewBox="0 0 38 38" className="-rotate-90">
              <circle cx="19" cy="19" r="15" fill="none" stroke="#3f3f46" strokeWidth="3" />
              <circle cx="19" cy="19" r="15" fill="none" stroke="#8b5cf6" strokeWidth="3"
                strokeDasharray={`${2 * Math.PI * 15}`}
                strokeDashoffset={`${2 * Math.PI * 15 * (1 - bulkDownloadProgress.current / bulkDownloadProgress.total)}`}
                strokeLinecap="round" style={{ transition: "stroke-dashoffset 0.3s ease" }}
              />
            </svg>
            <span className="absolute text-[9px] font-mono font-bold text-violet-400">
              {Math.round((bulkDownloadProgress.current / bulkDownloadProgress.total) * 100)}%
            </span>
          </div>
          {/* Text info */}
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-white leading-tight">Saving Offline</p>
            <p className="text-[10px] text-zinc-400 truncate mt-0.5">{bulkDownloadProgress.playlistName}</p>
            <p className="text-[10px] text-zinc-500 font-mono mt-0.5">
              {bulkDownloadProgress.current} / {bulkDownloadProgress.total} tracks
            </p>
          </div>
          {/* Cancel button */}
          <button
            title="Cancel download"
            onClick={() => { cancelDownloadRef.current = true; setBulkDownloadProgress(null); setBlobPos(null); }}
            className="shrink-0 w-6 h-6 rounded-full bg-zinc-700 hover:bg-rose-600 flex items-center justify-center text-zinc-300 hover:text-white transition-colors"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor">
              <path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
            </svg>
          </button>
        </div>
      )}
      {/* Support Complaint & Two-Way Ticket Communication Modal */}
      {showSupportModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[10000] flex items-center justify-center p-4">
          <div className="bg-[#121216]/95 border border-zinc-800 rounded-2xl w-full max-w-lg p-6 shadow-2xl relative flex flex-col max-h-[85vh]">
            <button
              onClick={() => {
                setShowSupportModal(false);
                setSupportTitle("");
                setSupportDesc("");
                setSupportError("");
              }}
              className="absolute top-4 right-4 text-zinc-400 hover:text-white transition cursor-pointer p-1.5 rounded-lg hover:bg-zinc-800/50"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>

            <div className="mb-4">
              <h2 className="text-xl font-bold font-heading text-white flex items-center gap-2">
                <span>💬</span> AeroMusic Support & Helpdesk
              </h2>
              <p className="text-xs text-zinc-400 mt-1">
                Report bugs, request features, or track replies from administrators.
              </p>
            </div>

            {/* Tab switchers */}
            <div className="flex border-b border-zinc-800/80 mb-4 gap-2">
              <button
                type="button"
                onClick={() => setSupportModalTab("new")}
                className={`pb-2.5 px-3 text-xs font-bold transition flex items-center gap-1.5 border-b-2 cursor-pointer ${
                  supportModalTab === "new"
                    ? "border-violet-500 text-violet-400"
                    : "border-transparent text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <span>✍️</span> New Complaint
              </button>
              <button
                type="button"
                onClick={() => {
                  setSupportModalTab("list");
                  fetchMyTickets();
                }}
                className={`pb-2.5 px-3 text-xs font-bold transition flex items-center gap-1.5 border-b-2 cursor-pointer ${
                  supportModalTab === "list"
                    ? "border-violet-500 text-violet-400"
                    : "border-transparent text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <span>📬</span> My Tickets
                {myTickets.length > 0 && (
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                    myTickets.some(t => !!t.adminReply) ? "bg-violet-500 text-white" : "bg-zinc-800 text-zinc-300"
                  }`}>
                    {myTickets.length}
                  </span>
                )}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto pr-1">
              {supportModalTab === "new" ? (
                supportSuccess ? (
                  <div className="py-8 text-center flex flex-col items-center justify-center">
                    <span className="text-4xl mb-3">✅</span>
                    <p className="text-sm font-bold text-white">Complaint Submitted!</p>
                    <p className="text-xs text-zinc-400 mt-1 mb-4">
                      Your ticket has been sent to our admins. We will respond shortly.
                    </p>
                    <button
                      type="button"
                      onClick={() => setSupportModalTab("list")}
                      className="text-xs font-bold text-violet-400 hover:text-violet-300 underline cursor-pointer"
                    >
                      View My Tickets & Status &rarr;
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleSubmitSupport} className="space-y-4">
                    {supportError && (
                      <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-semibold">
                        {supportError}
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">Title / Issue Type</label>
                      <input
                        type="text"
                        value={supportTitle}
                        onChange={(e) => setSupportTitle(e.target.value)}
                        placeholder="e.g. Playlist import failed, audio lagging"
                        className="w-full bg-zinc-900/60 border border-zinc-800 rounded-lg p-2.5 text-sm text-white focus:outline-none focus:border-violet-500 transition"
                        required
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">Details / Steps to reproduce</label>
                      <textarea
                        value={supportDesc}
                        onChange={(e) => setSupportDesc(e.target.value)}
                        placeholder="Provide details about what went wrong..."
                        rows={4}
                        className="w-full bg-zinc-900/60 border border-zinc-800 rounded-lg p-2.5 text-sm text-white focus:outline-none focus:border-violet-500 transition resize-none"
                        required
                      ></textarea>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmittingSupport}
                      className="w-full bg-violet-600 hover:bg-violet-500 disabled:bg-zinc-800 disabled:text-zinc-500 text-white font-bold py-2.5 rounded-lg text-sm transition cursor-pointer flex items-center justify-center gap-2 shadow-lg shadow-violet-600/20"
                    >
                      {isSubmittingSupport ? (
                        <>
                          <span className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin"></span>
                          <span>Submitting...</span>
                        </>
                      ) : (
                        "Submit Complaint"
                      )}
                    </button>
                  </form>
                )
              ) : (
                /* Ticket List Tab */
                <div className="space-y-3">
                  <div className="flex items-center justify-between pb-2">
                    <span className="text-xs text-zinc-400">
                      Showing {myTickets.length} submitted {myTickets.length === 1 ? "ticket" : "tickets"}
                    </span>
                    <button
                      type="button"
                      onClick={fetchMyTickets}
                      disabled={loadingTickets}
                      className="flex items-center gap-1 text-xs text-violet-400 hover:text-violet-300 font-semibold cursor-pointer"
                    >
                      <RefreshCw size={12} className={loadingTickets ? "animate-spin" : ""} />
                      <span>Refresh</span>
                    </button>
                  </div>

                  {loadingTickets && myTickets.length === 0 ? (
                    <div className="py-12 flex flex-col items-center justify-center text-zinc-500 gap-2">
                      <Loader2 size={24} className="animate-spin text-violet-500" />
                      <span className="text-xs">Fetching support tickets...</span>
                    </div>
                  ) : myTickets.length === 0 ? (
                    <div className="py-12 text-center flex flex-col items-center justify-center">
                      <span className="text-3xl mb-2">📭</span>
                      <p className="text-sm font-bold text-white">No Tickets Found</p>
                      <p className="text-xs text-zinc-400 mt-1 max-w-xs mb-4">
                        You haven't submitted any bug reports or complaints yet.
                      </p>
                      <button
                        type="button"
                        onClick={() => setSupportModalTab("new")}
                        className="px-4 py-2 bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs rounded-lg transition cursor-pointer"
                      >
                        ✍️ Submit a Complaint
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {myTickets.map((ticket) => {
                        const isResolved = ticket.status === "Resolved";
                        const dateStr = ticket.createdAt
                          ? new Date(ticket.createdAt).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit"
                            })
                          : "";
                        const replyDateStr = ticket.repliedAt
                          ? new Date(ticket.repliedAt).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit"
                            })
                          : "";

                        return (
                          <div
                            key={ticket.id}
                            className="bg-zinc-900/70 border border-zinc-800/80 hover:border-zinc-700/80 rounded-xl p-3.5 transition"
                          >
                            <div className="flex items-center justify-between gap-2 mb-1.5">
                              <span className="text-[11px] text-zinc-400 font-mono">{dateStr}</span>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                  isResolved
                                    ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                                    : "bg-amber-500/10 text-amber-400 border-amber-500/30"
                                }`}
                              >
                                {isResolved ? "✓ Resolved" : "⏳ Open"}
                              </span>
                            </div>

                            <h4 className="text-sm font-bold text-white">{ticket.title}</h4>
                            <p className="text-xs text-zinc-300 mt-1 whitespace-pre-wrap leading-relaxed">
                              {ticket.description}
                            </p>

                            {ticket.adminReply ? (
                              <div className="mt-3 p-3 rounded-lg bg-violet-950/30 border border-violet-500/40 text-violet-200">
                                <div className="flex items-center justify-between gap-2 mb-1">
                                  <div className="flex items-center gap-1.5 text-xs font-bold text-violet-300">
                                    <span>🛡️</span>
                                    <span>Admin Response:</span>
                                  </div>
                                  {replyDateStr && (
                                    <span className="text-[10px] text-zinc-400 font-mono">{replyDateStr}</span>
                                  )}
                                </div>
                                <p className="text-xs text-zinc-100 whitespace-pre-wrap leading-relaxed font-medium">
                                  {ticket.adminReply}
                                </p>
                              </div>
                            ) : (
                              <div className="mt-2 text-[11px] text-zinc-500 flex items-center gap-1.5 font-medium">
                                <span>⏳</span>
                                <span>Awaiting admin review. Responses will appear here.</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Android Hardware Back-button Exit Confirmation Toast */}
      {showExitToast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[9999] px-4 py-2 bg-zinc-900/95 backdrop-blur-md border border-zinc-700/70 rounded-full text-xs font-medium text-zinc-200 shadow-2xl animate-fade-in pointer-events-none">
          Press back again to exit
        </div>
      )}
    </div>
  );
}

