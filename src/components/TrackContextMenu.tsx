import React, { useEffect, useRef } from "react";
import { Play, ListPlus, ListStart, Heart, Share2, Download, User } from "lucide-react";
import { Track } from "../types";

export interface TrackContextMenuState {
  track: Track;
  x: number;
  y: number;
}

interface TrackContextMenuProps {
  menu: TrackContextMenuState | null;
  isLiked: boolean;
  onClose: () => void;
  onPlayNow: (track: Track) => void;
  onPlayNext: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onArtistClick?: (artistName: string) => void;
  onShareTrack?: (track: Track) => void;
  onDownloadTrack?: (track: Track) => void;
}

export default function TrackContextMenu({
  menu,
  isLiked,
  onClose,
  onPlayNow,
  onPlayNext,
  onAddToQueue,
  onAddToPlaylist,
  onToggleLike,
  onArtistClick,
  onShareTrack,
  onDownloadTrack,
}: TrackContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onOutside);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onOutside);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const { track } = menu;
  const maxX = typeof window !== "undefined" ? window.innerWidth - 220 : menu.x;
  const maxY = typeof window !== "undefined" ? window.innerHeight - 310 : menu.y;
  const left = Math.max(8, Math.min(menu.x, maxX));
  const top = Math.max(8, Math.min(menu.y, maxY));

  const itemCls =
    "w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white transition cursor-pointer text-left";

  return (
    <div
      ref={menuRef}
      role="menu"
      style={{ left, top }}
      className="fixed z-[145] w-52 rounded-xl bg-zinc-900/95 border border-white/15 backdrop-blur-2xl shadow-2xl p-1.5"
    >
      <div className="px-3 py-1.5 mb-1 border-b border-white/10">
        <div className="text-xs font-bold text-white truncate">{track.title}</div>
        <div className="text-[11px] text-zinc-400 truncate">{track.artist}</div>
      </div>

      <button type="button" role="menuitem" className={itemCls} onClick={() => { onPlayNow(track); onClose(); }}>
        <Play size={14} className="text-violet-400" />
        <span>Play Now</span>
      </button>
      <button type="button" role="menuitem" className={itemCls} onClick={() => { onPlayNext(track); onClose(); }}>
        <ListStart size={14} className="text-zinc-400" />
        <span>Play Next</span>
      </button>
      <button type="button" role="menuitem" className={itemCls} onClick={() => { onAddToQueue(track); onClose(); }}>
        <ListPlus size={14} className="text-zinc-400" />
        <span>Add to Queue</span>
      </button>
      <button type="button" role="menuitem" className={itemCls} onClick={() => { onAddToPlaylist(track); onClose(); }}>
        <ListPlus size={14} className="text-zinc-400" />
        <span>Add to Playlist</span>
      </button>
      <button type="button" role="menuitem" className={itemCls} onClick={() => { onToggleLike(track); onClose(); }}>
        <Heart size={14} className={isLiked ? "text-violet-400" : "text-zinc-400"} fill={isLiked ? "currentColor" : "none"} />
        <span>{isLiked ? "Remove from Liked" : "Save to Liked"}</span>
      </button>
      {onArtistClick && track.artist && (
        <button type="button" role="menuitem" className={itemCls} onClick={() => { onArtistClick(track.artist); onClose(); }}>
          <User size={14} className="text-zinc-400" />
          <span>Go to Artist</span>
        </button>
      )}
      {onDownloadTrack && (
        <button type="button" role="menuitem" className={itemCls} onClick={() => { onDownloadTrack(track); onClose(); }}>
          <Download size={14} className="text-zinc-400" />
          <span>Download Offline</span>
        </button>
      )}
      {onShareTrack && (
        <button type="button" role="menuitem" className={itemCls} onClick={() => { onShareTrack(track); onClose(); }}>
          <Share2 size={14} className="text-zinc-400" />
          <span>Share Track</span>
        </button>
      )}
    </div>
  );
}
