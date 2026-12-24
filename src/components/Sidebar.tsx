import { useState } from "react";
import { Home, Search, Sparkles, Music, Heart, Plus, ListMusic, Link2, Download, Radio, FolderHeart, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Playlist } from "../types";
import { getPlaceholderUrl } from "../lib/api";

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  playlists: Playlist[];
  onSelectPlaylist: (playlist: Playlist) => void;
  selectedPlaylistId: string | null;
  likedCount: number;
  downloadedCount: number;
  isWebOnly?: boolean;
  connectedDevicesCount?: number;
  onOpenConnectModal?: () => void;
}

export default function Sidebar({
  activeTab,
  setActiveTab,
  playlists,
  onSelectPlaylist,
  selectedPlaylistId,
  likedCount,
  downloadedCount,
  isWebOnly = false,
  connectedDevicesCount = 1,
  onOpenConnectModal,
}: SidebarProps) {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("aero-sidebar-collapsed") === "true";
    } catch {
      return false;
    }
  });

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("aero-sidebar-collapsed", String(next));
      } catch {}
      return next;
    });
  };

  const navBtnClass = (isActive: boolean) =>
    `flex items-center ${collapsed ? "justify-center px-2" : "gap-4 px-3"} py-2.5 rounded-lg text-sm font-semibold transition-all duration-200 cursor-pointer ${
      isActive ? "bg-zinc-800 text-white shadow-sm" : "hover:text-white hover:bg-zinc-800/30"
    }`;

  return (
    <aside
      id="spotify-sidebar"
      className={`hidden md:flex ${collapsed ? "w-[74px] p-2.5" : "w-64 p-4"} bg-zinc-900 border border-zinc-900/60 rounded-2xl flex-col gap-3.5 h-full select-none text-zinc-400 font-sans shrink-0 transition-[width,padding] duration-200`}
    >
      {/* Brand Logo + Collapse Toggle */}
      <div className={`flex items-center ${collapsed ? "flex-col gap-2 py-1" : "justify-between px-1 py-2"}`}>
        <div
          className="flex items-center gap-3 cursor-pointer min-w-0"
          onClick={() => setActiveTab("home")}
          title="AeroMusic Home"
        >
          <div className="w-10 h-10 rounded-xl overflow-hidden flex items-center justify-center border border-zinc-800/80 shadow-md shadow-violet-500/5 shrink-0 bg-zinc-950">
            <img src="/logo.png" className="w-full h-full object-cover scale-[1.02]" alt="AeroMusic Logo" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <h1 className="text-white font-extrabold text-lg tracking-tight leading-tight">
                Aero<span className="text-violet-400">Music</span>
              </h1>
              <p className="text-[10px] text-zinc-400 font-mono font-bold tracking-wider uppercase">Premium Audio</p>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={toggleCollapsed}
          className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
          title={collapsed ? "Expand sidebar" : "Shrink sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Shrink sidebar"}
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>

      {/* Main Navigation Panel */}
      <nav className={`flex flex-col gap-1 bg-zinc-900/50 ${collapsed ? "p-1.5" : "p-2.5"} rounded-xl border border-zinc-800/40`}>
        <button
          onClick={() => {
            setActiveTab("home");
            onSelectPlaylist(null as any);
          }}
          className={navBtnClass(activeTab === "home" && !selectedPlaylistId)}
          title="Home"
        >
          <Home size={18} className="shrink-0" />
          {!collapsed && <span>Home</span>}
        </button>

        <button
          onClick={() => {
            setActiveTab("search");
            onSelectPlaylist(null as any);
          }}
          className={navBtnClass(activeTab === "search")}
          title="Search"
        >
          <Search size={18} className="shrink-0" />
          {!collapsed && <span>Search</span>}
        </button>

        <button
          onClick={() => {
            setActiveTab("library");
            onSelectPlaylist(null as any);
          }}
          className={navBtnClass(activeTab === "library")}
          title="My Library"
        >
          <FolderHeart size={18} className="text-violet-400 shrink-0" />
          {!collapsed && <span>My Library</span>}
        </button>

        <button
          onClick={() => {
            setActiveTab("radio");
            onSelectPlaylist(null as any);
          }}
          className={navBtnClass(activeTab === "radio")}
          title="Radio"
        >
          <Radio size={18} className="text-emerald-400 shrink-0" />
          {!collapsed && <span>Radio</span>}
        </button>

        <button
          onClick={() => {
            setActiveTab("lyrics");
            onSelectPlaylist(null as any);
          }}
          className={navBtnClass(activeTab === "lyrics")}
          title="Lyrics Explorer"
        >
          <Music size={18} className="shrink-0" />
          {!collapsed && <span className="flex-1 text-left">Lyrics Explorer</span>}
          {!collapsed && isWebOnly && (
            <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300">APP</span>
          )}
        </button>

        <button
          onClick={() => {
            setActiveTab("spotify-import");
            onSelectPlaylist(null as any);
          }}
          className={navBtnClass(activeTab === "spotify-import")}
          title="Spotify Importer"
        >
          <Link2 size={18} className="shrink-0" />
          {!collapsed && <span className="flex-1 text-left">Spotify Importer</span>}
          {!collapsed && isWebOnly && (
            <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300">APP</span>
          )}
        </button>

        <button
          onClick={() => {
            setActiveTab("listening-room");
            onSelectPlaylist(null as any);
          }}
          className={navBtnClass(activeTab === "listening-room")}
          title="Co-Listening Room"
        >
          <Radio size={18} className="text-violet-400 shrink-0" />
          {!collapsed && <span className="flex-1 text-left">Co-Listening Room</span>}
        </button>

        <button
          onClick={() => {
            setActiveTab("wrapped");
            onSelectPlaylist(null as any);
          }}
          className={navBtnClass(activeTab === "wrapped")}
          title="AeroWrapped"
        >
          <Sparkles size={18} className="text-violet-400 shrink-0" />
          {!collapsed && (
            <span className="flex-1 text-left bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent font-extrabold">
              AeroWrapped
            </span>
          )}
          {!collapsed && isWebOnly && (
            <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300">APP</span>
          )}
        </button>
      </nav>

      {/* Your Library Box */}
      <div className={`flex-1 bg-zinc-900/50 rounded-xl border border-zinc-800/40 ${collapsed ? "p-1.5" : "p-3"} flex flex-col overflow-hidden min-h-0`}>
        <div className={`flex items-center ${collapsed ? "justify-center pb-2" : "justify-between px-1 pb-2.5"} text-xs font-mono tracking-wider text-zinc-400 uppercase`}>
          {collapsed ? (
            <button
              type="button"
              onClick={toggleCollapsed}
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition cursor-pointer"
              title="Expand My Library"
            >
              <ListMusic size={17} />
            </button>
          ) : (
            <>
              <span className="flex items-center gap-2 font-bold">
                <ListMusic size={16} />
                My Library
              </span>
              <button
                type="button"
                onClick={() => setActiveTab("library")}
                className="text-zinc-500 hover:text-white transition-colors cursor-pointer"
                title="Open My Library"
              >
                <Plus size={16} />
              </button>
            </>
          )}
        </div>

        {/* Scrollable List */}
        <div className="flex-1 overflow-y-auto pr-0.5 flex flex-col gap-1.5 custom-scrollbar">
          {/* Liked Songs */}
          <div
            onClick={() => {
              setActiveTab("home");
              const likedPlaylist: Playlist = {
                id: "liked-songs",
                name: "Liked Songs",
                description: "Your absolute favorite premium tracks, synced.",
                tracks: [],
                coverUrl: ""
              };
              onSelectPlaylist(likedPlaylist);
            }}
            title={`Liked Songs (${likedCount})`}
            className={`flex items-center ${collapsed ? "justify-center p-1" : "gap-3 p-2"} rounded-lg cursor-pointer transition-all ${
              selectedPlaylistId === "liked-songs"
                ? "bg-zinc-800 text-white"
                : "hover:bg-zinc-800/20 text-zinc-300"
            }`}
          >
            <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-indigo-700 to-purple-500 flex items-center justify-center text-white shadow-md shrink-0">
              <Heart size={16} fill={likedCount > 0 ? "white" : "none"} className={likedCount > 0 ? "text-white scale-110" : ""} />
            </div>
            {!collapsed && (
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold truncate">Liked Songs</p>
                <p className="text-xs text-zinc-500 font-mono font-medium">{likedCount} {likedCount === 1 ? "track" : "tracks"}</p>
              </div>
            )}
          </div>

          {/* Downloaded Songs */}
          <div
            onClick={() => {
              setActiveTab("home");
              const downloadedPlaylist: Playlist = {
                id: "downloaded-songs",
                name: "Downloaded Songs",
                description: "Your offline tracks stored directly on your device.",
                tracks: [],
                coverUrl: ""
              };
              onSelectPlaylist(downloadedPlaylist);
            }}
            title={`Downloaded Songs (${downloadedCount})`}
            className={`flex items-center ${collapsed ? "justify-center p-1" : "gap-3 p-2"} rounded-lg cursor-pointer transition-all ${
              selectedPlaylistId === "downloaded-songs"
                ? "bg-zinc-800 text-white"
                : "hover:bg-zinc-800/20 text-zinc-300"
            }`}
          >
            <div className="w-10 h-10 rounded-lg bg-violet-500/10 border border-violet-500/20 flex items-center justify-center text-violet-400 shadow-md shrink-0">
              <Download size={16} className="stroke-[2.5]" />
            </div>
            {!collapsed && (
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold truncate">Downloaded Songs</p>
                <p className="text-xs text-zinc-500 font-mono font-medium">{downloadedCount} {downloadedCount === 1 ? "track" : "tracks"}</p>
              </div>
            )}
          </div>

          {/* User's playlists */}
          {playlists.filter((pl) => pl.tracks && pl.tracks.length > 0).map((pl) => {
            const isSelected = selectedPlaylistId === pl.id;
            return (
              <div
                key={pl.id}
                onClick={() => {
                  setActiveTab("home");
                  onSelectPlaylist(pl);
                }}
                title={`${pl.name} (${pl.tracks.length})`}
                className={`flex items-center ${collapsed ? "justify-center p-1" : "gap-3 p-2"} rounded-lg cursor-pointer transition-all ${
                  isSelected ? "bg-zinc-800 text-white" : "hover:bg-zinc-800/20 text-zinc-300"
                }`}
              >
                <div className="w-10 h-10 rounded-lg bg-zinc-800 overflow-hidden shadow border border-zinc-700/30 shrink-0">
                  <img
                    src={getPlaceholderUrl(pl.coverUrl || pl.tracks[0]?.thumbnail || "")}
                    alt={pl.name}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                </div>
                {!collapsed && (
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold truncate">{pl.name}</p>
                    <p className="text-xs text-zinc-500 font-mono font-medium truncate">{pl.tracks.length} tracks</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* AeroConnect Multi-Device Switcher */}
      <button
        type="button"
        onClick={() => onOpenConnectModal?.()}
        className={`bg-zinc-950 hover:bg-white/[0.06] ${collapsed ? "p-2.5 items-center" : "p-3"} rounded-xl border border-white/[0.08] hover:border-white/20 flex flex-col gap-1.5 text-center transition cursor-pointer active:scale-[0.98]`}
        title={connectedDevicesCount > 1 ? `${connectedDevicesCount} devices online — Manage` : "Manage connected devices"}
      >
        {!collapsed && (
          <span className="text-[10px] tracking-wide text-zinc-500 font-bold uppercase">Device Playback</span>
        )}
        <div className="flex items-center justify-center gap-1.5 text-emerald-400 font-mono text-xs font-semibold">
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
          </span>
          {!collapsed && (connectedDevicesCount > 1 ? `${connectedDevicesCount} devices online` : "Audio Connected")}
        </div>
      </button>
    </aside>
  );
}
