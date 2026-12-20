import { useEffect, useState } from "react";
import { motion } from "motion/react";
import {
  X,
  Sparkles,
  Loader2,
  Play,
  Heart,
  Search,
  Radio,
  Music,
  RefreshCw,
  AlertCircle
} from "lucide-react";
import { Track } from "../types";
import { FmStation } from "./RadioHub";
import { aeroFetch, getPlaceholderUrl } from "../lib/api";

interface IdentifyResult {
  method: "icy" | "audd" | "none";
  identified: { raw: string; title: string; artist: string; album?: string } | null;
  matches: Track[];
  fingerprintConfigured: boolean;
  message?: string;
}

interface FmIdentifyModalProps {
  station: FmStation;
  likedTracks: Track[];
  onToggleLike: (track: Track) => void;
  onPlayTrack: (track: Track, context: Track[]) => void;
  onClose: () => void;
}

export default function FmIdentifyModal({
  station,
  likedTracks,
  onToggleLike,
  onPlayTrack,
  onClose
}: FmIdentifyModalProps) {
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<IdentifyResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manualQuery, setManualQuery] = useState("");
  const [matches, setMatches] = useState<Track[]>([]);

  const runIdentify = async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    setMatches([]);
    try {
      const res = await aeroFetch("/api/radio/identify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        timeout: 30000,
        body: JSON.stringify({
          streamUrl: station.streamUrl,
          stationName: station.name,
          isHls: station.isHls
        })
      });
      const data = await res.json();
      if (!data?.success) {
        setError(data?.error || "Could not identify the song right now.");
      } else {
        setResult(data);
        setMatches(Array.isArray(data.matches) ? data.matches : []);
        if (data.identified?.raw) {
          setManualQuery(data.identified.raw);
        }
      }
    } catch {
      setError("Could not reach the server to check this stream.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runIdentify();
  }, [station.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleManualSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = manualQuery.trim();
    if (!q) return;
    setSearching(true);
    setError(null);
    try {
      const res = await aeroFetch(`/api/search?q=${encodeURIComponent(q)}&limit=10`, { timeout: 20000 });
      const data = await res.json();
      const tracks = Array.isArray(data?.tracks)
        ? data.tracks
        : Array.isArray(data?.results)
        ? data.results
        : Array.isArray(data)
        ? data
        : [];
      setMatches(tracks);
      if (tracks.length === 0) {
        setError(`No matches found in AeroMusic for "${q}".`);
      }
    } catch {
      setError("Search failed. Please try again.");
    } finally {
      setSearching(false);
    }
  };

  const isLiked = (t: Track) =>
    likedTracks.some(
      (l) =>
        l.id === t.id ||
        (l.title?.toLowerCase().trim() === t.title?.toLowerCase().trim() &&
          l.artist?.toLowerCase().trim() === t.artist?.toLowerCase().trim())
    );

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: 16 }}
        transition={{ duration: 0.22 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[85vh] flex flex-col bg-zinc-950 border border-violet-500/35 rounded-3xl shadow-2xl overflow-hidden text-white"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800/80 bg-gradient-to-r from-violet-950/60 to-zinc-950">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-violet-500/20 border border-violet-400/30 flex items-center justify-center text-violet-300 shrink-0">
              <Sparkles size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-white">Identify Playing Song</h3>
              <p className="text-[11px] text-zinc-400 truncate flex items-center gap-1">
                <Radio size={10} className="shrink-0" />
                <span className="truncate">{station.name}</span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={runIdentify}
              disabled={loading}
              className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800 transition cursor-pointer disabled:opacity-40"
              title="Re-scan stream"
            >
              <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800 transition cursor-pointer"
              title="Close"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-10 gap-3 text-center">
              <div className="relative">
                <div className="w-16 h-16 rounded-full bg-violet-500/20 border border-violet-400/40 flex items-center justify-center animate-pulse">
                  <Loader2 size={28} className="animate-spin text-violet-300" />
                </div>
              </div>
              <div>
                <p className="text-sm font-bold text-white">Listening to live stream...</p>
                <p className="text-xs text-zinc-400 mt-1">
                  Checking broadcast metadata &amp; cross-checking AeroMusic catalog
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Detected Song Card */}
              {result?.identified && (
                <div className="bg-emerald-500/10 border border-emerald-400/35 rounded-2xl p-4 flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/20 flex items-center justify-center text-emerald-300 shrink-0 mt-0.5">
                    <Music size={18} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="inline-block text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold mb-1">
                      {result.method === "audd" ? "Audio Fingerprint" : "Live Stream Metadata"}
                    </span>
                    <p className="text-sm font-extrabold text-white truncate">
                      {result.identified.title}
                    </p>
                    {result.identified.artist && (
                      <p className="text-xs text-emerald-200/80 truncate">
                        {result.identified.artist}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Info / Error banner */}
              {(error || result?.message) && (
                <div className="flex items-start gap-2.5 bg-amber-500/10 border border-amber-400/30 text-amber-200 px-3.5 py-3 rounded-xl text-xs">
                  <AlertCircle size={15} className="shrink-0 text-amber-400 mt-0.5" />
                  <span>{error || result?.message}</span>
                </div>
              )}

              {/* Editable Cross-Check Search Bar */}
              <form onSubmit={handleManualSearch} className="flex items-center gap-2 bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2">
                <Search size={15} className="text-zinc-500 shrink-0" />
                <input
                  type="text"
                  value={manualQuery}
                  onChange={(e) => setManualQuery(e.target.value)}
                  placeholder="Search song or artist in AeroMusic..."
                  className="w-full bg-transparent text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={searching || !manualQuery.trim()}
                  className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {searching ? <Loader2 size={13} className="animate-spin" /> : "Search"}
                </button>
              </form>

              {/* Catalog Matches */}
              {matches.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-bold px-1">
                    Matches in AeroMusic ({matches.length})
                  </p>
                  {matches.map((track, idx) => {
                    const liked = isLiked(track);
                    return (
                      <div
                        key={`${track.id}-${idx}`}
                        className="flex items-center gap-3 p-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800/80 hover:bg-zinc-800/80 hover:border-zinc-700 transition"
                      >
                        <img
                          src={track.thumbnail || getPlaceholderUrl(track.title)}
                          alt={track.title}
                          className="w-11 h-11 rounded-lg object-cover bg-zinc-800 shrink-0"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).src = getPlaceholderUrl(track.title);
                          }}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-white truncate">{track.title}</p>
                          <p className="text-xs text-zinc-400 truncate">
                            {track.artist}
                            {track.duration ? ` • ${track.duration}` : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => onToggleLike(track)}
                            className={`p-2 rounded-lg transition cursor-pointer ${
                              liked ? "text-rose-400 bg-rose-500/15" : "text-zinc-400 hover:text-rose-400 hover:bg-zinc-800"
                            }`}
                            title={liked ? "Unlike" : "Save to Likes"}
                          >
                            <Heart size={15} className={liked ? "fill-rose-400 text-rose-400" : ""} />
                          </button>
                          <button
                            onClick={() => {
                              onPlayTrack(track, matches);
                              onClose();
                            }}
                            className="p-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white transition cursor-pointer"
                            title="Play in AeroMusic (stops FM)"
                          >
                            <Play size={14} className="fill-white" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
