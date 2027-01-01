import { useState, useRef } from "react";
import { Play, Pause, SkipBack, SkipForward, Shuffle, Repeat, Volume2, VolumeX, Heart, Music, Tv, Video, Loader2, ListMusic, ListPlus, ListChecks, Download, Check, Minimize2, Maximize2, FileText, Share2, Radio, Sparkles, Square, Moon, ChevronUp, ChevronDown, X } from "lucide-react";
import { triggerHaptic } from "../lib/haptics";
import { Track } from "../types";
import { FmStation } from "./RadioHub";
import { getPlaceholderUrl } from "../lib/api";
import ExplicitBadge from "./ExplicitBadge";
import ArtistLinks from "./ArtistLinks";

interface MusicPlayerBarProps {
  currentTrack: Track | null;
  tracksContext: Track[];
  isPlaying: boolean;
  volume: number;
  progress: number; // in seconds
  duration: number; // in seconds
  shuffle: boolean;
  repeat: boolean;
  showVideo: boolean;
  likedTracks: Track[];
  onPlayPauseToggle: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onVolumeChange: (volume: number) => void;
  onSeek: (seconds: number) => void;
  onToggleShuffle: () => void;
  onToggleRepeat: () => void;
  onToggleShowVideo: () => void;
  onToggleLike: (track: Track) => void;
  onQueueTrackSelect: (track: Track) => void;
  setActiveTab: (tab: string) => void;
  downloadedTracks: Track[];
  onDownloadTrack: (track: Track) => void;
  isMiniPlayer: boolean;
  onToggleMiniPlayer: () => void;
  isExtendedPlayer: boolean;
  onToggleExtendedPlayer: () => void;
  onArtistClick?: (artistName: string) => void;
  onClearQueue?: () => void;
  onRemoveFromQueue?: (trackId: string) => void;
  onMoveQueueItem?: (fromIdx: number, toIdx: number) => void;
  sleepRemainingSec?: number;
  sleepAtEndOfTrack?: boolean;
  onSetSleepTimer?: (mode: "off" | "end" | number) => void;
  activeVideoIdOverride?: string | null;
  onToggleMv?: (enabled: boolean) => Promise<void>;
  downloadingTrackId?: string | null;
  downloadPercent?: number | null;
  onShareTrack?: (track: Track) => void;
  onAddToPlaylist?: (track: Track) => void;
  isInAnyPlaylist?: boolean;
  // Unified Live FM Radio mode (replaces song UI seamlessly when FM is active)
  activeFm?: FmStation | null;
  isFmPlaying?: boolean;
  isFmBuffering?: boolean;
  fmError?: string | null;
  fmVolume?: number;
  fmMuted?: boolean;
  onFmPlayToggle?: () => void;
  onFmStop?: () => void;
  onFmNext?: () => void;
  onFmPrevious?: () => void;
  onFmVolumeChange?: (vol: number) => void;
  onFmToggleMute?: () => void;
  onIdentifyFm?: () => void;
  hasMultipleFmStations?: boolean;
}

export default function MusicPlayerBar({
  currentTrack,
  tracksContext,
  isPlaying,
  volume,
  progress,
  duration,
  shuffle,
  repeat,
  showVideo,
  likedTracks,
  onPlayPauseToggle,
  onNext,
  onPrevious,
  onVolumeChange,
  onSeek,
  onToggleShuffle,
  onToggleRepeat,
  onToggleShowVideo,
  onToggleLike,
  onQueueTrackSelect,
  setActiveTab,
  downloadedTracks,
  onDownloadTrack,
  isMiniPlayer,
  onToggleMiniPlayer,
  isExtendedPlayer,
  onToggleExtendedPlayer,
  onArtistClick,
  onClearQueue,
  onRemoveFromQueue,
  onMoveQueueItem,
  sleepRemainingSec = 0,
  sleepAtEndOfTrack = false,
  onSetSleepTimer,
  activeVideoIdOverride,
  onToggleMv,
  downloadingTrackId,
  downloadPercent,
  onShareTrack,
  onAddToPlaylist,
  isInAnyPlaylist = false,
  activeFm = null,
  isFmPlaying = false,
  isFmBuffering = false,
  fmError = null,
  fmVolume = 0.85,
  fmMuted = false,
  onFmPlayToggle,
  onFmStop,
  onFmNext,
  onFmPrevious,
  onFmVolumeChange,
  onFmToggleMute,
  onIdentifyFm,
  hasMultipleFmStations = false,
}: MusicPlayerBarProps) {
  
  const formatTime = (seconds: number) => {
    if (isNaN(seconds) || seconds === Infinity) return "0:00";
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  };

  const [showQueue, setShowQueue] = useState(false);
  const [showSleepMenu, setShowSleepMenu] = useState(false);
  const [loadingMv, setLoadingMv] = useState(false);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const sleepActive = sleepAtEndOfTrack || sleepRemainingSec > 0;
  const sleepLabel = sleepAtEndOfTrack
    ? "End"
    : sleepRemainingSec > 0
      ? `${Math.ceil(sleepRemainingSec / 60)}m`
      : "";
  const handleMobileTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touchStartXRef.current = t.clientX;
    touchStartYRef.current = t.clientY;
  };
  const handleMobileTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || touchStartYRef.current === null) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStartXRef.current;
    const dy = t.clientY - touchStartYRef.current;
    touchStartXRef.current = null;
    touchStartYRef.current = null;
    if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0) {
        triggerHaptic(12);
        onNext();
      } else {
        triggerHaptic(12);
        onPrevious();
      }
    }
  };
  const currentIndex = currentTrack ? tracksContext.findIndex((t) => t.id === currentTrack.id) : -1;
  const upcomingTracks = currentIndex >= 0 ? tracksContext.slice(currentIndex + 1, currentIndex + 4) : tracksContext.slice(0, 3);
  const remainingCount = currentIndex >= 0 ? Math.max(0, tracksContext.length - (currentIndex + 1) - upcomingTracks.length) : Math.max(0, tracksContext.length - upcomingTracks.length);
  const percentProgress = duration > 0 ? (progress / duration) * 100 : 0;
  const isLiked = currentTrack ? likedTracks.some((t) => t.id === currentTrack.id) : false;
  const isFmMode = Boolean(activeFm && (isFmPlaying || isFmBuffering));

  if (isFmMode && activeFm) {
    const fmVolPercent = Math.round((fmMuted ? 0 : fmVolume) * 100);
    const fmLogo = activeFm.logo || getPlaceholderUrl(activeFm.name);
    return (
      <footer
        id="spotify-player-bar"
        className="relative isolate overflow-hidden bg-transparent md:bg-black/75 border-none md:border-t md:border-white/10 p-0 md:px-4 md:py-2.5 select-none text-white font-sans z-40 md:shadow-[0_-12px_40px_rgba(0,0,0,0.55)]"
      >
        {/* Dynamic blurred station logo frosted glass backdrop (Desktop) */}
        <div className="hidden md:block pointer-events-none absolute inset-0 -z-10 overflow-hidden">
          <img
            src={fmLogo}
            alt=""
            aria-hidden="true"
            className="w-full h-full object-cover scale-150 blur-3xl saturate-150 opacity-35 transition-all duration-700"
            onError={(e) => { (e.currentTarget as HTMLImageElement).src = getPlaceholderUrl(activeFm.name); }}
          />
          <div className="absolute inset-0 bg-black/55 backdrop-blur-3xl" />
        </div>

        {/* DESKTOP UNIFIED FM LAYOUT */}
        <div className="hidden md:flex items-center justify-between w-full gap-4">
          {/* Left: Station Artwork & Metadata */}
          <div
            className="flex items-center gap-3 w-[30%] min-w-[200px] max-w-[320px] cursor-pointer group"
            onClick={() => onToggleExtendedPlayer()}
            title="Expand Live FM Player"
          >
            <div className="relative w-12 h-12 rounded-lg overflow-hidden shrink-0 ring-1 ring-white/15 shadow-lg shadow-black/60 bg-zinc-900">
              <img
                src={fmLogo}
                alt={activeFm.name}
                className="w-full h-full object-cover"
                onError={(e) => { (e.currentTarget as HTMLImageElement).src = getPlaceholderUrl(activeFm.name); }}
              />
              {isFmBuffering && (
                <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                  <Loader2 size={18} className="animate-spin text-violet-300" />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] uppercase tracking-[0.2em] text-white/65 truncate font-medium">
                {activeFm.country} • {activeFm.codec} {activeFm.bitrate ? `${activeFm.bitrate}kbps` : ""}
              </p>
              <p className="text-sm font-bold truncate leading-tight text-white group-hover:text-white/80 mt-0.5">
                {activeFm.name}
              </p>
            </div>
          </div>

          {/* Center: Station Transport & LIVE / BUFFERING Indicator */}
          <div className="flex-1 max-w-[45%] md:max-w-2xl flex flex-col items-center gap-1.5">
            <div className="flex items-center gap-5">
              <button
                onClick={onFmPrevious}
                disabled={!hasMultipleFmStations}
                className="p-2 rounded-full hover:bg-white/10 text-white/80 hover:text-white disabled:opacity-35 transition active:scale-95 cursor-pointer"
                title="Previous station"
              >
                <SkipBack size={18} />
              </button>
              <button
                onClick={() => (isFmPlaying || isFmBuffering ? onFmStop?.() : onFmPlayToggle?.())}
                className="w-9 h-9 rounded-full bg-white hover:bg-zinc-100 text-black hover:scale-105 active:scale-95 transition-all shadow-lg shadow-white/10 cursor-pointer flex items-center justify-center"
                title={isFmBuffering ? "Cancel buffering" : isFmPlaying ? "Stop broadcast" : "Play station"}
              >
                {isFmBuffering ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : isFmPlaying ? (
                  <Square size={13} fill="black" />
                ) : (
                  <Play size={17} fill="black" className="ml-0.5" />
                )}
              </button>
              <button
                onClick={onFmNext}
                disabled={!hasMultipleFmStations}
                className="p-2 rounded-full hover:bg-white/10 text-white/80 hover:text-white disabled:opacity-35 transition active:scale-95 cursor-pointer"
                title="Next station"
              >
                <SkipForward size={18} />
              </button>
            </div>

            <div className="flex items-center justify-center gap-2 text-[10px] font-mono uppercase tracking-[0.2em]">
              {fmError ? (
                <span className="text-amber-300 font-bold">Unavailable</span>
              ) : isFmBuffering ? (
                <span className="inline-flex items-center gap-1.5 text-violet-300 font-bold">
                  <Loader2 size={10} className="animate-spin" />
                  Buffering stream...
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-emerald-300 font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Live Broadcast
                </span>
              )}
            </div>
          </div>

          {/* Right: Identify, Stations, Expand, Volume */}
          <div className="flex items-center justify-end gap-2 w-[30%] min-w-[200px]">
            {onIdentifyFm && (
              <button
                onClick={onIdentifyFm}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/10 text-xs font-semibold text-white transition cursor-pointer"
                title="Identify playing song"
              >
                <Sparkles size={13} />
                <span>Identify</span>
              </button>
            )}
            <button
              onClick={() => setActiveTab("radio")}
              className="p-2 rounded-full hover:bg-white/10 text-white/70 hover:text-white transition cursor-pointer"
              title="Open Radio Directory"
            >
              <Radio size={16} />
            </button>
            <button
              onClick={onToggleExtendedPlayer}
              className="p-2 rounded-full hover:bg-white/10 text-white/70 hover:text-white transition cursor-pointer mr-1"
              title="Expand Live FM Player"
            >
              <Maximize2 size={16} />
            </button>
            <div className="flex items-center gap-1.5 bg-white/[0.08] hover:bg-white/[0.12] border border-white/10 backdrop-blur-xl rounded-full px-3 py-1.5 transition">
              <button
                onClick={() => onFmToggleMute?.()}
                className="text-white/75 hover:text-white cursor-pointer"
                title={fmMuted ? "Unmute" : "Mute"}
              >
                {fmMuted || fmVolPercent === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={fmVolPercent}
                onChange={(e) => {
                  if (fmMuted) onFmToggleMute?.();
                  onFmVolumeChange?.(Number(e.target.value) / 100);
                }}
                className="w-20 h-1 bg-transparent cursor-pointer accent-white"
              />
            </div>
          </div>
        </div>

        {/* MOBILE UNIFIED FM LAYOUT */}
        <div className="md:hidden flex flex-col w-full px-2.5 pt-1 pb-1.5">
          <div
            className="relative isolate overflow-hidden bg-black/70 border border-white/10 backdrop-blur-3xl rounded-2xl px-2.5 py-2 shadow-[0_12px_36px_rgba(0,0,0,0.75)] flex items-center justify-between cursor-pointer transition active:scale-[0.99]"
            onClick={() => onToggleExtendedPlayer()}
          >
            <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
              <img
                src={fmLogo}
                alt=""
                aria-hidden="true"
                className="w-full h-full object-cover scale-150 blur-2xl saturate-150 opacity-40"
                onError={(e) => { (e.currentTarget as HTMLImageElement).src = getPlaceholderUrl(activeFm.name); }}
              />
              <div className="absolute inset-0 bg-black/50" />
            </div>

            <div className="flex items-center gap-2.5 min-w-0 flex-1 overflow-hidden pr-1.5">
              <div className="relative w-11 h-11 rounded-xl overflow-hidden shrink-0 border border-white/10 bg-zinc-800 shadow-md">
                <img
                  src={fmLogo}
                  alt={activeFm.name}
                  className="w-full h-full object-cover"
                  onError={(e) => { (e.currentTarget as HTMLImageElement).src = getPlaceholderUrl(activeFm.name); }}
                />
                {isFmBuffering && (
                  <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                    <Loader2 size={16} className="animate-spin text-violet-300" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-bold text-white truncate leading-tight">{activeFm.name}</p>
                <p className={`text-[10px] font-mono uppercase tracking-wider mt-0.5 ${isFmBuffering ? "text-violet-300" : "text-emerald-300"}`}>
                  {isFmBuffering ? "Buffering..." : "Live FM"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
              {onIdentifyFm && (
                <button
                  onClick={onIdentifyFm}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-white/80 hover:text-white transition active:scale-90"
                  title="Identify song"
                >
                  <Sparkles size={15} />
                </button>
              )}
              <button
                onClick={() => (isFmPlaying || isFmBuffering ? onFmStop?.() : onFmPlayToggle?.())}
                className="w-9 h-9 rounded-full bg-white hover:bg-zinc-100 text-black flex items-center justify-center shadow-lg transition active:scale-90 mx-0.5"
                title={isFmBuffering ? "Cancel buffering" : isFmPlaying ? "Stop" : "Play"}
              >
                {isFmBuffering ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : isFmPlaying ? (
                  <Square size={12} fill="black" />
                ) : (
                  <Play size={15} fill="black" className="ml-0.5" />
                )}
              </button>
              <button
                onClick={onFmNext}
                disabled={!hasMultipleFmStations}
                className="w-8 h-8 rounded-full flex items-center justify-center text-white/80 hover:text-white disabled:opacity-35 transition active:scale-90"
                title="Next station"
              >
                <SkipForward size={16} />
              </button>
            </div>
          </div>
        </div>
      </footer>
    );
  }

  return (
    <footer
      id="spotify-player-bar"
      onTouchStart={handleMobileTouchStart}
      onTouchEnd={handleMobileTouchEnd}
      className="relative isolate overflow-hidden bg-transparent md:bg-black/75 border-none md:border-t md:border-white/10 p-0 md:px-4 md:py-2.5 select-none text-white font-sans z-40 md:shadow-[0_-12px_40px_rgba(0,0,0,0.55)]"
    >
      {/* Dynamic blurred artwork frosted glass backdrop (Desktop) */}
      {currentTrack?.thumbnail && (
        <div className="hidden md:block pointer-events-none absolute inset-0 -z-10 overflow-hidden">
          <img
            src={currentTrack.thumbnail}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover scale-150 blur-3xl saturate-150 opacity-35 transition-all duration-700"
          />
          <div className="absolute inset-0 bg-black/55 backdrop-blur-3xl" />
        </div>
      )}
      {/* ───────────────────────────────────────────────────────────────────────
          DESKTOP LAYOUT (Frosted Glass 3-Column Row)
          ─────────────────────────────────────────────────────────────────────── */}
      <div className="hidden md:flex items-center justify-between w-full gap-4">
        {/* Left Column: Artwork, Titles, Actions */}
        <div className="flex items-center gap-3 w-[30%] min-w-[200px] max-w-[320px]">
          {currentTrack ? (
            <>
              <div
                onClick={() => onToggleExtendedPlayer()}
                className="w-12 h-12 rounded-lg overflow-hidden shrink-0 ring-1 ring-white/15 shadow-lg shadow-black/60 cursor-pointer hover:scale-[1.03] transition"
                title="Expand to Fullscreen View"
              >
                <img
                  src={currentTrack.thumbnail || getPlaceholderUrl(currentTrack.title)}
                  alt={currentTrack.title}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const img = e.currentTarget as HTMLImageElement;
                    const fallback = getPlaceholderUrl(currentTrack.title);
                    if (img.src !== fallback) img.src = fallback;
                  }}
                />
              </div>
              <div className="min-w-0 flex-1">
                {currentTrack.album && (
                  <p className="text-[10px] uppercase tracking-[0.2em] text-white/65 truncate font-medium">
                    {currentTrack.album}
                  </p>
                )}
                <p 
                  className="text-sm font-bold truncate leading-tight text-white hover:text-white/80 cursor-pointer flex items-center gap-1.5 mt-0.5" 
                  onClick={() => onToggleExtendedPlayer()}
                  title="Expand to Fullscreen View"
                >
                  <span className="min-w-0">{currentTrack.title}</span>
                  <ExplicitBadge track={currentTrack} />
                </p>
                <p className="text-zinc-400 text-xs truncate mt-0.5">
                  <ArtistLinks artist={currentTrack.artist} onArtistClick={onArtistClick} linkClassName="hover:text-zinc-200 hover:underline cursor-pointer transition" />
                </p>
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  onClick={() => onToggleLike(currentTrack)}
                  className={`transition p-2 rounded-full hover:bg-zinc-900 ${isLiked ? "text-violet-500" : "text-zinc-400 hover:text-zinc-200"}`}
                  title={isLiked ? "Unlike Song" : "Like Song"}
                >
                  <Heart size={16} fill={isLiked ? "currentColor" : "none"} />
                </button>
                {onAddToPlaylist && (
                  <button
                    onClick={() => onAddToPlaylist(currentTrack)}
                    className={`hidden sm:flex p-1.5 transition cursor-pointer shrink-0 active:scale-90 ${
                      isInAnyPlaylist ? "text-violet-400 hover:text-violet-300" : "text-zinc-400 hover:text-white"
                    }`}
                    title={isInAnyPlaylist ? "In playlist — click to manage" : "Add to playlist"}
                  >
                    {isInAnyPlaylist ? <ListChecks size={16} /> : <ListPlus size={16} />}
                  </button>
                )}
                {onShareTrack && (
                  <button
                    onClick={() => onShareTrack(currentTrack)}
                    className="transition p-2 rounded-full hover:bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                    title="Share Track (Instagram, WhatsApp)"
                  >
                    <Share2 size={16} />
                  </button>
                )}
                {(() => {
                  const isDownloading = Boolean(currentTrack && downloadingTrackId === currentTrack.id);
                  const isDownloaded = downloadedTracks.some((t) => t.id === currentTrack.id);
                  return (
                    <button
                      onClick={() => onDownloadTrack(currentTrack)}
                      disabled={isDownloading}
                      className={`transition p-2 rounded-full hover:bg-zinc-900 flex items-center justify-center ${
                        isDownloaded
                          ? "text-violet-400"
                          : isDownloading
                          ? "text-violet-400 bg-violet-500/10"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                      title={
                        isDownloading
                          ? `Downloading: ${downloadPercent ?? 0}%`
                          : isDownloaded
                          ? "Downloaded"
                          : "Download"
                      }
                    >
                      {isDownloading ? (
                        <div className="flex items-center gap-1">
                          <Loader2 size={15} className="animate-spin text-violet-400" />
                          <span className="text-[10px] font-mono font-bold text-violet-300 hidden sm:inline">
                            {downloadPercent ?? 0}%
                          </span>
                        </div>
                      ) : isDownloaded ? (
                        <Check size={16} />
                      ) : (
                        <Download size={16} />
                      )}
                    </button>
                  );
                })()}
              </div>
            </>
          ) : (
            <>
              <div className="w-14 h-14 rounded-lg bg-zinc-900/50 flex items-center justify-center border border-zinc-800 text-zinc-700">
                <Music size={22} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-zinc-500 truncate">No Song Selected</p>
                <p className="text-zinc-600 text-xs truncate">Ready to spin tracks</p>
              </div>
            </>
          )}
        </div>

        {/* Center Column: Control Buttons & Seekbar */}
        <div className="flex-1 max-w-[45%] md:max-w-2xl flex flex-col items-center gap-1.5">
          {/* Controls buttons row */}
          <div className="flex items-center gap-5">
            <button
              onClick={onToggleShuffle}
              disabled={!currentTrack}
              className={`relative transition p-2 rounded-full hover:bg-zinc-900 disabled:opacity-40 flex flex-col items-center ${shuffle ? "text-violet-400" : "text-zinc-400 hover:text-zinc-200"}`}
              title="Shuffle"
            >
              <Shuffle size={16} />
              {shuffle && <span className="absolute bottom-0.5 w-1 h-1 bg-violet-400 rounded-full" />}
            </button>
            <button
              onClick={onPrevious}
              disabled={!currentTrack}
              className="p-2 rounded-full hover:bg-zinc-900 text-zinc-300 hover:text-white disabled:opacity-40 transition active:scale-95"
              title="Previous"
            >
              <SkipBack size={18} />
            </button>
            <button
              onClick={onPlayPauseToggle}
              disabled={!currentTrack}
              className="w-9 h-9 rounded-full bg-white hover:bg-zinc-100 text-black hover:scale-105 active:scale-95 transition-all shadow-lg shadow-white/10 disabled:opacity-40 cursor-pointer flex items-center justify-center"
              title={isPlaying ? "Pause" : "Play"}
            >
              {isPlaying ? <Pause size={17} fill="black" /> : <Play size={17} fill="black" className="ml-0.5" />}
            </button>
            <button
              onClick={onNext}
              disabled={!currentTrack}
              className="p-2 rounded-full hover:bg-zinc-900 text-zinc-300 hover:text-white disabled:opacity-40 transition active:scale-95"
              title="Next"
            >
              <SkipForward size={18} />
            </button>
            <button
              onClick={onToggleRepeat}
              disabled={!currentTrack}
              className={`relative transition p-2 rounded-full hover:bg-zinc-900 disabled:opacity-40 flex flex-col items-center ${repeat ? "text-violet-400" : "text-zinc-400 hover:text-zinc-200"}`}
              title="Repeat"
            >
              <Repeat size={16} />
              {repeat && <span className="absolute bottom-0.5 w-1 h-1 bg-violet-400 rounded-full" />}
            </button>
          </div>

          {/* Seekbar timeline row (Spotify-Style Smooth Hover-Expand Bar) */}
          <div className="flex items-center gap-2.5 w-full">
            <span className="text-[11px] font-mono tabular-nums text-zinc-400 w-10 text-right select-none">
              {formatTime(progress)}
            </span>
            <div className="flex-1 min-w-0 relative group py-2 flex items-center cursor-pointer">
              <input
                type="range"
                min={0}
                max={duration || 100}
                value={progress}
                onChange={(e) => onSeek(Number(e.target.value))}
                disabled={!currentTrack}
                className="absolute inset-0 w-full opacity-0 cursor-pointer z-10 disabled:cursor-not-allowed"
              />
              <div className="w-full h-1 group-hover:h-1.5 bg-white/20 rounded-full relative overflow-hidden transition-all duration-150">
                <div
                  className="absolute left-0 top-0 bottom-0 bg-violet-500 group-hover:bg-violet-400 rounded-full transition-all"
                  style={{ width: `${percentProgress}%` }}
                />
              </div>
              <div
                className="absolute w-3 h-3 bg-white rounded-full opacity-0 group-hover:opacity-100 transition-all shadow-md shadow-black/50 -translate-x-1/2 pointer-events-none"
                style={{ left: `${percentProgress}%` }}
              />
            </div>
            <span className="text-[11px] font-mono tabular-nums text-zinc-400 w-10 text-left select-none">
              {duration > 0 ? formatTime(duration) : (currentTrack?.duration || "0:00")}
            </span>
          </div>
        </div>

        {/* Right Column: Volume & Utilities */}
        <div className="flex items-center justify-end gap-2 w-[30%] min-w-[200px]">
          <button
            onClick={async () => {
              if (onToggleMv) {
                setLoadingMv(true);
                const isMvActive = !!activeVideoIdOverride;
                await onToggleMv(!isMvActive);
                setLoadingMv(false);
              }
            }}
            disabled={loadingMv || !onToggleMv || !currentTrack}
            className={`p-2 rounded-full flex items-center justify-center transition hover:bg-zinc-900 ${activeVideoIdOverride ? "text-violet-400" : "text-zinc-400 hover:text-zinc-200"} disabled:opacity-50`}
            title="Watch Official Music Video"
          >
            {loadingMv ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Tv size={16} />
            )}
          </button>
          {onSetSleepTimer && (
            <div className="relative">
              <button
                type="button"
                aria-label="Sleep timer"
                onClick={() => setShowSleepMenu((prev) => !prev)}
                className={`p-2 rounded-full hover:bg-zinc-900 transition flex items-center gap-1 ${sleepActive ? "text-violet-400" : "text-zinc-400 hover:text-zinc-200"}`}
                title={sleepActive ? `Sleep timer active (${sleepLabel})` : "Sleep timer"}
              >
                <Moon size={15} />
                {sleepActive && <span className="text-[10px] font-bold">{sleepLabel}</span>}
              </button>
              {showSleepMenu && (
                <div className="absolute bottom-full right-0 mb-2 w-40 rounded-2xl border border-white/10 bg-zinc-900/95 backdrop-blur-xl shadow-2xl p-1.5 z-50">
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
            type="button"
            aria-label={showQueue ? "Hide queue" : "Show queue"}
            onClick={() => setShowQueue((prev) => !prev)}
            disabled={!currentTrack}
            className={`p-2 rounded-full hover:bg-zinc-900 transition ${showQueue ? "text-violet-400" : "text-zinc-400 hover:text-zinc-200"}`}
            title={showQueue ? "Hide queue" : "Show queue"}
          >
            <ListMusic size={16} />
          </button>
          <button
            onClick={() => setActiveTab("lyrics")}
            disabled={!currentTrack}
            className="p-2 rounded-full hover:bg-zinc-900 text-zinc-400 hover:text-zinc-200 transition"
            title="Lyrics"
          >
            <FileText size={16} />
          </button>
          <button
            onClick={onToggleMiniPlayer}
            disabled={!currentTrack}
            className="p-2 rounded-full hover:bg-zinc-900 text-zinc-400 hover:text-zinc-200 transition"
            title="Mini Player"
          >
            <Minimize2 size={16} />
          </button>
          <button
            onClick={onToggleExtendedPlayer}
            disabled={!currentTrack}
            className="p-2 rounded-full hover:bg-zinc-900 text-zinc-400 hover:text-zinc-200 transition mr-2"
            title="Extended Player"
          >
            <Maximize2 size={16} />
          </button>

          {/* Volume Control widget */}
          <div className="flex items-center gap-1.5 bg-white/[0.08] hover:bg-white/[0.12] border border-white/10 backdrop-blur-xl rounded-full px-3 py-1.5 transition">
            <button
              onClick={() => onVolumeChange(volume === 0 ? 50 : 0)}
              className="text-zinc-400 hover:text-zinc-200"
            >
              {volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              className="w-20 h-1 bg-transparent cursor-pointer accent-violet-500"
            />
          </div>
        </div>
      </div>

      {/* ───────────────────────────────────────────────────────────────────────
          MOBILE LAYOUT (Floating Spotify-Style Compact miniplayer Card)
          ─────────────────────────────────────────────────────────────────────── */}
      <div className="md:hidden flex flex-col w-full px-2.5 pt-1 pb-1.5">
        {currentTrack ? (
          <div 
            className="relative isolate overflow-hidden bg-black/70 border border-white/10 backdrop-blur-3xl rounded-2xl px-2.5 py-2 shadow-[0_12px_36px_rgba(0,0,0,0.75)] flex items-center justify-between cursor-pointer transition active:scale-[0.99]"
            onClick={() => onToggleExtendedPlayer()}
          >
            {currentTrack.thumbnail && (
              <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
                <img
                  src={currentTrack.thumbnail}
                  alt=""
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover scale-150 blur-2xl saturate-150 opacity-40"
                />
                <div className="absolute inset-0 bg-black/50" />
              </div>
            )}
            {/* Left side: Artwork & Metadata */}
            <div className="flex items-center gap-2.5 min-w-0 flex-1 overflow-hidden pr-1.5">
              <div className="w-11 h-11 rounded-xl overflow-hidden shrink-0 border border-white/10 bg-zinc-800 shadow-md">
                <img
                  src={currentTrack.thumbnail || getPlaceholderUrl(currentTrack.title)}
                  alt={currentTrack.title}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const img = e.currentTarget as HTMLImageElement;
                    const fallback = getPlaceholderUrl(currentTrack.title);
                    if (img.src !== fallback) img.src = fallback;
                  }}
                />
              </div>
              <div className="min-w-0 flex-1 flex flex-col justify-center overflow-hidden">
                <p className="text-[12.5px] font-bold text-white line-clamp-2 leading-tight tracking-tight break-words flex items-center gap-1">
                  <span className="min-w-0">{currentTrack.title}</span>
                  <ExplicitBadge track={currentTrack} />
                </p>
                <p className="text-zinc-400 text-[11px] truncate font-medium mt-0.5">
                  {currentTrack.artist}
                </p>
              </div>
            </div>

            {/* Right side: Touch Action Controls */}
            <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
              <button
                onClick={() => onToggleLike(currentTrack)}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition active:scale-90 ${isLiked ? "text-violet-500" : "text-zinc-400 hover:text-white"}`}
                title="Like"
              >
                <Heart size={16} fill={isLiked ? "currentColor" : "none"} />
              </button>
              <button
                onClick={onPlayPauseToggle}
                className="w-9 h-9 rounded-full bg-white hover:bg-zinc-100 text-black flex items-center justify-center shadow-lg transition active:scale-90 mx-0.5"
                title={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? <Pause size={15} fill="black" /> : <Play size={15} fill="black" className="ml-0.5" />}
              </button>
              <button
                onClick={onNext}
                className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-300 hover:text-white transition active:scale-90"
                title="Next track"
              >
                <SkipForward size={16} />
              </button>
            </div>

            {/* Integrated Edge-Running Bottom Progress Line */}
            <div className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-white/10">
              <div
                className="h-full bg-violet-500 rounded-r-full transition-all duration-300"
                style={{ width: `${percentProgress}%` }}
              />
            </div>
          </div>
        ) : null}
      </div>

      {/* ───────────────────────────────────────────────────────────────────────
          UP NEXT QUEUE CONTAINER (Shared below, toggleable on desktop/mobile)
          ─────────────────────────────────────────────────────────────────────── */}
      {currentTrack && showQueue && (
        <div className="mt-3 border-t border-zinc-900/50 pt-3">
          <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-[0.12em] text-zinc-500 mb-2">
            <div className="flex items-center gap-2">
              <span>Up next</span>
              <span className="text-zinc-700">•</span>
              <span>{tracksContext.length} tracks</span>
            </div>
            {onClearQueue && (
              <button
                onClick={onClearQueue}
                className="hover:text-red-400 transition text-[9px] font-bold text-red-500 bg-red-500/10 px-2.5 py-1 rounded-full border border-red-500/20 cursor-pointer"
              >
                Clear Queue
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {upcomingTracks.length > 0 ? (
              upcomingTracks.map((track, offset) => {
                const absIdx = currentIndex >= 0 ? currentIndex + 1 + offset : offset;
                return (
                  <div
                    key={`${track.id}-${absIdx}`}
                    className="group flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/90 p-3 text-left text-sm text-white hover:border-violet-500 transition"
                  >
                    <button
                      type="button"
                      onClick={() => onQueueTrackSelect(track)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="font-semibold truncate">{track.title}</div>
                      <div className="text-zinc-500 text-[11px] truncate">{track.artist}</div>
                    </button>
                    <div className="flex items-center gap-0.5 shrink-0 opacity-80 group-hover:opacity-100">
                      {onMoveQueueItem && absIdx > (currentIndex >= 0 ? currentIndex + 1 : 0) && (
                        <button
                          type="button"
                          aria-label="Move up in queue"
                          title="Move up"
                          onClick={() => onMoveQueueItem(absIdx, absIdx - 1)}
                          className="p-1 rounded-md text-zinc-500 hover:text-white hover:bg-white/10 transition cursor-pointer"
                        >
                          <ChevronUp size={13} />
                        </button>
                      )}
                      {onMoveQueueItem && absIdx < tracksContext.length - 1 && (
                        <button
                          type="button"
                          aria-label="Move down in queue"
                          title="Move down"
                          onClick={() => onMoveQueueItem(absIdx, absIdx + 1)}
                          className="p-1 rounded-md text-zinc-500 hover:text-white hover:bg-white/10 transition cursor-pointer"
                        >
                          <ChevronDown size={13} />
                        </button>
                      )}
                      {onRemoveFromQueue && (
                        <button
                          type="button"
                          aria-label="Remove from queue"
                          title="Remove"
                          onClick={() => onRemoveFromQueue(track.id)}
                          className="p-1 rounded-md text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="col-span-full rounded-xl border border-zinc-800 bg-zinc-950/90 p-3 text-sm text-zinc-500">
                No queued tracks. Use search, playlists, or add a track to start a queue.
              </div>
            )}
            {remainingCount > 0 && (
              <div className="flex items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-zinc-950/90 p-3 text-xs text-zinc-400">
                +{remainingCount} more
              </div>
            )}
          </div>
        </div>
      )}
    </footer>
  );
}
