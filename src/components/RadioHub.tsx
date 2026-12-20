import { useEffect, useMemo, useState } from "react";
import {
  Radio,
  Sparkles,
  Play,
  Square,
  Heart,
  ThumbsUp,
  ThumbsDown,
  Ban,
  Search,
  RefreshCw,
  Volume2,
  VolumeX,
  Globe,
  SlidersHorizontal,
  Loader2,
  Wifi,
  AlertCircle,
  Maximize2
} from "lucide-react";
import { Track } from "../types";
import { aeroFetch, getPlaceholderUrl } from "../lib/api";

export interface FmStation {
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

interface RadioFeedbackStore {
  dislikedKeys: string[];
  bannedArtists: string[];
  skippedKeys: string[];
  favoriteFmIds: string[];
}

interface RadioHubProps {
  currentTrack: Track | null;
  onTrackSelect: (track: Track, context?: Track[]) => void;
  likedTracks: Track[];
  onToggleLike: (track: Track) => void;
  recentTracks: Track[];
  topArtists: string[];
  topGenres: string[];
  allowExplicit?: boolean;
  // Persistent Live FM state lifted to App.tsx so audio keeps playing across tabs
  activeFm: FmStation | null;
  isFmPlaying: boolean;
  isFmBuffering?: boolean;
  fmError: string | null;
  fmCorsBlockedIds?: string[];
  isWebOnly?: boolean;
  fmVolume: number;
  fmMuted: boolean;
  onSetFmError: (err: string | null) => void;
  onSetFmVolume: (vol: number) => void;
  onToggleFmMute: () => void;
  onPlayFmStation: (station: FmStation) => void;
  onStopFmPlayback: () => void;
  onOpenFmExtended?: () => void;
  onIdentifyFm?: () => void;
  onFmStationsChange?: (stations: FmStation[]) => void;
}

const FEEDBACK_STORAGE_KEY = "aeromusic_radio_feedback_v1";

function loadFeedback(): RadioFeedbackStore {
  try {
    const raw = localStorage.getItem(FEEDBACK_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        dislikedKeys: Array.isArray(parsed.dislikedKeys) ? parsed.dislikedKeys : [],
        bannedArtists: Array.isArray(parsed.bannedArtists) ? parsed.bannedArtists : [],
        skippedKeys: Array.isArray(parsed.skippedKeys) ? parsed.skippedKeys : [],
        favoriteFmIds: Array.isArray(parsed.favoriteFmIds) ? parsed.favoriteFmIds : []
      };
    }
  } catch {}
  return { dislikedKeys: [], bannedArtists: [], skippedKeys: [], favoriteFmIds: [] };
}

function trackKey(title?: string, artist?: string): string {
  return `${String(title || "").toLowerCase().trim()}::${String(artist || "").toLowerCase().trim()}`;
}

export default function RadioHub({
  currentTrack,
  onTrackSelect,
  likedTracks,
  onToggleLike,
  recentTracks,
  topArtists,
  topGenres,
  allowExplicit = true,
  activeFm,
  isFmPlaying,
  isFmBuffering = false,
  fmError,
  fmCorsBlockedIds = [],
  isWebOnly = false,
  fmVolume,
  fmMuted,
  onSetFmError,
  onSetFmVolume,
  onToggleFmMute,
  onPlayFmStation,
  onStopFmPlayback,
  onOpenFmExtended,
  onIdentifyFm,
  onFmStationsChange
}: RadioHubProps) {
  // Two strictly separate sections: Live FM Radio vs. Personalized Algorithmic Radio
  const [section, setSection] = useState<"fm" | "personalized">("fm");

  // Shared radio feedback store
  const [feedback, setFeedback] = useState<RadioFeedbackStore>(loadFeedback);
  useEffect(() => {
    try {
      localStorage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(feedback));
    } catch {}
  }, [feedback]);

  // ── SECTION 1: LIVE FM RADIO STATE ─────────────────────────────────────────
  const [fmStations, setFmStations] = useState<FmStation[]>([]);
  const [fmCounts, setFmCounts] = useState<{ total: number; tamilRadios: number; radioBrowser: number } | null>(null);
  const [fmRenderLimit, setFmRenderLimit] = useState(90);
  const [fmLoading, setFmLoading] = useState(false);
  const [fmQuery, setFmQuery] = useState("");
  const [fmLanguage, setFmLanguage] = useState("tamil");
  const [fmSource, setFmSource] = useState<"all" | "tamilradios" | "radiobrowser">("all");
  const [fmFavoritesOnly, setFmFavoritesOnly] = useState(false);

  const fetchFmStations = async (lang = fmLanguage, q = fmQuery, src = fmSource) => {
    setFmLoading(true);
    setFmRenderLimit(90);
    onSetFmError(null);
    try {
      const qs = new URLSearchParams({
        language: lang,
        q,
        source: src,
        limit: "2000"
      });
      const res = await aeroFetch(`/api/radio/fm?${qs.toString()}`, { timeout: 45000 });
      const data = await res.json();
      if (data?.success && Array.isArray(data.stations)) {
        setFmStations(data.stations);
        setFmCounts(data.counts || null);
      } else {
        setFmStations([]);
        setFmCounts(null);
      }
    } catch (err: any) {
      onSetFmError("Could not reach the FM directory right now.");
    } finally {
      setFmLoading(false);
    }
  };

  useEffect(() => {
    fetchFmStations(fmLanguage, fmQuery, fmSource);
  }, [fmLanguage, fmSource]);

  const stopFmPlayback = onStopFmPlayback;
  const playFmStation = onPlayFmStation;

  const toggleFavoriteFm = (stationId: string) => {
    setFeedback((prev) => {
      const exists = prev.favoriteFmIds.includes(stationId);
      return {
        ...prev,
        favoriteFmIds: exists
          ? prev.favoriteFmIds.filter((id) => id !== stationId)
          : [stationId, ...prev.favoriteFmIds]
      };
    });
  };

  const supportsNativeHls = useMemo(() => {
    if (typeof document === "undefined") return false;
    const probe = document.createElement("audio");
    return (
      probe.canPlayType("application/vnd.apple.mpegurl") !== "" ||
      probe.canPlayType("application/x-mpegURL") !== ""
    );
  }, []);

  const blockedIdSet = useMemo(() => new Set(fmCorsBlockedIds), [fmCorsBlockedIds]);

  const isStationCorsBlockedOnWeb = (s: FmStation) =>
    isWebOnly && !supportsNativeHls && s.isHls && (Boolean(s.corsBlocked) || blockedIdSet.has(s.id));

  const visibleFmStations = useMemo(() => {
    let list = fmStations;
    if (isWebOnly && !supportsNativeHls) {
      list = list.filter((s) => !(s.isHls && (s.corsBlocked || blockedIdSet.has(s.id))));
    }
    if (!fmFavoritesOnly) return list;
    return list.filter((s) => feedback.favoriteFmIds.includes(s.id));
  }, [fmStations, fmFavoritesOnly, feedback.favoriteFmIds, isWebOnly, supportsNativeHls, blockedIdSet]);

  const nextAlternativeStation = useMemo(() => {
    if (visibleFmStations.length === 0) return null;
    const currentIdx = activeFm ? visibleFmStations.findIndex((s) => s.id === activeFm.id) : -1;
    // Prefer a non-HLS or unblocked station starting right after the active one
    for (let offset = 1; offset <= visibleFmStations.length; offset++) {
      const candidate = visibleFmStations[(currentIdx + offset) % visibleFmStations.length];
      if (candidate && candidate.id !== activeFm?.id && !isStationCorsBlockedOnWeb(candidate)) {
        return candidate;
      }
    }
    return null;
  }, [visibleFmStations, activeFm, isWebOnly, supportsNativeHls, blockedIdSet]);

  useEffect(() => {
    onFmStationsChange?.(visibleFmStations);
  }, [visibleFmStations, onFmStationsChange]);

  const handleTryAnotherStation = () => {
    if (nextAlternativeStation) {
      onSetFmError(null);
      playFmStation(nextAlternativeStation);
    }
  };

  // ── SECTION 2: PERSONALIZED ALGORITHMIC RADIO STATE ──────────────────────
  const [seedInput, setSeedInput] = useState("");
  const [seedType, setSeedType] = useState<"personal" | "artist" | "track" | "mood">("personal");
  const [variety, setVariety] = useState<"familiar" | "balanced" | "discovery">("balanced");
  const [radioTracks, setRadioTracks] = useState<Track[]>([]);
  const [stationLabel, setStationLabel] = useState("Personal Taste Radio");
  const [radioLoading, setRadioLoading] = useState(false);

  const generatePersonalizedRadio = async (opts?: {
    type?: "personal" | "artist" | "track" | "mood";
    artist?: string;
    query?: string;
    track?: Track | null;
    varietyOverride?: "familiar" | "balanced" | "discovery";
    excludeCurrentQueue?: boolean;
  }) => {
    const nextType = opts?.type ?? seedType;
    const nextVariety = opts?.varietyOverride ?? variety;
    setSeedType(nextType);
    if (opts?.varietyOverride) setVariety(opts.varietyOverride);

    setRadioLoading(true);
    try {
      const res = await aeroFetch("/api/radio/personalized", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        timeout: 30000,
        body: JSON.stringify({
          seedType: nextType,
          seedTrack: opts?.track ?? (nextType === "track" ? currentTrack : undefined),
          seedArtist: opts?.artist ?? (nextType === "artist" ? seedInput : undefined),
          seedQuery: opts?.query ?? (nextType === "mood" ? seedInput : undefined),
          variety: nextVariety,
          likedTracks: likedTracks.slice(0, 40),
          recentTracks: recentTracks.slice(0, 20),
          topArtists,
          topGenres,
          dislikedKeys: feedback.dislikedKeys,
          bannedArtists: feedback.bannedArtists,
          skippedKeys: feedback.skippedKeys,
          excludeIds: opts?.excludeCurrentQueue ? radioTracks.map((t) => t.id) : [],
          allowExplicit,
          limit: 25
        })
      });
      const data = await res.json();
      if (data?.success && Array.isArray(data.tracks)) {
        setRadioTracks(data.tracks);
        if (data.seedLabel) setStationLabel(data.seedLabel);
      }
    } catch (err) {
      console.error("Failed to generate personalized radio:", err);
    } finally {
      setRadioLoading(false);
    }
  };

  useEffect(() => {
    if (section === "personalized" && radioTracks.length === 0) {
      generatePersonalizedRadio({ type: "personal" });
    }
  }, [section]);

  const handleThumbsDownTrack = (track: Track) => {
    const key = trackKey(track.title, track.artist);
    setFeedback((prev) => ({
      ...prev,
      dislikedKeys: prev.dislikedKeys.includes(key) ? prev.dislikedKeys : [...prev.dislikedKeys, key]
    }));
    const updated = radioTracks.filter((t) => t.id !== track.id);
    setRadioTracks(updated);
    if (currentTrack?.id === track.id && updated.length > 0) {
      onTrackSelect(updated[0], updated);
    }
  };

  const handleBanArtist = (artistName: string) => {
    const primary = artistName.split(/[,&]|feat\.|ft\./i)[0].trim().toLowerCase();
    if (!primary) return;
    setFeedback((prev) => ({
      ...prev,
      bannedArtists: prev.bannedArtists.includes(primary) ? prev.bannedArtists : [...prev.bannedArtists, primary]
    }));
    setRadioTracks((prev) =>
      prev.filter((t) => !t.artist.toLowerCase().includes(primary))
    );
  };

  const isTrackLiked = (track: Track) =>
    likedTracks.some((l) => l.id === track.id || trackKey(l.title, l.artist) === trackKey(track.title, track.artist));

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-y-auto custom-scrollbar gap-5 p-4 sm:p-6 pb-28">

      {/* Header + Separate Section Switcher */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-zinc-900/60 border border-zinc-800/80 rounded-2xl p-4 sm:p-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-violet-500/20 border border-violet-500/30 flex items-center justify-center text-violet-300">
              <Radio size={18} />
            </div>
            <div>
              <h2 className="text-xl font-extrabold text-white tracking-tight">AeroMusic Radio</h2>
              <p className="text-xs text-zinc-400">
                Two dedicated experiences: Live Global FM &amp; Personalized Seed Radio
              </p>
            </div>
          </div>
        </div>

        {/* Strict Two-Section Toggle */}
        <div className="inline-flex bg-zinc-950/90 p-1 rounded-xl border border-zinc-800/90 self-start md:self-auto">
          <button
            onClick={() => setSection("fm")}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              section === "fm"
                ? "bg-violet-600 text-white shadow-md shadow-violet-600/25"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            <Globe size={15} />
            <span>Live FM Radio</span>
          </button>
          <button
            onClick={() => setSection("personalized")}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              section === "personalized"
                ? "bg-violet-600 text-white shadow-md shadow-violet-600/25"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            <Sparkles size={15} />
            <span>Personalized Radio</span>
          </button>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* SECTION 1: LIVE FM RADIO                                               */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {section === "fm" && (
        <div className="flex flex-col gap-4">
          {/* Active Live FM Tuner Bar */}
          {activeFm && (
            <div className="bg-gradient-to-r from-violet-950/70 via-zinc-900 to-zinc-900 border border-violet-500/40 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg">
              <button
                type="button"
                onClick={() => onOpenFmExtended?.()}
                className="flex items-center gap-3.5 min-w-0 text-left cursor-pointer group"
                title="Open extended FM player"
              >
                <div className="relative shrink-0">
                  <img
                    src={activeFm.logo || getPlaceholderUrl(activeFm.name)}
                    alt={activeFm.name}
                    className={`w-12 h-12 rounded-xl object-cover bg-zinc-800 border transition ${
                      isFmBuffering ? "border-violet-400/60 brightness-75" : "border-zinc-700 group-hover:border-violet-400/50"
                    }`}
                    onError={(e) => { (e.currentTarget as HTMLImageElement).src = getPlaceholderUrl(activeFm.name); }}
                  />
                  {isFmBuffering && (
                    <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-zinc-950/45">
                      <Loader2 size={18} className="animate-spin text-violet-300" />
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                      isFmBuffering
                        ? "bg-violet-500/25 text-violet-200 border border-violet-400/40"
                        : isFmPlaying
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                        : "bg-zinc-800 text-zinc-400"
                    }`}>
                      {isFmBuffering ? <Loader2 size={10} className="animate-spin" /> : <Wifi size={10} />}
                      {isFmBuffering ? "BUFFERING..." : isFmPlaying ? "LIVE" : "READY"}
                    </span>
                    <span className="text-[11px] text-zinc-400 truncate">
                      {activeFm.country} • {activeFm.codec} {activeFm.bitrate}kbps
                    </span>
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-white group-hover:text-violet-200 transition truncate mt-0.5">
                    {activeFm.name}
                  </h3>
                </div>
              </button>

              <div className="flex items-center gap-2.5 shrink-0">
                <div className="flex items-center gap-2 bg-zinc-950/70 px-2.5 py-1.5 rounded-xl border border-zinc-800">
                  <button
                    onClick={onToggleFmMute}
                    className="text-zinc-300 hover:text-white cursor-pointer"
                    title={fmMuted ? "Unmute" : "Mute"}
                  >
                    {fmMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={fmMuted ? 0 : fmVolume}
                    onChange={(e) => {
                      if (fmMuted) onToggleFmMute();
                      onSetFmVolume(parseFloat(e.target.value));
                    }}
                    className="w-20 accent-violet-500 cursor-pointer"
                  />
                </div>

                {onIdentifyFm && (
                  <button
                    onClick={onIdentifyFm}
                    className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-violet-500/15 border border-violet-400/35 text-violet-200 hover:bg-violet-500/25 text-[11px] font-bold transition cursor-pointer"
                    title="Identify the currently playing song in AeroMusic"
                  >
                    <Sparkles size={13} />
                    <span className="hidden md:inline">Identify</span>
                  </button>
                )}

                {onOpenFmExtended && (
                  <button
                    onClick={onOpenFmExtended}
                    className="p-2 rounded-xl bg-zinc-950/70 border border-zinc-800 text-zinc-300 hover:text-white hover:border-violet-500/40 transition cursor-pointer"
                    title="Expand FM player"
                  >
                    <Maximize2 size={15} />
                  </button>
                )}

                <button
                  onClick={() => (isFmPlaying || isFmBuffering ? stopFmPlayback() : playFmStation(activeFm))}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                    isFmBuffering
                      ? "bg-violet-500/25 text-violet-200 border border-violet-400/40 hover:bg-violet-500/35"
                      : isFmPlaying
                      ? "bg-rose-500/20 text-rose-300 border border-rose-500/40 hover:bg-rose-500/30"
                      : "bg-violet-600 text-white hover:bg-violet-500"
                  }`}
                >
                  {isFmBuffering ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : isFmPlaying ? (
                    <Square size={14} />
                  ) : (
                    <Play size={14} />
                  )}
                  <span>{isFmBuffering ? "Loading..." : isFmPlaying ? "Stop" : "Play"}</span>
                </button>
              </div>
            </div>
          )}

          {fmError && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-amber-500/10 border border-amber-500/30 text-amber-200 px-4 py-3 rounded-xl text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <AlertCircle size={16} className="shrink-0 text-amber-400" />
                <span>{fmError}</span>
              </div>
              {nextAlternativeStation && (
                <button
                  onClick={handleTryAnotherStation}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-100 font-bold text-xs transition cursor-pointer shrink-0"
                >
                  <RefreshCw size={13} />
                  <span>Try another station</span>
                </button>
              )}
            </div>
          )}

          {/* Search & Filter Controls */}
          <div className="flex flex-col lg:flex-row gap-3 bg-zinc-900/50 border border-zinc-800/70 rounded-2xl p-3.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                fetchFmStations(fmLanguage, fmQuery, fmSource);
              }}
              className="flex-1 flex items-center gap-2 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2"
            >
              <Search size={16} className="text-zinc-500 shrink-0" />
              <input
                type="text"
                value={fmQuery}
                onChange={(e) => setFmQuery(e.target.value)}
                placeholder="Search FM stations (e.g. Mirchi, Suryan, BBC, Ilayaraja)..."
                className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
              />
              <button
                type="submit"
                className="px-3 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white cursor-pointer"
              >
                Search
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: "tamil", label: "Tamil" },
                { id: "hindi", label: "Hindi" },
                { id: "english", label: "English" },
                { id: "telugu", label: "Telugu" },
                { id: "malayalam", label: "Malayalam" },
                { id: "all", label: "Global All" }
              ].map((lang) => (
                <button
                  key={lang.id}
                  onClick={() => setFmLanguage(lang.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    fmLanguage === lang.id
                      ? "bg-violet-600 text-white"
                      : "bg-zinc-800/70 text-zinc-300 hover:bg-zinc-800"
                  }`}
                >
                  {lang.label}
                </button>
              ))}

              <select
                value={fmSource}
                onChange={(e) => setFmSource(e.target.value as any)}
                className="bg-zinc-950 border border-zinc-800 text-zinc-300 text-xs font-semibold rounded-lg px-2.5 py-1.5 focus:outline-none cursor-pointer"
              >
                <option value="all">All Sources</option>
                <option value="tamilradios">TamilRadios Directory</option>
                <option value="radiobrowser">Radio Browser Global</option>
              </select>

              <button
                onClick={() => setFmFavoritesOnly((v) => !v)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                  fmFavoritesOnly
                    ? "bg-rose-500/20 border-rose-500/40 text-rose-300"
                    : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                }`}
              >
                <Heart size={13} className={fmFavoritesOnly ? "fill-rose-400 text-rose-400" : ""} />
                <span>Favorites ({feedback.favoriteFmIds.length})</span>
              </button>
            </div>
          </div>

          {/* Station Grid */}
          {fmLoading ? (
            <div className="flex items-center justify-center py-16 text-zinc-400 gap-2.5">
              <Loader2 size={20} className="animate-spin text-violet-400" />
              <span className="text-sm font-medium">Loading full live FM directory...</span>
            </div>
          ) : visibleFmStations.length === 0 ? (
            <div className="text-center py-14 bg-zinc-900/30 border border-zinc-800/60 rounded-2xl text-zinc-400 text-sm">
              No FM stations matched this filter. Try switching language or clearing your search.
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {/* Station Count Summary */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-zinc-400">
                <span>
                  Showing <strong className="text-zinc-200">{Math.min(fmRenderLimit, visibleFmStations.length)}</strong> of{" "}
                  <strong className="text-zinc-200">{visibleFmStations.length}</strong> stations
                  {fmCounts && (
                    <span className="text-zinc-500">
                      {" "}({fmCounts.tamilRadios} TamilRadios • {fmCounts.radioBrowser} RadioBrowser)
                    </span>
                  )}
                </span>
                {fmRenderLimit < visibleFmStations.length && (
                  <button
                    onClick={() => setFmRenderLimit(visibleFmStations.length)}
                    className="text-violet-400 hover:text-violet-300 font-semibold cursor-pointer"
                  >
                    Show all ({visibleFmStations.length})
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {visibleFmStations.slice(0, fmRenderLimit).map((station) => {
                const isActive = activeFm?.id === station.id && isFmPlaying;
                const isLoadingThis = activeFm?.id === station.id && isFmBuffering;
                const isFav = feedback.favoriteFmIds.includes(station.id);
                return (
                  <div
                    key={station.id}
                    className={`group flex items-center gap-3 p-3 rounded-xl border transition-all ${
                      isActive || isLoadingThis
                        ? "bg-violet-950/40 border-violet-500/60 shadow-md shadow-violet-500/10"
                        : "bg-zinc-900/60 border-zinc-800/70 hover:bg-zinc-800/70 hover:border-zinc-700"
                    }`}
                  >
                    <img
                      src={station.logo || getPlaceholderUrl(station.name)}
                      alt={station.name}
                      className="w-12 h-12 rounded-lg object-cover bg-zinc-800 shrink-0"
                      onError={(e) => { (e.currentTarget as HTMLImageElement).src = getPlaceholderUrl(station.name); }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <h4 className="text-sm font-bold text-white truncate">{station.name}</h4>
                      </div>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {station.country} • {station.genre}
                      </p>
                      <div className="flex items-center gap-1.5 mt-1">
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300">
                          {station.source === "tamilradios" ? "TamilRadios" : "RadioBrowser"}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-800/80 text-zinc-400">
                          {station.codec}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => toggleFavoriteFm(station.id)}
                        className="p-2 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-zinc-800/80 cursor-pointer"
                        title={isFav ? "Remove favorite" : "Favorite station"}
                      >
                        <Heart size={15} className={isFav ? "fill-rose-400 text-rose-400" : ""} />
                      </button>
                      <button
                        onClick={() => playFmStation(station)}
                        className={`p-2.5 rounded-xl transition cursor-pointer ${
                          isLoadingThis
                            ? "bg-violet-500/80 text-white hover:bg-violet-400"
                            : isActive
                            ? "bg-rose-500 text-white hover:bg-rose-400"
                            : "bg-violet-600 text-white hover:bg-violet-500"
                        }`}
                        title={isLoadingThis ? "Loading stream..." : isActive ? "Stop station" : "Tune in"}
                      >
                        {isLoadingThis ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : isActive ? (
                          <Square size={14} />
                        ) : (
                          <Play size={14} />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
              </div>

              {fmRenderLimit < visibleFmStations.length && (
                <div className="flex items-center justify-center gap-3 pt-2">
                  <button
                    onClick={() => setFmRenderLimit((prev) => prev + 120)}
                    className="px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white transition cursor-pointer"
                  >
                    Load more (+{Math.min(120, visibleFmStations.length - fmRenderLimit)})
                  </button>
                  <button
                    onClick={() => setFmRenderLimit(visibleFmStations.length)}
                    className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 transition cursor-pointer"
                  >
                    Show all ({visibleFmStations.length})
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* SECTION 2: PERSONALIZED RADIO (Spotify + Jango Style)                  */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {section === "personalized" && (
        <div className="flex flex-col gap-4">
          {/* Station Seeder & Jango-style Variety Dial */}
          <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-2xl p-4 flex flex-col gap-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!seedInput.trim()) return;
                  generatePersonalizedRadio({ type: "artist", artist: seedInput.trim() });
                }}
                className="flex-1 flex items-center gap-2 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2"
              >
                <Search size={16} className="text-zinc-500 shrink-0" />
                <input
                  type="text"
                  value={seedInput}
                  onChange={(e) => setSeedInput(e.target.value)}
                  placeholder="Seed a station by Artist or Vibe (e.g. A.R. Rahman, Anirudh, Weeknd, Lofi)..."
                  className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white cursor-pointer shrink-0"
                >
                  Start Station
                </button>
              </form>

              {/* Variety Dial */}
              <div className="flex items-center gap-2 bg-zinc-950/80 border border-zinc-800 rounded-xl px-3 py-1.5 self-start lg:self-auto">
                <SlidersHorizontal size={14} className="text-violet-400 shrink-0" />
                <span className="text-xs font-semibold text-zinc-400 mr-1">Variety:</span>
                {(["familiar", "balanced", "discovery"] as const).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => generatePersonalizedRadio({ varietyOverride: mode })}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold capitalize transition cursor-pointer ${
                      variety === mode
                        ? "bg-violet-600 text-white"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Station Seeds */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => generatePersonalizedRadio({ type: "personal" })}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                  seedType === "personal"
                    ? "bg-violet-600/20 border-violet-500/50 text-violet-200"
                    : "bg-zinc-950/70 border-zinc-800 text-zinc-300 hover:text-white"
                }`}
              >
                For You Radio
              </button>

              {currentTrack && (
                <button
                  onClick={() => generatePersonalizedRadio({ type: "track", track: currentTrack })}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-950/70 border border-zinc-800 text-zinc-300 hover:text-white hover:border-violet-500/40 transition cursor-pointer truncate max-w-[230px]"
                >
                  Seed: {currentTrack.title}
                </button>
              )}

              {["Tamil Melodies", "Late Night Chill", "Workout Energy", "90s Retro", "Indie Discovery"].map((mood) => (
                <button
                  key={mood}
                  onClick={() => {
                    setSeedInput(mood);
                    generatePersonalizedRadio({ type: "mood", query: mood });
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-800/70 text-zinc-300 hover:bg-zinc-800 hover:text-white transition cursor-pointer"
                >
                  {mood}
                </button>
              ))}
            </div>
          </div>

          {/* Active Station Header & Play/Spin Controls */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-zinc-900/40 border border-zinc-800/70 rounded-2xl px-4 py-3">
            <div>
              <span className="text-[10px] font-mono uppercase tracking-wider text-violet-400 font-bold">
                Personalized Station • {variety}
              </span>
              <h3 className="text-base font-extrabold text-white">{stationLabel}</h3>
            </div>
            <div className="flex items-center gap-2">
              {radioTracks.length > 0 && (
                <button
                  onClick={() => onTrackSelect(radioTracks[0], radioTracks)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white cursor-pointer"
                >
                  <Play size={14} />
                  <span>Play Station</span>
                </button>
              )}
              <button
                onClick={() => generatePersonalizedRadio({ excludeCurrentQueue: true })}
                disabled={radioLoading}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-zinc-200 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw size={14} className={radioLoading ? "animate-spin" : ""} />
                <span>Spin Fresh</span>
              </button>
            </div>
          </div>

          {/* Personalized Track Queue with Thumbs Up / Thumbs Down / Ban Artist */}
          {radioLoading ? (
            <div className="flex items-center justify-center py-16 text-zinc-400 gap-2.5">
              <Loader2 size={20} className="animate-spin text-violet-400" />
              <span className="text-sm font-medium">Tuning your personalized station...</span>
            </div>
          ) : radioTracks.length === 0 ? (
            <div className="text-center py-14 bg-zinc-900/30 border border-zinc-800/60 rounded-2xl text-zinc-400 text-sm">
              No tracks generated yet. Try another artist, mood, or click Spin Fresh.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {radioTracks.map((track, idx) => {
                const isNowPlaying = currentTrack?.id === track.id;
                const liked = isTrackLiked(track);
                return (
                  <div
                    key={`${track.id}-${idx}`}
                    className={`flex items-center gap-3 p-2.5 rounded-xl border transition ${
                      isNowPlaying
                        ? "bg-violet-950/40 border-violet-500/50"
                        : "bg-zinc-900/50 border-zinc-800/60 hover:bg-zinc-800/60"
                    }`}
                  >
                    <button
                      onClick={() => onTrackSelect(track, radioTracks)}
                      className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0 group cursor-pointer bg-zinc-800"
                    >
                      <img
                        src={track.thumbnail || getPlaceholderUrl(track.title)}
                        alt={track.title}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                        <Play size={16} className="text-white fill-white" />
                      </div>
                    </button>

                    <div
                      onClick={() => onTrackSelect(track, radioTracks)}
                      className="min-w-0 flex-1 cursor-pointer"
                    >
                      <p className={`text-sm font-bold truncate ${isNowPlaying ? "text-violet-300" : "text-white"}`}>
                        {track.title}
                      </p>
                      <p className="text-xs text-zinc-400 truncate">
                        {track.artist} {track.duration ? `• ${track.duration}` : ""}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => onToggleLike(track)}
                        className={`p-2 rounded-lg transition cursor-pointer ${
                          liked ? "text-emerald-400 bg-emerald-500/15" : "text-zinc-400 hover:text-emerald-400 hover:bg-zinc-800"
                        }`}
                        title="Thumbs Up (Play more like this)"
                      >
                        <ThumbsUp size={15} />
                      </button>
                      <button
                        onClick={() => handleThumbsDownTrack(track)}
                        className="p-2 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-zinc-800 transition cursor-pointer"
                        title="Thumbs Down (Remove & avoid)"
                      >
                        <ThumbsDown size={15} />
                      </button>
                      <button
                        onClick={() => handleBanArtist(track.artist)}
                        className="p-2 rounded-lg text-zinc-500 hover:text-amber-400 hover:bg-zinc-800 transition cursor-pointer"
                        title={`Ban ${track.artist} from Radio`}
                      >
                        <Ban size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
