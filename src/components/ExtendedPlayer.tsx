import React, { useState, useEffect, useMemo, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Play, Pause, SkipBack, SkipForward, Minimize2, Shuffle, Repeat, Heart, Check, Download, Volume2, VolumeX, Music, Languages, Loader2, ListMusic, ListPlus, ListChecks, Sparkles, Tv, ChevronDown, Share2, Moon, Gauge, Car, Disc3 } from "lucide-react";
import { Track } from "../types";
import { aeroFetch, getHighResArtwork } from "../lib/api";
import { translateLyricsClientFallback } from "../lib/lyricsTranslate";
import { getCachedLyrics, setCachedLyrics } from "../lib/lyricsCache";
import { extractDominantColor } from "../lib/dominantColor";
import ExplicitBadge from "./ExplicitBadge";
import ArtistLinks from "./ArtistLinks";

interface ExtendedPlayerProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  volume: number;
  progress: number;
  duration: number;
  shuffle: boolean;
  repeat: boolean;
  likedTracks: Track[];
  downloadedTracks: Track[];
  onPlayPauseToggle: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onVolumeChange: (vol: number) => void;
  onSeek: (secs: number) => void;
  onToggleShuffle: () => void;
  onToggleRepeat: () => void;
  onToggleLike: (track: Track) => void;
  onDownloadTrack: (track: Track) => void;
  onClose: () => void;
  onArtistClick?: (artistName: string) => void;
  activeVideoIdOverride?: string | null;
  showVideo?: boolean;
  onToggleMv?: (enabled: boolean) => Promise<void>;
  downloadingTrackId?: string | null;
  downloadPercent?: number | null;
  onShareTrack?: (track: Track) => void;
  onAddToPlaylist?: (track: Track) => void;
  isInAnyPlaylist?: boolean;
  sleepRemainingSec?: number;
  sleepAtEndOfTrack?: boolean;
  onSetSleepTimer?: (mode: "off" | "end" | number) => void;
  playbackRate?: number;
  onPlaybackRateChange?: (rate: number) => void;
  onOpenCarMode?: () => void;
  onSwitchVersion?: (variant: string) => void;
}

export default function ExtendedPlayer({
  currentTrack,
  isPlaying,
  volume,
  progress,
  duration,
  shuffle,
  repeat,
  likedTracks,
  downloadedTracks,
  onPlayPauseToggle,
  onNext,
  onPrevious,
  onVolumeChange,
  onSeek,
  onToggleShuffle,
  onToggleRepeat,
  onToggleLike,
  onDownloadTrack,
  onClose,
  onArtistClick,
  activeVideoIdOverride,
  showVideo,
  onToggleMv,
  downloadingTrackId,
  downloadPercent,
  onShareTrack,
  onAddToPlaylist,
  isInAnyPlaylist = false,
  sleepRemainingSec = 0,
  sleepAtEndOfTrack = false,
  onSetSleepTimer,
  playbackRate = 1.0,
  onPlaybackRateChange,
  onOpenCarMode,
  onSwitchVersion,
}: ExtendedPlayerProps) {
  const [mobileView, setMobileView] = useState<"artwork" | "lyrics">("artwork");
  const [artworkSrc, setArtworkSrc] = useState<string>("");
  const [ambientRgb, setAmbientRgb] = useState<string | null>(null);
  const [loadingMv, setLoadingMv] = useState(false);
  const [showSleepMenu, setShowSleepMenu] = useState(false);
  const [showAudioLab, setShowAudioLab] = useState(false);
  const [showVersionMenu, setShowVersionMenu] = useState(false);
  const sleepActive = sleepAtEndOfTrack || sleepRemainingSec > 0;
  const sleepLabel = sleepAtEndOfTrack ? "End" : sleepRemainingSec > 0 ? `${Math.ceil(sleepRemainingSec / 60)}m` : "";

  useEffect(() => {
    const hiRes = getHighResArtwork(currentTrack?.thumbnail);
    setArtworkSrc(hiRes);
    let alive = true;
    extractDominantColor(hiRes || currentTrack?.thumbnail).then((rgb) => {
      if (alive) setAmbientRgb(rgb);
    });
    return () => { alive = false; };
  }, [currentTrack?.thumbnail]);
  const [lyrics, setLyrics] = useState("");
  const [translation, setTranslation] = useState("");
  const [lang, setLang] = useState(""); // empty means original
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [lyricsTab, setLyricsTab] = useState<"original" | "translation">("original");

  const lyricsContainerRef = useRef<HTMLDivElement>(null);
  const [syncOffset, setSyncOffset] = useState<number>(0);

  // Load saved offset for the track when currentTrack changes
  useEffect(() => {
    if (currentTrack) {
      const saved = localStorage.getItem(`aero-sync-offset-${currentTrack.id}`);
      if (saved) {
        setSyncOffset(parseFloat(saved));
      } else {
        setSyncOffset(0);
      }
    } else {
      setSyncOffset(0);
    }
  }, [currentTrack]);

  // Allow pressing Escape on desktop to minimize/exit ExtendedPlayer
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const handleOffsetChange = (newOffset: number) => {
    setSyncOffset(newOffset);
    if (currentTrack) {
      localStorage.setItem(`aero-sync-offset-${currentTrack.id}`, String(newOffset));
    }
  };

  // Equalizer frequencies simulation
  const [eqBars, setEqBars] = useState<number[]>(Array(18).fill(20));

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isPlaying) {
      interval = setInterval(() => {
        setEqBars(Array(18).fill(0).map(() => Math.floor(Math.random() * 80) + 15));
      }, 120);
    } else {
      setEqBars(Array(18).fill(12));
    }
    return () => clearInterval(interval);
  }, [isPlaying]);

  // Fetch lyrics automatically when track loads
  const fetchLyrics = async (targetLang = "") => {
    if (!currentTrack) return;
    setLoadingLyrics(true);
    setErrorMsg("");
    try {
      const response = await aeroFetch("/api/lyrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: currentTrack.title,
          artist: currentTrack.artist,
          videoId: currentTrack.id,
          duration: duration || currentTrack.duration,
          translateTo: targetLang || undefined,
        }),
      });
      const data = await response.json();

      if (data.success) {
        if (targetLang) {
          const sourceLyrics = data.lyrics || lyrics;
          let finalTrans = data.translation || "";
          if (!finalTrans && sourceLyrics) {
            finalTrans = (await translateLyricsClientFallback(sourceLyrics, targetLang)) || "";
          }
          if (data.lyrics && !lyrics) setLyrics(data.lyrics);
          setTranslation(finalTrans);
          setLang(targetLang);
          setLyricsTab("translation");
          if (finalTrans) setCachedLyrics(currentTrack.id, targetLang, sourceLyrics, finalTrans);
        } else {
          setLyrics(data.lyrics || "");
          setTranslation("");
          setLang("");
          setLyricsTab("original");
          if (data.lyrics) setCachedLyrics(currentTrack.id, "", data.lyrics);
        }
      } else {
        throw new Error(data.error || "Failed to load lyrics");
      }
    } catch (err: any) {
      console.warn("Error fetching lyrics:", err);
      const cached = getCachedLyrics(currentTrack.id, targetLang);
      if (cached) {
        if (targetLang) {
          if (cached.lyrics && !lyrics) setLyrics(cached.lyrics);
          setTranslation(cached.translation || cached.lyrics);
          setLang(targetLang);
          setLyricsTab("translation");
        } else {
          setLyrics(cached.lyrics);
          setTranslation("");
          setLang("");
          setLyricsTab("original");
        }
        setErrorMsg("Showing saved offline lyrics.");
      } else if (!targetLang) {
        setLyrics(`[Instrumental / Neural Static]\n\nHumming the melody of "${currentTrack.title}"...\nClose your eyes and vibe with the soundwaves!`);
      } else {
        setErrorMsg("Failed to generate translation. Try another language!");
      }
    } finally {
      setLoadingLyrics(false);
    }
  };

  useEffect(() => {
    if (currentTrack) {
      fetchLyrics("");
    } else {
      setLyrics("");
      setTranslation("");
    }
  }, [currentTrack]);

  // Formatter
  const formatTime = (seconds: number) => {
    if (isNaN(seconds) || seconds === Infinity) return "0:00";
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  };

  const percentProgress = duration > 0 ? (progress / duration) * 100 : 0;
  const isLiked = currentTrack ? likedTracks.some((t) => t.id === currentTrack.id) : false;
  const isDownloaded = currentTrack ? downloadedTracks.some((t) => t.id === currentTrack.id) : false;

  // Sync / parsed lyrics lines
  const parsedLines = useMemo(() => {
    if (!lyrics) return [];
    const lines = lyrics.split("\n");
    
    // Check if the lyrics contain any LRC timestamps
    const hasTimestamps = lines.some(line => line.trim().match(/^\[\d{2,}:\d{2}([\.:]\d{2,3})?\]/));
    
    if (hasTimestamps) {
      const result: any[] = [];
      let count = 0;
      
      const timestampedLines = lines.map((line, idx) => {
        const trimmed = line.trim();
        const match = trimmed.match(/^\[(\d{2,}):(\d{2})([\.:](\d{2,3}))?\](.*)/);
        if (match) {
          const mins = parseInt(match[1], 10);
          const secs = parseInt(match[2], 10);
          const ms = match[4] ? parseInt(match[4], 10) : 0;
          const startTime = mins * 60 + secs + (ms / (match[4] ? (match[4].length === 3 ? 1000 : 100) : 1)) + syncOffset;
          const text = match[5].trim();
          return { id: idx, text, startTime, isHeader: false };
        } else {
          const isHeader = trimmed.startsWith("[") && trimmed.endsWith("]");
          return { id: idx, text: line, startTime: -1, isHeader };
        }
      });

      const playingLines = timestampedLines.filter(l => l.startTime !== -1);
      
      timestampedLines.forEach((line) => {
        if (line.startTime !== -1) {
          const currentPlayIdx = playingLines.findIndex(pl => pl.id === line.id);
          const nextPlayLine = playingLines[currentPlayIdx + 1];
          const endTime = nextPlayLine ? nextPlayLine.startTime : (duration || 9999);
          
          result.push({
            id: line.id,
            lyricId: count++,
            text: line.text,
            isHeader: false,
            startTime: line.startTime,
            endTime
          });
        } else {
          result.push({
            id: line.id,
            lyricId: -1,
            text: line.text,
            isHeader: line.isHeader,
            startTime: 0,
            endTime: 0
          });
        }
      });
      
      return result;
    } else {
      const indices: number[] = [];
      lines.forEach((l, i) => {
        const trimmed = l.trim();
        if (trimmed && !trimmed.startsWith("[") && !trimmed.endsWith("]")) {
          indices.push(i);
        }
      });

      const totalCount = indices.length;
      if (totalCount === 0) return [];

      let totalDuration = duration || 180;
      const startOffset = Math.min(4, totalDuration * 0.05);
      const endOffset = Math.min(10, totalDuration * 0.05);
      const lyricsDuration = totalDuration - startOffset - endOffset;
      const durationPerLine = lyricsDuration / totalCount;

      let count = 0;
      return lines.map((line, idx) => {
        const trimmed = line.trim();
        const isHeader = !trimmed || (trimmed.startsWith("[") && trimmed.endsWith("]"));
        let startTime = 0;
        let endTime = 0;
        let lyricId = -1;

        if (!isHeader) {
          lyricId = count;
          startTime = startOffset + count * durationPerLine + syncOffset;
          endTime = startTime + durationPerLine;
          count++;
        }

        return { id: idx, lyricId, text: line, isHeader, startTime, endTime };
      });
    }
  }, [lyrics, duration, syncOffset]);

  const parsedTranslationLines = useMemo(() => {
    if (!translation) return [];
    const lines = translation.split("\n");
    
    // Check if translation contains timestamps
    const hasTimestamps = lines.some(line => line.trim().match(/^\[\d{2,}:\d{2}([\.:]\d{2,3})?\]/));
    
    if (hasTimestamps) {
      const result: any[] = [];
      let count = 0;
      
      const timestampedLines = lines.map((line, idx) => {
        const trimmed = line.trim();
        const match = trimmed.match(/^\[(\d{2,}):(\d{2})([\.:](\d{2,3}))?\](.*)/);
        if (match) {
          const mins = parseInt(match[1], 10);
          const secs = parseInt(match[2], 10);
          const ms = match[4] ? parseInt(match[4], 10) : 0;
          const startTime = mins * 60 + secs + (ms / (match[4] ? (match[4].length === 3 ? 1000 : 100) : 1)) + syncOffset;
          const text = match[5].trim();
          return { id: idx, text, startTime, isHeader: false };
        } else {
          const isHeader = trimmed.startsWith("[") && trimmed.endsWith("]");
          return { id: idx, text: line, startTime: -1, isHeader };
        }
      });

      const playingLines = timestampedLines.filter(l => l.startTime !== -1);
      
      timestampedLines.forEach((line) => {
        if (line.startTime !== -1) {
          const currentPlayIdx = playingLines.findIndex(pl => pl.id === line.id);
          const nextPlayLine = playingLines[currentPlayIdx + 1];
          const endTime = nextPlayLine ? nextPlayLine.startTime : (duration || 9999);
          
          result.push({
            id: line.id,
            transId: count++,
            text: line.text,
            isHeader: false,
            startTime: line.startTime,
            endTime
          });
        } else {
          result.push({
            id: line.id,
            transId: -1,
            text: line.text,
            isHeader: line.isHeader,
            startTime: 0,
            endTime: 0
          });
        }
      });
      
      return result;
    } else {
      const indices: number[] = [];
      lines.forEach((l, i) => {
        const trimmed = l.trim();
        if (trimmed && !trimmed.startsWith("[") && !trimmed.endsWith("]")) {
          indices.push(i);
        }
      });

      const totalCount = indices.length;
      if (totalCount === 0) return [];

      let totalDuration = duration || 180;
      const startOffset = Math.min(4, totalDuration * 0.05);
      const endOffset = Math.min(10, totalDuration * 0.05);
      const lyricsDuration = totalDuration - startOffset - endOffset;
      const durationPerLine = lyricsDuration / totalCount;

      let count = 0;
      return lines.map((line, idx) => {
        const trimmed = line.trim();
        const isHeader = !trimmed || (trimmed.startsWith("[") && trimmed.endsWith("]"));
        let startTime = 0;
        let endTime = 0;
        let transId = -1;

        if (!isHeader) {
          transId = count;
          startTime = startOffset + count * durationPerLine + syncOffset;
          endTime = startTime + durationPerLine;
          count++;
        }

        return { id: idx, transId, text: line, isHeader, startTime, endTime };
      });
    }
  }, [translation, duration, syncOffset]);

  // Active sync line detection
  const activeLine = useMemo(() => {
    return parsedLines.find((l) => !l.isHeader && progress >= l.startTime && progress < l.endTime);
  }, [parsedLines, progress]);

  const activeLyricId = activeLine ? activeLine.lyricId : -1;

  const activeTransLine = useMemo(() => {
    return parsedTranslationLines.find((l) => !l.isHeader && progress >= l.startTime && progress < l.endTime);
  }, [parsedTranslationLines, progress]);

  const activeTransId = activeTransLine ? activeTransLine.transId : -1;

  // Auto scrolling
  useEffect(() => {
    if (lyricsTab === "original" && activeLyricId !== -1) {
      const el = document.getElementById(`ext-lyric-line-${activeLyricId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }, [activeLyricId, lyricsTab]);

  useEffect(() => {
    if (lyricsTab === "translation" && activeTransId !== -1) {
      const el = document.getElementById(`ext-trans-line-${activeTransId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }, [activeTransId, lyricsTab]);

  if (!currentTrack) return null;

  return (
    <motion.div
      drag="y"
      dragConstraints={{ top: 0, bottom: 0 }}
      dragElastic={{ top: 0.05, bottom: 0.5 }}
      onDragEnd={(_, info) => {
        if (info.offset.y > 100 || info.velocity.y > 500) {
          onClose();
        }
      }}
      initial={{ y: "100%", opacity: 0.8 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: "100%", opacity: 0 }}
      transition={{ type: "spring", damping: 28, stiffness: 300 }}
      className="fixed inset-0 z-50 bg-black text-white font-sans overflow-hidden select-none flex flex-col justify-between"
    >
      {/* Immersive Blurred Background Artwork */}
      {/* Multi-layered Apple Music-style ambient blurred artwork backdrop */}
      <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none">
        <img
          src={artworkSrc || currentTrack.thumbnail}
          alt=""
          aria-hidden="true"
          className="w-full h-full object-cover scale-125 opacity-65 transition-all duration-1000"
          style={{ filter: "blur(64px) saturate(2.2) brightness(0.68)" }}
          referrerPolicy="no-referrer"
        />
        <div
          className="absolute inset-0 transition-all duration-700"
          style={{
            background: ambientRgb
              ? `radial-gradient(ellipse at top, rgba(${ambientRgb}, 0.35), transparent 60%), linear-gradient(to bottom, rgba(${ambientRgb}, 0.14) 0%, rgba(9,9,11,0.58) 65%, rgba(9,9,11,0.94) 100%)`
              : `radial-gradient(ellipse at top, rgba(255,255,255,0.08), transparent 55%), linear-gradient(to bottom, rgba(9,9,11,0.18) 0%, rgba(9,9,11,0.55) 65%, rgba(9,9,11,0.92) 100%)`,
          }}
        />
      </div>

      {/* Floating Corner Chrome (Back button top-left, Volume pill top-right; md:pr-44 clears Electron window controls) */}
      <header className="relative z-20 pt-safe px-4 md:pl-8 md:pr-44 pt-3 md:pt-5 pb-1 flex flex-col gap-1 shrink-0">
        {/* Swipe Handle Indicator (Mobile) */}
        <div className="w-10 h-1 rounded-full bg-white/30 mx-auto mb-1.5 md:hidden" />

        <div className="flex items-center justify-between w-full">
          <button
            onClick={onClose}
            className="w-10 h-10 md:w-11 md:h-11 rounded-full border border-white/15 bg-black/30 hover:bg-white/15 backdrop-blur-xl shadow-lg text-white transition flex items-center justify-center cursor-pointer active:scale-95"
            title="Collapse Player (Esc)"
          >
            <ChevronDown size={20} />
          </button>

          {/* Right corner controls: Audio Lab / Version / Car Mode / Sleep Timer / Mobile Lyrics toggle / Desktop Volume pill */}
          <div className="flex items-center gap-2">
            {onSwitchVersion && (
              <div className="relative">
                <button
                  type="button"
                  aria-label="Switch version"
                  onClick={() => {
                    setShowVersionMenu((p) => !p);
                    setShowAudioLab(false);
                    setShowSleepMenu(false);
                  }}
                  className="h-9 w-9 rounded-full border border-white/15 bg-black/30 hover:bg-white/15 backdrop-blur-xl text-white/80 hover:text-white transition flex items-center justify-center cursor-pointer"
                  title="Switch Version (Studio / Live / Acoustic / Slowed / Karaoke)"
                >
                  <Disc3 size={15} />
                </button>
                {showVersionMenu && (
                  <div className="absolute right-0 top-full mt-2 w-44 rounded-2xl border border-white/15 bg-zinc-900/95 backdrop-blur-2xl shadow-2xl p-1.5 z-50">
                    <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500">Switch Version</div>
                    {[
                      { label: "Studio Audio", value: "studio" },
                      { label: "Music Video", value: "mv" },
                      { label: "Live Performance", value: "live" },
                      { label: "Acoustic", value: "acoustic" },
                      { label: "Slowed + Reverb", value: "slowed" },
                      { label: "Karaoke / Instrumental", value: "instrumental" },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          onSwitchVersion(opt.value);
                          setShowVersionMenu(false);
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-xl text-xs text-zinc-200 hover:bg-white/10 hover:text-white transition cursor-pointer"
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {onPlaybackRateChange && (
              <div className="relative">
                <button
                  type="button"
                  aria-label="Audio Lab speed"
                  onClick={() => {
                    setShowAudioLab((p) => !p);
                    setShowVersionMenu(false);
                    setShowSleepMenu(false);
                  }}
                  className={`h-9 px-2.5 rounded-full border backdrop-blur-xl transition flex items-center gap-1 cursor-pointer ${
                    playbackRate !== 1
                      ? "bg-violet-600/30 text-violet-200 border-violet-400/50"
                      : "bg-black/30 text-white/80 border-white/15 hover:bg-white/15 hover:text-white"
                  }`}
                  title="Audio Lab (Playback Speed)"
                >
                  <Gauge size={14} />
                  {playbackRate !== 1 && <span className="text-[10px] font-bold">{playbackRate}x</span>}
                </button>
                {showAudioLab && (
                  <div className="absolute right-0 top-full mt-2 w-48 rounded-2xl border border-white/15 bg-zinc-900/95 backdrop-blur-2xl shadow-2xl p-2 z-50">
                    <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500">Audio Lab • Speed</div>
                    <div className="grid grid-cols-3 gap-1 mt-1">
                      {[0.75, 0.85, 1.0, 1.15, 1.25, 1.5].map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => {
                            onPlaybackRateChange(r);
                            setShowAudioLab(false);
                          }}
                          className={`py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                            playbackRate === r
                              ? "bg-violet-600 text-white"
                              : "bg-white/5 text-zinc-300 hover:bg-white/15"
                          }`}
                        >
                          {r === 1 ? "1x" : `${r}x`}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-1 mt-2 pt-2 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => { onPlaybackRateChange(0.85); setShowAudioLab(false); }}
                        className="flex-1 py-1 rounded-lg bg-white/5 hover:bg-white/15 text-[10px] font-semibold text-zinc-200 cursor-pointer"
                      >
                        Slowed
                      </button>
                      <button
                        type="button"
                        onClick={() => { onPlaybackRateChange(1.25); setShowAudioLab(false); }}
                        className="flex-1 py-1 rounded-lg bg-white/5 hover:bg-white/15 text-[10px] font-semibold text-zinc-200 cursor-pointer"
                      >
                        Nightcore
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
            {onOpenCarMode && (
              <button
                type="button"
                aria-label="Open Car Mode"
                onClick={onOpenCarMode}
                className="h-9 w-9 rounded-full border border-white/15 bg-black/30 hover:bg-white/15 backdrop-blur-xl text-white/80 hover:text-white transition flex items-center justify-center cursor-pointer"
                title="Car Mode"
              >
                <Car size={15} />
              </button>
            )}
            {onSetSleepTimer && (
              <div className="relative">
                <button
                  type="button"
                  aria-label="Sleep timer"
                  onClick={() => setShowSleepMenu((prev) => !prev)}
                  className={`h-9 px-2.5 rounded-full border backdrop-blur-xl transition flex items-center gap-1.5 cursor-pointer ${
                    sleepActive
                      ? "bg-violet-600/30 text-violet-200 border-violet-400/50"
                      : "bg-black/30 text-white/80 border-white/15 hover:bg-white/15 hover:text-white"
                  }`}
                  title={sleepActive ? `Sleep timer: ${sleepLabel}` : "Sleep timer"}
                >
                  <Moon size={14} />
                  {sleepActive && <span className="text-[11px] font-bold">{sleepLabel}</span>}
                </button>
                {showSleepMenu && (
                  <div className="absolute right-0 top-full mt-2 w-40 rounded-2xl border border-white/15 bg-zinc-900/95 backdrop-blur-2xl shadow-2xl p-1.5 z-50">
                    <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500">Sleep Timer</div>
                    {[
                      { label: "15 minutes", value: 15 as const },
                      { label: "30 minutes", value: 30 as const },
                      { label: "45 minutes", value: 45 as const },
                      { label: "60 minutes", value: 60 as const },
                      { label: "End of track", value: "end" as const },
                      { label: "Off", value: "off" as const },
                    ].map((opt) => (
                      <button
                        key={String(opt.value)}
                        type="button"
                        onClick={() => {
                          onSetSleepTimer(opt.value);
                          setShowSleepMenu(false);
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-xl text-xs text-zinc-200 hover:bg-white/10 hover:text-white transition cursor-pointer"
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <button
              onClick={() => setMobileView(prev => prev === "artwork" ? "lyrics" : "artwork")}
              className={`md:hidden text-xs font-semibold px-3.5 py-2 rounded-full border backdrop-blur-xl transition cursor-pointer flex items-center gap-1.5 active:scale-95 ${
                mobileView === "lyrics"
                  ? "bg-white text-black border-white shadow-lg"
                  : "bg-black/30 text-white border-white/15 hover:bg-white/15"
              }`}
            >
              <ListMusic size={14} />
              <span>{mobileView === "lyrics" ? "Cover" : "Lyrics"}</span>
            </button>

            <div className="hidden md:flex items-center gap-2.5 h-9 w-[160px] rounded-full border border-white/12 bg-white/[0.08] hover:bg-white/[0.12] backdrop-blur-2xl px-3 transition">
              <button
                onClick={() => onVolumeChange(volume === 0 ? 50 : 0)}
                className="text-white/80 hover:text-white transition cursor-pointer shrink-0"
                title="Mute / Unmute"
              >
                {volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
              </button>
              <div className="flex-1 relative py-2 flex items-center">
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={volume}
                  onChange={(e) => onVolumeChange(Number(e.target.value))}
                  className="absolute inset-0 w-full opacity-0 cursor-pointer z-10"
                />
                <div className="w-full h-[3px] bg-white/20 rounded-full relative overflow-hidden">
                  <div
                    className="absolute left-0 top-0 bottom-0 bg-white rounded-full"
                    style={{ width: `${volume}%` }}
                  />
                </div>
                <div
                  className="absolute w-3 h-2.5 bg-white rounded-full shadow -translate-x-1/2 pointer-events-none"
                  style={{ left: `${volume}%` }}
                />
              </div>
            </div>

            <button
              onClick={onClose}
              className="hidden md:flex w-10 h-10 rounded-full border border-white/15 bg-black/30 hover:bg-white/15 backdrop-blur-xl text-white/80 hover:text-white transition items-center justify-center cursor-pointer"
              title="Minimize (Esc)"
            >
              <Minimize2 size={16} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Stage: Centered Apple Music–style Artwork + Controls (plus Lyrics panel when toggled) */}
      <main className="relative z-10 flex-1 px-5 md:px-12 pb-safe md:pb-6 overflow-hidden flex flex-col md:flex-row items-center justify-center gap-6 md:gap-14 max-w-[1440px] mx-auto w-full min-h-0">
        {/* Left / Primary Stage: Artwork + Metadata + Scrubber + Transport */}
        <div className={`w-full max-w-[min(44vh,430px)] md:max-w-[min(46vh,460px)] flex-col justify-center shrink-0 min-h-0 ${mobileView === "artwork" ? "flex" : "hidden md:flex"}`}>
          {/* Clean Large Square Artwork */}
          <div className="relative w-full aspect-square rounded-2xl overflow-hidden shadow-[0_28px_80px_rgba(0,0,0,0.5)] ring-1 ring-white/10 bg-black/30 select-none">
            {showVideo ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-black/75 backdrop-blur-md">
                <div className="w-11 h-11 bg-white/10 border border-white/20 rounded-2xl flex items-center justify-center text-white mb-2.5">
                  <Tv size={20} />
                </div>
                <h4 className="text-sm font-bold text-white mb-1">Music Video Active</h4>
                <p className="text-xs text-white/60 max-w-xs leading-relaxed">
                  The official video is playing in the floating window.
                </p>
              </div>
            ) : (
              <img
                src={artworkSrc || currentTrack.thumbnail}
                alt={currentTrack.title}
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
                onLoad={(e) => {
                  // YouTube returns a 120x90 grey placeholder (HTTP 200) when maxresdefault is missing
                  if (e.currentTarget.naturalWidth > 0 && e.currentTarget.naturalWidth <= 200 && currentTrack.thumbnail && artworkSrc !== currentTrack.thumbnail) {
                    setArtworkSrc(currentTrack.thumbnail);
                  }
                }}
                onError={() => {
                  if (currentTrack.thumbnail && artworkSrc !== currentTrack.thumbnail) {
                    setArtworkSrc(currentTrack.thumbnail);
                  }
                }}
              />
            )}
          </div>

          {/* Metadata Row: Title + Artist — Album left, circular frosted actions right */}
          <div className="mt-5 flex items-start gap-3">
            <div className="flex-1 min-w-0">
              <h1 className="text-xl sm:text-2xl md:text-[26px] font-bold tracking-tight text-white leading-tight truncate flex items-center gap-2">
                <span className="truncate">{currentTrack.title}</span>
                <ExplicitBadge track={currentTrack} />
              </h1>
              <p className="mt-1 text-sm sm:text-[15px] text-white/75 truncate">
                <ArtistLinks
                  artist={currentTrack.artist}
                  onArtistClick={onArtistClick ? (name) => {
                    onArtistClick(name);
                    onClose();
                  } : undefined}
                  linkClassName="hover:underline hover:text-white cursor-pointer transition"
                />
                {currentTrack.album && (
                  <>
                    <span className="text-white/35 mx-1.5">—</span>
                    <span className="text-white/60">{currentTrack.album}</span>
                  </>
                )}
              </p>
            </div>

            <div className="shrink-0 flex items-center gap-1.5 pt-0.5">
              <button
                onClick={() => onToggleLike(currentTrack)}
                className={`w-9 h-9 rounded-full backdrop-blur-lg flex items-center justify-center transition cursor-pointer active:scale-90 ${
                  isLiked
                    ? "bg-white/25 text-white"
                    : "bg-white/10 hover:bg-white/20 text-white/80 hover:text-white"
                }`}
                title={isLiked ? "Unlike" : "Add to Favorites"}
              >
                <Heart size={16} fill={isLiked ? "currentColor" : "none"} />
              </button>
              {(() => {
                const isDownloading = Boolean(currentTrack && downloadingTrackId === currentTrack.id);
                return (
                  <button
                    onClick={() => onDownloadTrack(currentTrack)}
                    disabled={isDownloading}
                    className={`w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-lg flex items-center justify-center transition cursor-pointer active:scale-90 ${
                      isDownloaded || isDownloading ? "text-emerald-300" : "text-white/80 hover:text-white"
                    }`}
                    title={
                      isDownloading
                        ? `Downloading: ${downloadPercent ?? 0}%`
                        : isDownloaded
                        ? "Downloaded"
                        : "Download Track"
                    }
                  >
                    {isDownloading ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : isDownloaded ? (
                      <Check size={16} className="stroke-[2.5]" />
                    ) : (
                      <Download size={15} />
                    )}
                  </button>
                );
              })()}
              {onAddToPlaylist && (
                <button
                  onClick={() => onAddToPlaylist(currentTrack)}
                  className={`p-2 rounded-full transition cursor-pointer ${
                    isInAnyPlaylist
                      ? "text-violet-300 bg-violet-500/20 hover:bg-violet-500/30"
                      : "text-white/70 hover:text-white hover:bg-white/10"
                  }`}
                  title={isInAnyPlaylist ? "In playlist — click to manage" : "Add to playlist"}
                >
                  {isInAnyPlaylist ? <ListChecks size={15} /> : <ListPlus size={15} />}
                </button>
              )}
              {onShareTrack && (
                <button
                  onClick={() => onShareTrack(currentTrack)}
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-lg text-white/80 hover:text-white flex items-center justify-center transition cursor-pointer active:scale-90"
                  title="Share Song"
                >
                  <Share2 size={15} />
                </button>
              )}
            </div>
          </div>

          {/* Crisp White Seek Bar with Elapsed & Remaining Time */}
          <div className="mt-5">
            <div className="relative group py-2 flex items-center cursor-pointer">
              <input
                type="range"
                min={0}
                max={duration || 100}
                value={progress}
                onChange={(e) => onSeek(Number(e.target.value))}
                className="absolute inset-0 w-full opacity-0 cursor-pointer z-10"
              />
              <div className="w-full h-1.5 bg-white/20 rounded-full relative overflow-hidden">
                <div
                  className="absolute left-0 top-0 bottom-0 bg-violet-500 group-hover:bg-violet-400 rounded-full transition-colors"
                  style={{ width: `${percentProgress}%` }}
                />
              </div>
              <div
                className="absolute w-3.5 h-3.5 bg-white rounded-full shadow-md shadow-black/50 -translate-x-1/2 pointer-events-none transition-transform group-hover:scale-110"
                style={{ left: `${percentProgress}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-medium tabular-nums text-white/60 mt-1 select-none">
              <span>{formatTime(progress)}</span>
              <span>
                {duration > 0
                  ? `-${formatTime(Math.max(0, duration - progress))}`
                  : (currentTrack?.duration || "0:00")}
              </span>
            </div>
          </div>

          {/* Evenly Spaced 5-Button White Transport Controls */}
          <div className="mt-3 flex items-center justify-between px-1">
            <button
              onClick={onToggleShuffle}
              className={`p-2.5 rounded-full transition cursor-pointer active:scale-90 ${
                shuffle ? "text-white bg-white/15" : "text-white/55 hover:text-white"
              }`}
              title="Shuffle"
            >
              <Shuffle size={18} />
            </button>

            <button
              onClick={onPrevious}
              className="p-2.5 rounded-full text-white hover:bg-white/10 transition cursor-pointer active:scale-90"
              title="Previous"
            >
              <SkipBack size={26} fill="currentColor" />
            </button>

            <button
              onClick={onPlayPauseToggle}
              className="w-16 h-16 rounded-full hover:bg-white/10 text-white flex items-center justify-center transition cursor-pointer active:scale-90 shrink-0"
              title={isPlaying ? "Pause" : "Play"}
            >
              {isPlaying ? <Pause size={38} fill="currentColor" /> : <Play size={38} fill="currentColor" className="ml-1" />}
            </button>

            <button
              onClick={onNext}
              className="p-2.5 rounded-full text-white hover:bg-white/10 transition cursor-pointer active:scale-90"
              title="Next"
            >
              <SkipForward size={26} fill="currentColor" />
            </button>

            <button
              onClick={onToggleRepeat}
              className={`p-2.5 rounded-full transition cursor-pointer active:scale-90 ${
                repeat ? "text-white bg-white/15" : "text-white/55 hover:text-white"
              }`}
              title="Repeat"
            >
              <Repeat size={18} />
            </button>
          </div>

          {/* Mobile quick row: MV toggle only if available */}
          {onToggleMv && (
            <div className="mt-2 flex md:hidden items-center justify-center">
              <button
                onClick={async () => {
                  setLoadingMv(true);
                  await onToggleMv(!activeVideoIdOverride);
                  setLoadingMv(false);
                }}
                disabled={loadingMv}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium border transition cursor-pointer ${
                  activeVideoIdOverride
                    ? "bg-white/20 border-white/30 text-white"
                    : "bg-white/5 border-white/10 text-white/70 hover:text-white"
                }`}
              >
                {loadingMv ? <Loader2 size={12} className="animate-spin" /> : <Tv size={12} />}
                <span>{activeVideoIdOverride ? "Hide Video" : "Music Video"}</span>
              </button>
            </div>
          )}
        </div>

        {/* Right column: Interactive Scrolling Sync Lyrics (hidden by default; click Lyrics to show) */}
        <div className={`w-full md:flex-1 h-full max-h-[76vh] flex-col overflow-hidden bg-black/25 border border-white/10 rounded-3xl p-4 md:p-6 backdrop-blur-2xl min-h-0 ${mobileView === "lyrics" ? "flex" : "hidden"}`}>
          <div className="flex items-center justify-between pb-4 border-b border-white/5 mb-4">
            <div className="flex items-center gap-2">
              <ListMusic size={16} className="text-zinc-400" />
              <h3 className="text-xs font-mono font-bold tracking-widest text-zinc-300 uppercase">Interactive Lyrics</h3>
            </div>
            
            {/* Translations Select Bar */}
            <div className="flex items-center gap-3">
              <button
                onClick={() => {
                  setLyricsTab("original");
                }}
                className={`text-[10px] font-mono font-bold px-3 py-1.5 rounded-lg transition-all cursor-pointer border ${
                  lyricsTab === "original"
                    ? "bg-violet-500/20 border-violet-500/30 text-violet-400 font-extrabold"
                    : "text-zinc-500 hover:text-zinc-300 border-transparent"
                }`}
              >
                Original
              </button>

              <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-350 relative shrink-0">
                <Languages size={11} className="text-zinc-500 shrink-0" />
                <select
                  value={lyricsTab === "translation" ? lang : ""}
                  onChange={(e) => {
                    const selectedLang = e.target.value;
                    if (!selectedLang) {
                      setLyricsTab("original");
                    } else {
                      fetchLyrics(selectedLang);
                    }
                  }}
                  className="bg-transparent text-[10px] font-mono font-bold text-zinc-300 focus:outline-none cursor-pointer pr-1"
                >
                  <option value="" className="bg-zinc-950 text-zinc-500">Translate...</option>
                  <option value="Romanized" className="bg-zinc-950 text-violet-300">🎤 Romanized (Karaoke)</option>
                  <option value="English" className="bg-zinc-950 text-zinc-200">English (en)</option>
                  <option value="Hindi" className="bg-zinc-950 text-zinc-200">Hindi (hi)</option>
                  <option value="Tamil" className="bg-zinc-950 text-zinc-200">Tamil (ta)</option>
                  <option value="Telugu" className="bg-zinc-950 text-zinc-200">Telugu (te)</option>
                  <option value="Malayalam" className="bg-zinc-950 text-zinc-200">Malayalam (ml)</option>
                  <option value="Spanish" className="bg-zinc-950 text-zinc-200">Spanish (es)</option>
                  <option value="French" className="bg-zinc-950 text-zinc-200">French (fr)</option>
                  <option value="German" className="bg-zinc-950 text-zinc-200">German (de)</option>
                  <option value="Italian" className="bg-zinc-950 text-zinc-200">Italian (it)</option>
                  <option value="Japanese" className="bg-zinc-950 text-zinc-200">Japanese (ja)</option>
                  <option value="Korean" className="bg-zinc-950 text-zinc-200">Korean (ko)</option>
                  <option value="Portuguese" className="bg-zinc-950 text-zinc-200">Portuguese (pt)</option>
                  <option value="Arabic" className="bg-zinc-950 text-zinc-200">Arabic (ar)</option>
                  <option value="Vietnamese" className="bg-zinc-950 text-zinc-200">Vietnamese (vi)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Sync offset controls */}
          <div className="flex items-center justify-between px-4 py-2 bg-white/5 border border-white/5 backdrop-blur rounded-2xl mb-4 text-xs font-mono text-zinc-400 shrink-0">
            <div className="flex items-center gap-1.5">
              <Sparkles size={13} className="text-violet-400" />
              <span>Sync Offset: <strong className={syncOffset === 0 ? "text-zinc-400" : "text-violet-400"}>{syncOffset > 0 ? `+${syncOffset.toFixed(1)}s` : `${syncOffset.toFixed(1)}s`}</strong></span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => handleOffsetChange(syncOffset - 0.5)}
                className="px-2 py-1 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-white/5 rounded-lg font-bold transition hover:scale-105 active:scale-95 cursor-pointer text-[10px]"
                title="Shift lyrics earlier by 0.5 seconds"
              >
                -0.5s
              </button>
              <button
                onClick={() => handleOffsetChange(0)}
                disabled={syncOffset === 0}
                className={`px-2 py-1 border rounded-lg font-bold transition hover:scale-105 active:scale-95 cursor-pointer text-[10px] ${
                  syncOffset === 0 
                    ? "bg-zinc-950 text-zinc-650 border-zinc-900/50 cursor-not-allowed" 
                    : "bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border-white/5"
                }`}
                title="Reset synchronization offset"
              >
                Reset
              </button>
              <button
                onClick={() => handleOffsetChange(syncOffset + 0.5)}
                className="px-2 py-1 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-white/5 rounded-lg font-bold transition hover:scale-105 active:scale-95 cursor-pointer text-[10px]"
                title="Delay lyrics by 0.5 seconds"
              >
                +0.5s
              </button>
            </div>
          </div>

          {/* Sync lyrics content */}
          <div ref={lyricsContainerRef} className="flex-1 overflow-y-auto pr-1 custom-scrollbar scroll-smooth select-none py-12">
            {loadingLyrics ? (
              <div className="flex flex-col items-center justify-center h-full text-zinc-400">
                <Loader2 className="animate-spin text-violet-500 mb-3" size={28} />
                <span className="text-xs font-mono font-semibold">Synthesizing lyrics...</span>
              </div>
            ) : errorMsg ? (
              <div className="flex items-center justify-center h-full text-xs font-mono text-rose-400 gap-2">
                <span>{errorMsg}</span>
              </div>
            ) : lyricsTab === "original" ? (
              <div className="space-y-6">
                {parsedLines.length > 0 ? (
                  parsedLines.map((line) => {
                    if (line.isHeader) {
                      return (
                        <div key={line.id} className="text-[10px] font-mono font-bold text-zinc-500 uppercase tracking-widest pt-4 pb-1">
                          {line.text}
                        </div>
                      );
                    }
                    if (!line.text.trim()) {
                      return <div key={line.id} className="h-4" />;
                    }
                    const isActive = line.lyricId === activeLyricId;
                    const isPast = line.lyricId < activeLyricId;

                    return (
                      <div
                        key={line.id}
                        id={`ext-lyric-line-${line.lyricId}`}
                        onClick={() => onSeek?.(line.startTime)}
                        className={`group flex items-start justify-between gap-4 py-2 px-3 rounded-xl transition-all duration-300 cursor-pointer origin-left ${
                          isActive 
                            ? "text-white text-xl md:text-2xl font-black bg-violet-500/15 border-l-4 border-violet-500 pl-4 scale-[1.03] filter drop-shadow-[0_4px_12px_rgba(16,185,129,0.3)]" 
                            : isPast 
                              ? "text-zinc-400 font-semibold text-base md:text-lg hover:text-zinc-200" 
                              : "text-zinc-600 font-semibold text-base md:text-lg hover:text-zinc-400"
                        }`}
                      >
                        <span className="leading-relaxed flex-1">{line.text}</span>
                        <div className="flex items-center gap-2 shrink-0 self-center">
                          {isActive && <span className="w-2 h-2 rounded-full bg-violet-400 animate-ping" />}
                          <Play size={12} className="text-violet-400 opacity-0 group-hover:opacity-100 transition duration-150 mt-0.5" />
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <p className="text-zinc-500 text-center text-sm italic py-12">No lyrics found for this track.</p>
                )}
              </div>
            ) : (
              <div className="space-y-6">
                {parsedTranslationLines.length > 0 ? (
                  parsedTranslationLines.map((line) => {
                    if (line.isHeader) {
                      return (
                        <div key={line.id} className="text-[10px] font-mono font-bold text-zinc-500 uppercase tracking-widest pt-4 pb-1">
                          {line.text}
                        </div>
                      );
                    }
                    if (!line.text.trim()) {
                      return <div key={line.id} className="h-4" />;
                    }
                    const isActive = line.transId === activeTransId;
                    const isPast = line.transId < activeTransId;

                    return (
                      <div
                        key={line.id}
                        id={`ext-trans-line-${line.transId}`}
                        onClick={() => onSeek?.(line.startTime)}
                        className={`group flex items-start justify-between gap-4 py-2 px-3 rounded-xl transition-all duration-300 cursor-pointer origin-left ${
                          isActive 
                            ? "text-violet-300 text-xl md:text-2xl font-black bg-violet-500/15 border-l-4 border-violet-500 pl-4 scale-[1.03] filter drop-shadow-[0_4px_12px_rgba(16,185,129,0.3)]" 
                            : isPast 
                              ? "text-violet-600/80 font-semibold text-base md:text-lg hover:text-violet-400" 
                              : "text-violet-950 font-semibold text-base md:text-lg hover:text-violet-800"
                        }`}
                      >
                        <span className="leading-relaxed flex-1">{line.text}</span>
                        <div className="flex items-center gap-2 shrink-0 self-center">
                          {isActive && <span className="w-2 h-2 rounded-full bg-violet-400 animate-ping" />}
                          <Play size={12} className="text-violet-400 opacity-0 group-hover:opacity-100 transition duration-150 mt-0.5" />
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <p className="text-zinc-500 text-center text-sm italic py-12">Select a language above to generate instant translations!</p>
                )}
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Floating Bottom-Right Frosted Pill Dock (Desktop) */}
      <div className="hidden md:flex fixed bottom-5 right-7 z-20 items-center gap-1 rounded-full border border-white/15 bg-white/10 p-1 shadow-xl backdrop-blur-xl">
        <button
          onClick={() => setMobileView(prev => prev === "lyrics" ? "artwork" : "lyrics")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold transition cursor-pointer ${
            mobileView === "lyrics"
              ? "bg-white text-black shadow-md"
              : "text-white/80 hover:text-white hover:bg-white/10"
          }`}
          title={mobileView === "lyrics" ? "Hide Lyrics" : "Show Interactive Lyrics"}
        >
          <ListMusic size={14} />
          <span>Lyrics</span>
        </button>
        {onToggleMv && (
          <button
            onClick={async () => {
              setLoadingMv(true);
              await onToggleMv(!activeVideoIdOverride);
              setLoadingMv(false);
            }}
            disabled={loadingMv}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold transition cursor-pointer ${
              activeVideoIdOverride
                ? "bg-white/20 text-white"
                : "text-white/80 hover:text-white hover:bg-white/10"
            }`}
            title="Watch Official Music Video"
          >
            {loadingMv ? <Loader2 size={14} className="animate-spin" /> : <Tv size={14} />}
            <span>Video</span>
          </button>
        )}
        {onAddToPlaylist && (
          <button
            onClick={() => onAddToPlaylist(currentTrack)}
            className={`h-9 px-3 rounded-full border flex items-center gap-1.5 text-xs font-medium transition cursor-pointer ${
              isInAnyPlaylist
                ? "bg-violet-500/20 hover:bg-violet-500/30 border-violet-400/40 text-violet-200"
                : "bg-white/[0.08] hover:bg-white/[0.16] border-white/10 text-white/90"
            }`}
            title={isInAnyPlaylist ? "In playlist — click to manage" : "Add to playlist"}
          >
            {isInAnyPlaylist ? <ListChecks size={14} /> : <ListPlus size={14} />}
          </button>
        )}
        {onShareTrack && (
          <button
            onClick={() => onShareTrack(currentTrack)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold text-white/80 hover:text-white hover:bg-white/10 transition cursor-pointer"
            title="Share Song"
          >
            <Share2 size={14} />
            <span>Share</span>
          </button>
        )}
      </div>
    </motion.div>
  );
}
