import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  ChevronDown,
  Radio,
  Play,
  Square,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Loader2,
  Wifi,
  AlertCircle,
  RefreshCw,
  Globe,
  ShieldCheck,
  Heart,
  ListMusic,
  Sparkles
} from "lucide-react";
import { FmStation } from "./RadioHub";
import { getPlaceholderUrl } from "../lib/api";

interface FmExtendedPlayerProps {
  station: FmStation;
  isPlaying: boolean;
  isBuffering: boolean;
  error: string | null;
  volume: number;
  muted: boolean;
  isFavorite?: boolean;
  hasMultipleStations?: boolean;
  onPlayToggle: () => void;
  onStop: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onToggleFavorite?: () => void;
  onIdentify?: () => void;
  onOpenDirectory: () => void;
  onClose: () => void;
}

export default function FmExtendedPlayer({
  station,
  isPlaying,
  isBuffering,
  error,
  volume,
  muted,
  isFavorite = false,
  hasMultipleStations = false,
  onPlayToggle,
  onStop,
  onNext,
  onPrevious,
  onVolumeChange,
  onToggleMute,
  onToggleFavorite,
  onIdentify,
  onOpenDirectory,
  onClose
}: FmExtendedPlayerProps) {
  const [eqBars, setEqBars] = useState<number[]>(Array(20).fill(18));

  // Escape key closes the extended FM player
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  // Animate equalizer bars when live; slow pulse when buffering; flat when stopped
  useEffect(() => {
    if (isBuffering) {
      let tick = 0;
      const interval = setInterval(() => {
        tick += 1;
        setEqBars(
          Array(20)
            .fill(0)
            .map((_, i) => 16 + Math.round(Math.abs(Math.sin((tick + i) * 0.45)) * 28))
        );
      }, 110);
      return () => clearInterval(interval);
    }
    if (isPlaying) {
      const interval = setInterval(() => {
        setEqBars(
          Array(20)
            .fill(0)
            .map(() => Math.floor(Math.random() * 78) + 16)
        );
      }, 130);
      return () => clearInterval(interval);
    }
    setEqBars(Array(20).fill(10));
  }, [isPlaying, isBuffering]);

  const logoSrc = station.logo || getPlaceholderUrl(station.name);

  return (
    <motion.div
      initial={{ opacity: 0, y: 36 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 36 }}
      transition={{ duration: 0.28, ease: "easeOut" }}
      className="fixed inset-0 z-[70] flex flex-col bg-zinc-950 text-white overflow-hidden select-none"
    >
      {/* Ambient blurred station background */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <img
          src={logoSrc}
          alt=""
          aria-hidden="true"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).src = getPlaceholderUrl(station.name);
          }}
          className="absolute inset-0 w-full h-full object-cover scale-125 opacity-20 blur-3xl saturate-150"
        />
        <div
          className={`absolute inset-0 transition-colors duration-700 ${
            error
              ? "bg-gradient-to-b from-amber-950/60 via-zinc-950/88 to-zinc-950"
              : isBuffering
              ? "bg-gradient-to-b from-violet-950/70 via-zinc-950/88 to-zinc-950"
              : isPlaying
              ? "bg-gradient-to-b from-emerald-950/45 via-violet-950/40 to-zinc-950"
              : "bg-gradient-to-b from-zinc-900/80 via-zinc-950/92 to-zinc-950"
          }`}
        />
      </div>

      {/* Header bar (md:pr-44 clears Electron frameless window controls on desktop) */}
      <div className="relative z-10 flex items-center justify-between px-4 sm:px-8 md:pr-44 pt-3 pb-2 shrink-0">
        <button
          onClick={onClose}
          className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 transition cursor-pointer"
          title="Minimize FM player (Esc)"
        >
          <ChevronDown size={18} />
          <span className="text-xs font-semibold hidden sm:inline">Minimize</span>
        </button>

        {/* Live / Buffering / Error Status Pill */}
        <AnimatePresence mode="wait">
          {error ? (
            <motion.div
              key="error"
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.92 }}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 text-xs font-bold uppercase tracking-wider"
            >
              <AlertCircle size={13} />
              <span>Unavailable</span>
            </motion.div>
          ) : isBuffering ? (
            <motion.div
              key="buffering"
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.92 }}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-violet-500/25 border border-violet-400/50 text-violet-200 text-xs font-bold uppercase tracking-wider"
            >
              <Loader2 size={13} className="animate-spin text-violet-300" />
              <span>Buffering Stream...</span>
            </motion.div>
          ) : isPlaying ? (
            <motion.div
              key="live"
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.92 }}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-bold uppercase tracking-wider"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <Wifi size={13} />
              <span>Live FM</span>
            </motion.div>
          ) : (
            <motion.div
              key="ready"
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.92 }}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 text-zinc-300 text-xs font-bold uppercase tracking-wider"
            >
              <Radio size={13} />
              <span>Ready</span>
            </motion.div>
          )}
        </AnimatePresence>

        <button
          onClick={() => {
            onOpenDirectory();
            onClose();
          }}
          className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 transition cursor-pointer"
          title="Open FM Radio directory"
        >
          <ListMusic size={16} />
          <span className="text-xs font-semibold hidden sm:inline">Stations</span>
        </button>
      </div>

      {/* Main Content */}
      <div className="relative z-10 flex-1 min-h-0 flex flex-col items-center justify-center px-6 py-2 gap-3.5 sm:gap-4 max-w-2xl w-full mx-auto overflow-y-auto custom-scrollbar">
        {/* Station Artwork with Live/Buffering ring & overlay */}
        <div className="relative group">
          <div
            className={`absolute -inset-3 rounded-[2rem] blur-2xl transition-opacity duration-500 ${
              isBuffering
                ? "bg-violet-500/40 opacity-100 animate-pulse"
                : isPlaying
                ? "bg-emerald-500/25 opacity-100"
                : "bg-violet-500/10 opacity-40"
            }`}
          />
          <div
            className={`relative w-44 h-44 sm:w-52 sm:h-52 md:w-56 md:h-56 max-w-[30vh] max-h-[30vh] rounded-3xl overflow-hidden bg-zinc-900 border shadow-2xl transition-all duration-500 ${
              isBuffering
                ? "border-violet-400/60"
                : isPlaying
                ? "border-emerald-400/40"
                : "border-white/10"
            }`}
          >
            <img
              src={logoSrc}
              alt={station.name}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = getPlaceholderUrl(station.name);
              }}
              className={`w-full h-full object-cover transition-transform duration-700 ${
                isBuffering ? "scale-105 brightness-50" : isPlaying ? "scale-102" : ""
              }`}
            />

            {/* Buffering Overlay */}
            <AnimatePresence>
              {isBuffering && !error && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-zinc-950/55 backdrop-blur-sm"
                >
                  <Loader2 size={42} className="animate-spin text-violet-300" />
                  <span className="text-xs font-bold uppercase tracking-widest text-violet-100">
                    Loading stream...
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Station Metadata */}
        <div className="text-center max-w-lg w-full space-y-1.5">
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white line-clamp-1">
            {station.name}
          </h1>
          <p className="text-sm text-zinc-300 flex items-center justify-center gap-1.5 flex-wrap">
            <Globe size={14} className="text-zinc-400 shrink-0" />
            <span>{station.country}</span>
            <span className="text-zinc-600">•</span>
            <span>{station.language || "Multi"}</span>
            {station.genre && (
              <>
                <span className="text-zinc-600">•</span>
                <span>{station.genre}</span>
              </>
            )}
          </p>

          {/* Technical Badges */}
          <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-md bg-white/10 text-zinc-200 border border-white/10">
              {station.source === "tamilradios" ? "TamilRadios" : "RadioBrowser"}
            </span>
            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-md bg-violet-500/20 text-violet-200 border border-violet-400/30">
              {station.codec} {station.bitrate ? `• ${station.bitrate}kbps` : ""}
            </span>
            {station.isHttps && (
              <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                <ShieldCheck size={10} />
                HTTPS
              </span>
            )}
          </div>
        </div>

        {/* Live Status / Equalizer Bar */}
        <div className="w-full max-w-sm flex flex-col items-center gap-1.5">
          <div className="h-9 flex items-end justify-center gap-1.5 w-full">
            {eqBars.map((height, idx) => (
              <div
                key={idx}
                style={{ height: `${height}%` }}
                className={`w-1.5 rounded-full transition-all duration-150 ${
                  error
                    ? "bg-amber-400/40"
                    : isBuffering
                    ? "bg-gradient-to-t from-violet-500 to-indigo-300 opacity-80"
                    : isPlaying
                    ? "bg-gradient-to-t from-violet-500 via-emerald-400 to-teal-200"
                    : "bg-zinc-700"
                }`}
              />
            ))}
          </div>
          <p className="text-[11px] font-mono uppercase tracking-widest text-zinc-400">
            {error
              ? "Stream interrupted"
              : isBuffering
              ? "Connecting & buffering live audio..."
              : isPlaying
              ? "Streaming Live Broadcast"
              : "Broadcast Paused"}
          </p>
        </div>

        {/* Error Alert with Try another station button */}
        {error && (
          <div className="w-full max-w-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-amber-500/15 border border-amber-400/40 text-amber-100 px-4 py-3 rounded-2xl text-xs">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertCircle size={16} className="shrink-0 text-amber-400 mt-0.5" />
              <span>{error}</span>
            </div>
            {hasMultipleStations && (
              <button
                onClick={onNext}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/25 hover:bg-amber-500/35 border border-amber-400/40 text-amber-50 font-bold transition cursor-pointer shrink-0"
              >
                <RefreshCw size={13} />
                <span>Try another station</span>
              </button>
            )}
          </div>
        )}

        {/* Primary Playback Controls */}
        <div className="flex items-center justify-center gap-4 sm:gap-6">
          {onToggleFavorite && (
            <button
              onClick={onToggleFavorite}
              className={`p-3 rounded-full border transition cursor-pointer ${
                isFavorite
                  ? "bg-rose-500/20 border-rose-400/40 text-rose-400"
                  : "bg-white/5 border-white/10 text-zinc-300 hover:text-rose-400 hover:bg-white/10"
              }`}
              title={isFavorite ? "Remove from favorites" : "Add to favorites"}
            >
              <Heart size={18} className={isFavorite ? "fill-rose-400 text-rose-400" : ""} />
            </button>
          )}

          <button
            onClick={onPrevious}
            disabled={!hasMultipleStations}
            className="p-3.5 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 text-white transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            title="Previous station"
          >
            <SkipBack size={20} />
          </button>

          <button
            onClick={() => (isPlaying || isBuffering ? onStop() : onPlayToggle())}
            className={`w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center shadow-2xl transition cursor-pointer active:scale-95 ${
              isBuffering
                ? "bg-violet-600/90 hover:bg-violet-500 text-white shadow-violet-500/35"
                : isPlaying
                ? "bg-rose-500 hover:bg-rose-400 text-white shadow-rose-500/35"
                : "bg-violet-600 hover:bg-violet-500 text-white shadow-violet-500/35"
            }`}
            title={isBuffering ? "Cancel buffering" : isPlaying ? "Stop broadcast" : "Play station"}
          >
            {isBuffering ? (
              <Loader2 size={28} className="animate-spin" />
            ) : isPlaying ? (
              <Square size={22} className="fill-white" />
            ) : (
              <Play size={26} className="fill-white ml-1" />
            )}
          </button>

          <button
            onClick={onNext}
            disabled={!hasMultipleStations}
            className="p-3.5 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 text-white transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            title="Next station"
          >
            <SkipForward size={20} />
          </button>

          <button
            onClick={onToggleMute}
            className="p-3 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 hover:text-white transition cursor-pointer"
            title={muted ? "Unmute" : "Mute"}
          >
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
        </div>

        {/* Volume Slider + Identify Song */}
        <div className="flex flex-col sm:flex-row items-center gap-3 w-full max-w-md justify-center">
          <div className="flex items-center gap-3 w-full sm:flex-1 bg-white/5 border border-white/10 px-4 py-2.5 rounded-2xl">
            <button
              onClick={onToggleMute}
              className="text-zinc-300 hover:text-white cursor-pointer shrink-0"
              title={muted ? "Unmute" : "Mute"}
            >
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={muted ? 0 : volume}
              onChange={(e) => {
                if (muted) onToggleMute();
                onVolumeChange(parseFloat(e.target.value));
              }}
              className="w-full accent-violet-500 cursor-pointer"
            />
            <span className="text-[11px] font-mono text-zinc-400 w-8 text-right shrink-0">
              {Math.round((muted ? 0 : volume) * 100)}%
            </span>
          </div>

          {onIdentify && (
            <button
              onClick={onIdentify}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-violet-600/25 hover:bg-violet-600/40 border border-violet-400/40 text-violet-100 text-xs font-bold transition cursor-pointer shrink-0 w-full sm:w-auto"
              title="Identify the currently playing song in AeroMusic"
            >
              <Sparkles size={15} className="text-violet-300" />
              <span>Identify Song</span>
            </button>
          )}
        </div>
      </div>
    </motion.div>
  );
}
