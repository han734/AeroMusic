import React, { useState } from "react";
import { X, Check, Plus, ListMusic } from "lucide-react";
import { Playlist, Track } from "../types";

interface AddToPlaylistModalProps {
  track: Track | null;
  playlists: Playlist[];
  onClose: () => void;
  onToggleTrackInPlaylist: (playlistId: string, track: Track) => void;
  onCreatePlaylistWithTrack: (name: string, track: Track) => void;
}

export default function AddToPlaylistModal({
  track,
  playlists,
  onClose,
  onToggleTrackInPlaylist,
  onCreatePlaylistWithTrack,
}: AddToPlaylistModalProps) {
  const [newName, setNewName] = useState("");
  const [showCreate, setShowCreate] = useState(false);

  if (!track) return null;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreatePlaylistWithTrack(trimmed, track);
    setNewName("");
    setShowCreate(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-3xl bg-zinc-950/95 border border-white/10 shadow-2xl overflow-hidden text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
          <div className="min-w-0 pr-2">
            <h2 className="text-sm font-semibold tracking-tight">Add to playlist</h2>
            <p className="text-[11px] text-white/50 truncate mt-0.5">
              {track.title} · {track.artist}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full hover:bg-white/10 text-white/60 hover:text-white transition cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-2 max-h-[60vh] overflow-y-auto custom-scrollbar">
          {!showCreate ? (
            <button
              onClick={() => setShowCreate(true)}
              className="w-full flex items-center gap-3 p-3 rounded-2xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-left transition cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-white text-black flex items-center justify-center shrink-0">
                <Plus className="w-5 h-5" />
              </div>
              <span className="text-sm font-semibold">New playlist</span>
            </button>
          ) : (
            <form onSubmit={handleCreate} className="flex items-center gap-2 p-2 rounded-2xl bg-white/[0.05] border border-white/10">
              <input
                type="text"
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Playlist name..."
                className="flex-1 bg-transparent px-2 py-1.5 text-sm text-white placeholder-white/40 focus:outline-none min-w-0"
              />
              <button
                type="submit"
                disabled={!newName.trim()}
                className="px-3.5 py-1.5 rounded-full bg-white text-black text-xs font-semibold hover:bg-white/90 disabled:opacity-40 transition cursor-pointer shrink-0"
              >
                Create
              </button>
            </form>
          )}

          {playlists.length === 0 ? (
            <p className="text-center text-xs text-white/40 py-6">
              No custom playlists yet. Create one above!
            </p>
          ) : (
            <div className="space-y-1.5 pt-1">
              {playlists.map((pl) => {
                const isIn = (pl.tracks || []).some((t) => t.id === track.id);
                return (
                  <button
                    key={pl.id}
                    onClick={() => onToggleTrackInPlaylist(pl.id, track)}
                    className={`w-full flex items-center gap-3 p-2.5 rounded-2xl border transition cursor-pointer text-left ${
                      isIn
                        ? "bg-emerald-500/15 border-emerald-400/30 hover:bg-emerald-500/20"
                        : "bg-white/[0.03] border-white/[0.06] hover:bg-white/[0.08]"
                    }`}
                  >
                    <div className="w-10 h-10 rounded-xl bg-white/[0.08] overflow-hidden flex items-center justify-center shrink-0">
                      {pl.coverUrl ? (
                        <img src={pl.coverUrl} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <ListMusic className="w-4 h-4 text-white/60" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">{pl.name}</p>
                      <p className="text-[11px] text-white/50">
                        {(pl.tracks || []).length} song{(pl.tracks || []).length === 1 ? "" : "s"}
                      </p>
                    </div>
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border transition ${
                        isIn
                          ? "bg-emerald-400 border-emerald-400 text-black"
                          : "border-white/25 text-transparent"
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
