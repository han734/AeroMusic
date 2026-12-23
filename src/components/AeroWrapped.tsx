import React, { useState, useEffect } from "react";
import { Sparkles, Play, Pause, Award, Disc, User, Music, Share2, Clock, Check, RotateCcw } from "lucide-react";
import { Track, ListeningStats, UserProfile } from "../types";
import { getPlaceholderUrl } from "../lib/api";

interface AeroWrappedProps {
  onTrackSelect: (track: Track, context: Track[]) => void;
  tracksContext: Track[];
  currentTrack: Track | null;
  isPlaying: boolean;
  onPlayPauseToggle: () => void;
  currentUser?: UserProfile | null;
  onResetStats?: () => Promise<void> | void;
}

export default function AeroWrapped({
  onTrackSelect,
  tracksContext,
  currentTrack,
  isPlaying,
  onPlayPauseToggle,
  currentUser,
  onResetStats,
}: AeroWrappedProps) {
  const [stats, setStats] = useState<ListeningStats | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  // Load stats from localStorage scoped to the logged-in user account, with cloud profile fallback
  const loadStats = () => {
    try {
      const key = currentUser?.username ? `aero-listening-stats_${currentUser.username}` : "aero-listening-stats_guest";
      const statsJson = localStorage.getItem(key) || (!currentUser ? localStorage.getItem("aero-listening-stats") : null);
      const localStats: ListeningStats | null = statsJson ? JSON.parse(statsJson) : null;
      const cloudStats: ListeningStats | null = currentUser?.listeningStats || null;

      if (localStats && cloudStats) {
        const localReset = Number(localStats.statsResetAt) || 0;
        const cloudReset = Number(cloudStats.statsResetAt) || 0;
        if (cloudReset > localReset) {
          localStorage.setItem(key, JSON.stringify(cloudStats));
          setStats({
            totalDuration: cloudStats.totalDuration || 0,
            statsResetAt: cloudReset,
            songPlays: cloudStats.songPlays || {},
            artistPlays: cloudStats.artistPlays || {},
            genrePlays: cloudStats.genrePlays || {},
          });
          return;
        }
        if (localReset > cloudReset) {
          setStats({
            totalDuration: localStats.totalDuration || 0,
            statsResetAt: localReset,
            songPlays: localStats.songPlays || {},
            artistPlays: localStats.artistPlays || {},
            genrePlays: localStats.genrePlays || {},
          });
          return;
        }
        const useCloudDuration = (cloudStats.totalDuration || 0) > (localStats.totalDuration || 0);
        setStats({
          totalDuration: useCloudDuration ? cloudStats.totalDuration : localStats.totalDuration,
          statsResetAt: Math.max(localReset, cloudReset) || undefined,
          songPlays: { ...(cloudStats.songPlays || {}), ...(localStats.songPlays || {}) },
          artistPlays: { ...(cloudStats.artistPlays || {}), ...(localStats.artistPlays || {}) },
          genrePlays: { ...(cloudStats.genrePlays || {}), ...(localStats.genrePlays || {}) },
        });
      } else if (localStats || cloudStats) {
        const src = (localStats || cloudStats)!;
        setStats({
          totalDuration: src.totalDuration || 0,
          songPlays: src.songPlays || {},
          artistPlays: src.artistPlays || {},
          genrePlays: src.genrePlays || {},
        });
      } else {
        setStats(null);
      }
    } catch (e) {
      console.error("Failed to load listening stats:", e);
    }
  };

  useEffect(() => {
    loadStats();
    // Poll stats every 2 seconds to make it truly real-time
    const interval = setInterval(loadStats, 2000);
    return () => clearInterval(interval);
  }, [currentUser?.username, currentUser?.listeningStats]);

  const totalSec = Math.max(0, Math.floor(stats?.totalDuration || 0));
  const totalHours = Math.floor(totalSec / 3600);
  const totalMinutes = Math.floor((totalSec % 3600) / 60);
  const totalSecondsRemainder = totalSec % 60;

  // Compute top songs safely
  const topSongs = stats?.songPlays
    ? Object.values(stats.songPlays)
        .filter((s) => s && s.title && (s.count || 0) > 0)
        .sort((a, b) => (b.count || 0) - (a.count || 0))
        .slice(0, 5)
    : [];

  // Compute top artists safely
  const topArtists = stats?.artistPlays
    ? Object.entries(stats.artistPlays)
        .filter(([name, count]) => name && name !== "Unknown Artist" && (count || 0) > 0)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5)
    : [];

  // Compute top genres/languages safely (hide generic "Music" placeholder if real genres exist)
  const allGenres = stats?.genrePlays
    ? Object.entries(stats.genrePlays)
        .filter(([name, count]) => name && (count || 0) > 0)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count)
    : [];
  const specificGenres = allGenres.filter((g) => !["music", "audio track", "unknown"].includes(g.name.toLowerCase()));
  const topGenres = (specificGenres.length > 0 ? specificGenres : allGenres).slice(0, 5);

  const maxGenreCount = topGenres.length > 0 ? topGenres[0].count : 1;

  // Handle playing or toggling a top song directly from the stats page
  const handlePlaySong = (song: any) => {
    if (currentTrack && currentTrack.id === song.id) {
      onPlayPauseToggle();
      return;
    }
    const queueTracks: Track[] = topSongs.map((s) => ({
      id: s.id,
      title: s.title,
      artist: s.artist,
      album: s.album || "Unknown Album",
      thumbnail: s.thumbnail || "",
      duration: (s as any).duration || "3:00",
      genre: s.genre || "Music"
    }));
    const target = queueTracks.find((t) => t.id === song.id) || queueTracks[0];
    if (target) {
      onTrackSelect(target, queueTracks);
    }
  };

  const handleCopyStats = async () => {
    if (!stats) return;
    const topSongText = topSongs.length > 0 ? `🎵 Top Song: ${topSongs[0].title} by ${topSongs[0].artist}` : "";
    const topArtistText = topArtists.length > 0 ? `🎙️ Top Artist: ${topArtists[0].name}` : "";
    const topGenreText = topGenres.length > 0 ? `🎧 Top Language/Genre: ${topGenres[0].name}` : "";
    const timeLabel = totalHours > 0 ? `${totalHours}h ${totalMinutes}m ${totalSecondsRemainder}s` : `${totalMinutes}m ${totalSecondsRemainder}s`;

    const userTitle = currentUser?.username ? `${currentUser.username}'s` : "My";
    const textToCopy = `✨ ${userTitle} AeroWrapped Stats ✨\n⏱️ Listened for ${timeLabel}\n${topSongText}\n${topArtistText}\n${topGenreText}\nListen on AeroMusic! 🚀`.replace(/\n{2,}/g, "\n");

    try {
      if (typeof navigator !== "undefined" && navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        const ta = document.createElement("textarea");
        ta.value = textToCopy;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.warn("Copy stats failed:", e);
    }
  };

  const hasStats = Boolean(stats && ((stats.totalDuration || 0) > 0 || Object.keys(stats.songPlays || {}).length > 0));

  if (!hasStats) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-gradient-to-br from-indigo-950/20 via-zinc-950 to-violet-950/20 text-center select-none overflow-y-auto">
        <div className="w-16 h-16 bg-violet-600/10 border border-violet-500/20 rounded-2xl flex items-center justify-center text-violet-400 mb-6 animate-bounce">
          <Sparkles size={32} />
        </div>
        <h2 className="text-2xl font-black text-white tracking-tight mb-2">
          {currentUser?.username ? `${currentUser.username}'s` : "Your"} AeroWrapped is Cooking!
        </h2>
        <p className="text-zinc-400 text-sm max-w-sm leading-relaxed mb-6">
          We track your listening time and song play counts in real-time. Start spinning some tracks on the homepage or search, and your stats will appear here instantly!
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-8 bg-gradient-to-br from-zinc-950 via-zinc-950 to-indigo-950/40 select-none custom-scrollbar">
      
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 mb-8">
        <div>
          <div className="flex items-center gap-2 text-violet-400 font-mono text-xs font-bold tracking-widest uppercase mb-1">
            <Sparkles size={14} className="animate-pulse" />
            <span>Real-time Listening Insights</span>
          </div>
          <h2 className="text-3xl font-black text-white tracking-tight">
            {currentUser?.username ? `${currentUser.username}'s` : "Your"} Aero<span className="text-violet-400">Wrapped</span>
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onResetStats && (
            confirmingReset ? (
              <div className="flex items-center gap-1.5 bg-red-500/10 border border-red-500/30 rounded-full px-3 py-1.5">
                <span className="text-[11px] font-semibold text-red-300">Clear all stats?</span>
                <button
                  type="button"
                  disabled={isResetting}
                  onClick={async () => {
                    setIsResetting(true);
                    try {
                      await onResetStats();
                      setStats({ totalDuration: 0, songPlays: {}, artistPlays: {}, genrePlays: {}, statsResetAt: Date.now() });
                    } finally {
                      setIsResetting(false);
                      setConfirmingReset(false);
                    }
                  }}
                  className="text-[11px] font-bold text-white bg-red-500 hover:bg-red-400 px-2.5 py-0.5 rounded-full cursor-pointer transition disabled:opacity-50"
                >
                  {isResetting ? "Clearing..." : "Yes"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingReset(false)}
                  className="text-[11px] font-semibold text-zinc-400 hover:text-white px-2 py-0.5 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingReset(true)}
                className="flex items-center gap-1.5 bg-zinc-900 hover:bg-red-500/10 border border-zinc-800 hover:border-red-500/30 text-zinc-400 hover:text-red-300 font-semibold text-xs px-3.5 py-2.5 rounded-full transition cursor-pointer"
              >
                <RotateCcw size={13} />
                <span>Reset Stats</span>
              </button>
            )
          )}
          <button
            onClick={handleCopyStats}
            className="flex items-center gap-2 bg-white text-black font-semibold text-xs px-4 py-2.5 rounded-full hover:scale-105 transition shadow active:scale-95 cursor-pointer"
          >
            {copied ? (
              <>
                <Check size={14} className="text-green-600" />
                <span>Copied to Clipboard!</span>
              </>
            ) : (
              <>
                <Share2 size={14} />
                <span>Share Insights</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main Stats Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
        
        {/* Card 1: Hero Listened Minutes */}
        <div className="bg-gradient-to-br from-violet-600 to-indigo-600 rounded-3xl p-6 text-white shadow-lg flex flex-col justify-between relative overflow-hidden h-64 md:h-auto">
          {/* Glass design decoration */}
          <div className="absolute -right-10 -top-10 w-40 h-40 bg-white/10 rounded-full blur-2xl pointer-events-none" />
          <div className="absolute -left-10 -bottom-10 w-44 h-44 bg-black/10 rounded-full blur-2xl pointer-events-none" />
          
          <div className="relative z-10">
            <div className="w-10 h-10 bg-white/15 rounded-xl flex items-center justify-center mb-6">
              <Clock size={20} />
            </div>
            <span className="text-xs font-mono font-bold tracking-wider opacity-85 uppercase">Listening Time</span>
            <div className="text-3xl sm:text-4xl xl:text-[2.6rem] font-black tracking-tight mt-2 flex items-baseline gap-x-2 gap-y-1 flex-wrap leading-none">
              {totalHours > 0 && (
                <span className="whitespace-nowrap inline-flex items-baseline gap-0.5">
                  <span>{totalHours}</span>
                  <span className="text-lg font-medium opacity-85">h</span>
                </span>
              )}
              <span className="whitespace-nowrap inline-flex items-baseline gap-0.5">
                <span>{totalMinutes}</span>
                <span className="text-lg font-medium opacity-85">m</span>
              </span>
              <span className="whitespace-nowrap inline-flex items-baseline gap-0.5">
                <span>{totalSecondsRemainder}</span>
                <span className="text-lg font-medium opacity-85">s</span>
              </span>
            </div>
          </div>
          <p className="text-xs opacity-75 leading-relaxed relative z-10 mt-6">
            Every second counts! Keep vibing to your favorite tracks to see this count grow in real-time.
          </p>
        </div>

        {/* Card 2: Interactive Top Songs */}
        <div className="bg-zinc-900/60 border border-zinc-800/80 backdrop-blur rounded-3xl p-6 shadow-md lg:col-span-2">
          <div className="flex items-center gap-2 mb-4">
            <Award size={18} className="text-violet-400" />
            <h3 className="text-md font-bold text-white">Your Top Songs</h3>
          </div>
          <div className="flex flex-col gap-3">
            {topSongs.map((song, idx) => {
              const isCurrent = currentTrack && currentTrack.id === song.id;
              return (
                <div 
                  key={song.id}
                  className={`flex items-center justify-between p-2.5 rounded-2xl border transition group ${
                    isCurrent ? "bg-violet-600/10 border-violet-500/30" : "bg-zinc-950/40 border-zinc-900/60 hover:border-zinc-800"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-5 text-center text-xs font-mono font-bold text-zinc-500">
                      #{idx + 1}
                    </span>
                    <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-zinc-800 bg-zinc-900">
                      <img
                        src={song.thumbnail ? getPlaceholderUrl(song.thumbnail) : `https://i.ytimg.com/vi/${song.id}/hqdefault.jpg`}
                        alt={song.title}
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const img = e.currentTarget;
                          if (!img.dataset.fallbackTried) {
                            img.dataset.fallbackTried = "1";
                            img.src = `https://i.ytimg.com/vi/${song.id}/hqdefault.jpg`;
                          }
                        }}
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{song.title}</p>
                      <p className="text-[10px] text-zinc-400 truncate">{song.artist}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 pl-2">
                    <span className="text-[10px] font-mono font-bold text-zinc-500 bg-zinc-900 border border-zinc-800 px-2 py-1 rounded-md">
                      {song.count} plays
                    </span>
                    <button
                      onClick={() => handlePlaySong(song)}
                      className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center shadow opacity-90 hover:opacity-100 hover:scale-105 active:scale-95 transition cursor-pointer"
                      title={isCurrent && isPlaying ? "Pause" : "Play Song Now"}
                    >
                      {isCurrent && isPlaying ? <Pause size={13} fill="black" /> : <Play size={13} fill="black" className="ml-0.5" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

      </div>

      {/* Secondary Stats Section */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
        
        {/* Card 3: Top Artists */}
        <div className="bg-zinc-900/60 border border-zinc-800/80 backdrop-blur rounded-3xl p-6 shadow-md">
          <div className="flex items-center gap-2 mb-4">
            <User size={18} className="text-violet-400" />
            <h3 className="text-md font-bold text-white">Top Artists</h3>
          </div>
          <div className="flex flex-col gap-3">
            {topArtists.map((artist, idx) => (
              <div 
                key={artist.name}
                className="flex items-center justify-between p-3 rounded-2xl bg-zinc-950/40 border border-zinc-900/60 hover:border-zinc-800 transition"
              >
                <div className="flex items-center gap-3">
                  <span className="w-5 text-center text-xs font-mono font-bold text-zinc-500">
                    #{idx + 1}
                  </span>
                  <span className="text-xs font-semibold text-white">{artist.name}</span>
                </div>
                <span className="text-[10px] font-mono text-zinc-400 bg-zinc-900 px-2.5 py-1 rounded-full">
                  {artist.count} tracks played
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Card 4: Top Genres / Languages */}
        <div className="bg-zinc-900/60 border border-zinc-800/80 backdrop-blur rounded-3xl p-6 shadow-md">
          <div className="flex items-center gap-2 mb-4">
            <Disc size={18} className="text-violet-400" />
            <h3 className="text-md font-bold text-white">Top Languages / Genres</h3>
          </div>
          <div className="flex flex-col gap-4">
            {topGenres.map((genre) => {
              const percentage = Math.round((genre.count / maxGenreCount) * 100);
              return (
                <div key={genre.name} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-zinc-200">{genre.name}</span>
                    <span className="font-mono text-zinc-500 font-medium">{genre.count} plays</span>
                  </div>
                  <div className="w-full h-2 bg-zinc-900 rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-gradient-to-r from-violet-500 to-indigo-500 rounded-full"
                      style={{ width: `${percentage}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

      </div>

      {/* Share Poster Card Display */}
      <div className="bg-gradient-to-r from-[#8a2be2]/10 via-[#4b0082]/10 to-[#0000ff]/10 border border-violet-500/20 rounded-3xl p-6 md:p-8 flex flex-col md:flex-row items-center justify-between gap-6 shadow-xl relative overflow-hidden">
        <div className="absolute right-0 bottom-0 w-60 h-60 bg-violet-600/10 rounded-full blur-3xl pointer-events-none" />
        <div className="flex flex-col md:flex-row items-center gap-5 text-center md:text-left">
          <div className="w-14 h-14 bg-gradient-to-tr from-violet-600 to-indigo-500 rounded-2xl flex items-center justify-center text-white shadow-lg shadow-violet-500/20">
            <Sparkles size={24} className="animate-pulse" />
          </div>
          <div>
            <h4 className="text-md font-extrabold text-white">Share Your Sound Profile</h4>
            <p className="text-xs text-zinc-400 max-w-md leading-relaxed mt-1">
              Let your friends see your listening patterns on AeroMusic! Click 'Share Insights' above to copy a summary card of your stats directly.
            </p>
          </div>
        </div>
      </div>

    </div>
  );
}
