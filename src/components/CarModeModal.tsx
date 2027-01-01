import React from "react";
import { Play, Pause, SkipBack, SkipForward, Heart, X, Car } from "lucide-react";
import { Track } from "../types";
import { getHighResArtwork } from "../lib/api";
import { triggerHaptic } from "../lib/haptics";

interface CarModeModalProps {
  track: Track;
  isPlaying: boolean;
  isLiked: boolean;
  progress: number;
  duration: number;
  onPlayPauseToggle: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onToggleLike: (track: Track) => void;
  onClose: () => void;
}

function fmt(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

export default function CarModeModal({
  track,
  isPlaying,
  isLiked,
  progress,
  duration,
  onPlayPauseToggle,
  onNext,
  onPrevious,
  onToggleLike,
  onClose,
}: CarModeModalProps) {
  const pct = duration > 0 ? Math.min(100, Math.max(0, (progress / duration) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-[140] bg-black text-white flex flex-col justify-between p-6 select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Car Mode Player"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-violet-300 font-bold text-sm uppercase tracking-widest">
          <Car size={20} />
          <span>Car Mode</span>
        </div>
        <button
          type="button"
          aria-label="Exit Car Mode"
          onClick={onClose}
          className="h-12 px-5 rounded-full bg-zinc-900 border border-white/15 hover:bg-zinc-800 flex items-center gap-2 text-sm font-bold cursor-pointer active:scale-95 transition"
        >
          <X size={20} />
          <span>Exit</span>
        </button>
      </div>

      {/* Track Info */}
      <div className="flex flex-col md:flex-row items-center justify-center gap-6 my-auto">
        <img
          src={getHighResArtwork(track.thumbnail)}
          alt={track.title}
          referrerPolicy="no-referrer"
          className="w-40 h-40 md:w-56 md:h-56 rounded-3xl object-cover shadow-2xl border border-white/10"
        />
        <div className="text-center md:text-left max-w-lg px-2">
          <h2 className="text-3xl md:text-5xl font-black tracking-tight leading-tight line-clamp-2">
            {track.title}
          </h2>
          <p className="text-xl md:text-2xl text-zinc-400 font-medium mt-2 truncate">
            {track.artist}
          </p>
        </div>
      </div>

      {/* Progress & Huge Controls */}
      <div className="w-full max-w-2xl mx-auto flex flex-col gap-6 pb-4">
        <div>
          <div className="w-full h-2.5 rounded-full bg-zinc-800 overflow-hidden">
            <div
              className="h-full bg-violet-500 rounded-full transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="flex justify-between text-xs font-mono text-zinc-400 mt-1.5">
            <span>{fmt(progress)}</span>
            <span>{fmt(duration)}</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4">
          <button
            type="button"
            aria-label={isLiked ? "Unlike track" : "Like track"}
            onClick={() => {
              triggerHaptic(18);
              onToggleLike(track);
            }}
            className={`w-16 h-16 md:w-20 md:h-20 rounded-full flex items-center justify-center border transition active:scale-95 cursor-pointer ${
              isLiked
                ? "bg-violet-600/25 border-violet-400 text-violet-300"
                : "bg-zinc-900 border-white/15 text-zinc-300"
            }`}
          >
            <Heart size={30} fill={isLiked ? "currentColor" : "none"} />
          </button>

          <button
            type="button"
            aria-label="Previous track"
            onClick={() => {
              triggerHaptic(15);
              onPrevious();
            }}
            className="w-20 h-20 md:w-24 md:h-24 rounded-full bg-zinc-900 border border-white/15 hover:bg-zinc-800 flex items-center justify-center active:scale-95 transition cursor-pointer"
          >
            <SkipBack size={34} fill="currentColor" />
          </button>

          <button
            type="button"
            aria-label={isPlaying ? "Pause" : "Play"}
            onClick={() => {
              triggerHaptic(20);
              onPlayPauseToggle();
            }}
            className="w-24 h-24 md:w-28 md:h-28 rounded-full bg-white text-black hover:bg-zinc-200 flex items-center justify-center shadow-2xl active:scale-95 transition cursor-pointer"
          >
            {isPlaying ? <Pause size={44} fill="currentColor" /> : <Play size={44} fill="currentColor" className="ml-1" />}
          </button>

          <button
            type="button"
            aria-label="Next track"
            onClick={() => {
              triggerHaptic(15);
              onNext();
            }}
            className="w-20 h-20 md:w-24 md:h-24 rounded-full bg-zinc-900 border border-white/15 hover:bg-zinc-800 flex items-center justify-center active:scale-95 transition cursor-pointer"
          >
            <SkipForward size={34} fill="currentColor" />
          </button>
        </div>
      </div>
    </div>
  );
}
