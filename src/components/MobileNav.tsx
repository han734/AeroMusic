import { useState } from "react";
import { 
  Home, Search, Sparkles, Music, Radio, FolderHeart, 
  MoreHorizontal, Link2, X, SlidersHorizontal, Settings, Flame 
} from "lucide-react";

interface MobileNavProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  selectedPlaylistId: string | null;
  onClearPlaylist: () => void;
  isWebOnly?: boolean;
}

export default function MobileNav({
  activeTab,
  setActiveTab,
  selectedPlaylistId,
  onClearPlaylist,
  isWebOnly = false,
}: MobileNavProps) {
  const [showMoreSheet, setShowMoreSheet] = useState(false);

  const isMoreActive = ["radio", "lyrics", "listening-room", "wrapped", "spotify-import", "settings"].includes(activeTab);

  const handleSelectTab = (tab: string) => {
    setActiveTab(tab);
    onClearPlaylist();
    setShowMoreSheet(false);
  };

  return (
    <>
      {/* 4-Tab Streamlined Bottom Navigation Bar (Spotify / Apple Music Style) */}
      <nav
        id="mobile-bottom-nav"
        className="md:hidden pb-safe pt-1.5 bg-zinc-950/95 backdrop-blur-2xl border-t border-white/[0.07] grid grid-cols-4 px-2 select-none text-zinc-400 font-sans z-30 shrink-0 shadow-[0_-10px_25px_rgba(0,0,0,0.45)]"
      >
        {/* Tab 1: Home */}
        <button
          onClick={() => handleSelectTab("home")}
          className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer transition active:scale-95 py-1 relative ${
            activeTab === "home" && !selectedPlaylistId ? "text-violet-400 font-bold" : "hover:text-white"
          }`}
        >
          {activeTab === "home" && !selectedPlaylistId && (
            <span className="w-6 h-0.5 rounded-full bg-violet-400 mb-0.5" />
          )}
          <Home size={19} strokeWidth={activeTab === "home" && !selectedPlaylistId ? 2.5 : 2} />
          <span className="text-[10px] tracking-tight">Home</span>
        </button>

        {/* Tab 2: Search */}
        <button
          onClick={() => handleSelectTab("search")}
          className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer transition active:scale-95 py-1 relative ${
            activeTab === "search" ? "text-violet-400 font-bold" : "hover:text-white"
          }`}
        >
          {activeTab === "search" && (
            <span className="w-6 h-0.5 rounded-full bg-violet-400 mb-0.5" />
          )}
          <Search size={19} strokeWidth={activeTab === "search" ? 2.5 : 2} />
          <span className="text-[10px] tracking-tight">Search</span>
        </button>

        {/* Tab 3: Library */}
        <button
          onClick={() => handleSelectTab("library")}
          className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer transition active:scale-95 py-1 relative ${
            activeTab === "library" ? "text-violet-400 font-bold" : "hover:text-white"
          }`}
        >
          {activeTab === "library" && (
            <span className="w-6 h-0.5 rounded-full bg-violet-400 mb-0.5" />
          )}
          <FolderHeart size={19} strokeWidth={activeTab === "library" ? 2.5 : 2} />
          <span className="text-[10px] tracking-tight">Library</span>
        </button>

        {/* Tab 4: More / Explore (Sheet opener) */}
        <button
          onClick={() => setShowMoreSheet(true)}
          className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer transition active:scale-95 py-1 relative ${
            isMoreActive ? "text-violet-400 font-bold" : "hover:text-white"
          }`}
        >
          {isMoreActive && (
            <span className="w-6 h-0.5 rounded-full bg-violet-400 mb-0.5" />
          )}
          <MoreHorizontal size={19} strokeWidth={isMoreActive ? 2.5 : 2} />
          <span className="text-[10px] tracking-tight">Explore</span>
        </button>
      </nav>

      {/* iOS/Android Style Bottom Action Sheet for Secondary Features */}
      {showMoreSheet && (
        <div 
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex flex-col justify-end md:hidden anim-fade-in"
          onClick={() => setShowMoreSheet(false)}
        >
          <div 
            className="bg-zinc-900 border-t border-white/10 rounded-t-3xl px-5 pt-3 pb-5 pb-safe space-y-4 shadow-2xl animate-slide-up"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Native Drag Handle Pill */}
            <div className="w-10 h-1 rounded-full bg-zinc-700 mx-auto" />

            {/* Header */}
            <div className="flex items-center justify-between pb-2 border-b border-white/5">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-4 bg-violet-500 rounded-full" />
                <h3 className="font-extrabold text-sm text-white uppercase tracking-wider">Explore</h3>
              </div>
              <button 
                onClick={() => setShowMoreSheet(false)}
                className="w-8 h-8 rounded-full bg-zinc-800 flex items-center justify-center text-zinc-400 hover:text-white active:scale-95"
              >
                <X size={16} />
              </button>
            </div>

            {/* Feature Action Buttons Grid */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                onClick={() => handleSelectTab("radio")}
                className={`p-3.5 rounded-2xl flex items-center gap-3 transition cursor-pointer border text-left ${
                  activeTab === "radio"
                    ? "bg-emerald-600/20 border-emerald-500/50 text-white"
                    : "bg-zinc-800/60 border-white/5 text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                  <Radio size={18} />
                </div>
                <div>
                  <p className="font-bold text-xs">Radio Hub</p>
                  <p className="text-[10px] text-zinc-400">FM &amp; Personal</p>
                </div>
              </button>

              <button
                onClick={() => handleSelectTab("lyrics")}
                className={`p-3.5 rounded-2xl flex items-center gap-3 transition cursor-pointer border text-left ${
                  activeTab === "lyrics" 
                    ? "bg-violet-600/20 border-violet-500/50 text-white" 
                    : "bg-zinc-800/60 border-white/5 text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                <div className="w-9 h-9 rounded-xl bg-violet-500/20 text-violet-400 flex items-center justify-center shrink-0">
                  <Music size={18} />
                </div>
                <div>
                  <p className="font-bold text-xs">Live Lyrics</p>
                  <p className="text-[10px] text-zinc-400">{isWebOnly ? "App Only" : "Synchronized"}</p>
                </div>
              </button>

              <button
                onClick={() => handleSelectTab("listening-room")}
                className={`p-3.5 rounded-2xl flex items-center gap-3 transition cursor-pointer border text-left ${
                  activeTab === "listening-room" 
                    ? "bg-violet-600/20 border-violet-500/50 text-white" 
                    : "bg-zinc-800/60 border-white/5 text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                <div className="w-9 h-9 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center shrink-0">
                  <Radio size={18} />
                </div>
                <div>
                  <p className="font-bold text-xs">Listen Together</p>
                  <p className="text-[10px] text-zinc-400">{isWebOnly ? "App Only" : "Co-listening"}</p>
                </div>
              </button>

              <button
                onClick={() => handleSelectTab("wrapped")}
                className={`p-3.5 rounded-2xl flex items-center gap-3 transition cursor-pointer border text-left ${
                  activeTab === "wrapped" 
                    ? "bg-violet-600/20 border-violet-500/50 text-white" 
                    : "bg-zinc-800/60 border-white/5 text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                <div className="w-9 h-9 rounded-xl bg-pink-500/20 text-pink-400 flex items-center justify-center shrink-0">
                  <Sparkles size={18} />
                </div>
                <div>
                  <p className="font-bold text-xs">AeroWrapped</p>
                  <p className="text-[10px] text-zinc-400">{isWebOnly ? "App Only" : "Your Recap"}</p>
                </div>
              </button>

              <button
                onClick={() => handleSelectTab("spotify-import")}
                className={`p-3.5 rounded-2xl flex items-center gap-3 transition cursor-pointer border text-left active:scale-[0.98] ${
                  activeTab === "spotify-import" 
                    ? "bg-violet-600/20 border-violet-500/50 text-white" 
                    : "bg-zinc-800/60 border-white/5 text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                  <Link2 size={18} />
                </div>
                <div>
                  <p className="font-bold text-xs">Spotify Import</p>
                  <p className="text-[10px] text-zinc-400">{isWebOnly ? "App Only" : "Transfer"}</p>
                </div>
              </button>

              <button
                onClick={() => handleSelectTab("settings")}
                className={`col-span-2 p-3.5 rounded-2xl flex items-center gap-3 transition cursor-pointer border text-left active:scale-[0.98] ${
                  activeTab === "settings" 
                    ? "bg-violet-600/20 border-violet-500/50 text-white" 
                    : "bg-zinc-800/60 border-white/5 text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                <div className="w-9 h-9 rounded-xl bg-zinc-700/40 text-zinc-300 flex items-center justify-center shrink-0">
                  <Settings size={18} />
                </div>
                <div>
                  <p className="font-bold text-xs">App & Audio Settings</p>
                  <p className="text-[10px] text-zinc-400">Equalizer, Quality, Family Filter & Account</p>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
