import { useState, useEffect } from "react";
import { Home, Search, Bell, Users, ExternalLink, Lock, Unlock, ChevronLeft, ChevronRight, X, Cast } from "lucide-react";
import { useAllowExplicit, setAllowExplicitContent } from "../lib/contentFilter";

interface GlobalHeaderProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  currentUser: any | null;
  onLogout: () => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  privateSession: boolean;
  setPrivateSession: (val: boolean) => void;
  onUserProfileClick?: (username: string) => void;
  onSupportClick?: () => void;
  connectedDevicesCount?: number;
  onOpenConnectModal?: () => void;
}

export default function GlobalHeader({
  activeTab,
  setActiveTab,
  currentUser,
  onLogout,
  searchQuery,
  setSearchQuery,
  privateSession,
  setPrivateSession,
  onUserProfileClick,
  onSupportClick,
  connectedDevicesCount = 1,
  onOpenConnectModal,
}: GlobalHeaderProps) {
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const allowExplicit = useAllowExplicit();
  const isElectron = typeof window !== "undefined" && (
    window.navigator.userAgent.toLowerCase().includes("electron") ||
    !!(window as any).electronAPI
  );

  return (
    <header className="min-h-14 md:min-h-16 pt-safe bg-zinc-950/85 md:bg-transparent px-3.5 md:pl-6 md:pr-44 py-2 md:py-0 flex items-center justify-between gap-2 shrink-0 relative z-50 backdrop-blur-2xl md:backdrop-blur-none border-b border-white/[0.06] md:border-none app-drag">
      
      {/* Left: Navigation and Home (Desktop) OR Brand Logo (Mobile) */}
      <div className="flex items-center gap-2 app-no-drag shrink-0">
        {/* Mobile Brand Logo */}
        <div 
          onClick={() => setActiveTab("home")} 
          className="flex md:hidden items-center gap-2 cursor-pointer active:scale-95 transition"
        >
          <div className="w-8 h-8 rounded-xl overflow-hidden flex items-center justify-center border border-white/10 shadow-md shadow-violet-500/10 shrink-0 bg-zinc-950">
            <img src="/logo.png" className="w-full h-full object-cover scale-[1.02]" alt="AeroMusic Logo" />
          </div>
          {activeTab !== "search" && (
            <span className="font-extrabold text-sm tracking-tight text-white">Aero<span className="text-violet-400">Music</span></span>
          )}
        </div>

        {/* Navigation Arrows (Desktop) */}
        <div className="hidden md:flex items-center gap-1.5 mr-2">
          <button
            onClick={() => setActiveTab("home")}
            className="w-8 h-8 rounded-full bg-zinc-900/60 hover:bg-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center transition cursor-pointer border border-zinc-850/40"
            title="Go Back"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            className="w-8 h-8 rounded-full bg-zinc-900/60 text-zinc-600 flex items-center justify-center cursor-not-allowed border border-zinc-850/40 opacity-55"
            disabled
            title="Go Forward"
          >
            <ChevronRight size={16} />
          </button>
        </div>

        {/* Home Button (Desktop) */}
        <button
          onClick={() => setActiveTab("home")}
          className={`hidden md:flex w-8 h-8 rounded-full items-center justify-center transition cursor-pointer ${
            activeTab === "home"
              ? "bg-white text-black font-extrabold"
              : "bg-zinc-900/60 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-850/40"
          }`}
          title="Home"
        >
          <Home size={15} fill={activeTab === "home" ? "currentColor" : "none"} />
        </button>
      </div>

      {/* Center: Search Bar (Always visible on Desktop, visible on Mobile when on search tab or screen allows) */}
      <div className={`${activeTab === "search" ? "flex-1 mx-1 md:mx-4" : "hidden md:block flex-1 max-w-md mx-4"} app-no-drag`}>
        <div className="relative flex items-center">
          <span className="absolute left-3.5 text-zinc-400 pointer-events-none">
            <Search size={15} />
          </span>
          <input
            type="text"
            placeholder="What do you want to play?"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (activeTab !== "search") {
                setActiveTab("search");
              }
            }}
            className="w-full h-9 bg-zinc-900/90 hover:bg-zinc-850 focus:bg-zinc-900 border border-zinc-800 focus:border-violet-500/50 rounded-full pl-10 pr-10 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none transition-all shadow-inner"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-3.5 text-zinc-500 hover:text-zinc-300 p-0.5 rounded-full hover:bg-zinc-800 transition cursor-pointer flex items-center justify-center"
              title="Clear Search"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Right: Notifications, Members/Listening Room, Profile Avatar */}
      <div className="flex items-center gap-2 md:gap-3 app-no-drag shrink-0">
        {/* AeroConnect Multi-Device Button (Windows & Android) */}
        {onOpenConnectModal && (
          <button
            onClick={onOpenConnectModal}
            className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer relative active:scale-95 ${
              connectedDevicesCount > 1
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 hover:bg-emerald-500/30"
                : "bg-zinc-900/70 hover:bg-zinc-800 text-zinc-350 hover:text-white border border-white/10"
            } ${activeTab === "search" ? "hidden md:flex" : "flex"}`}
            title={connectedDevicesCount > 1 ? `AeroConnect (${connectedDevicesCount} devices online)` : "AeroConnect Devices"}
          >
            <Cast size={14} />
            {connectedDevicesCount > 1 && (
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-zinc-950" />
            )}
          </button>
        )}

        {/* Friends/Listening Room Activity Button */}
        <button
          onClick={() => setActiveTab("listening-room")}
          className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer relative active:scale-95 ${
            activeTab === "listening-room"
              ? "bg-violet-600 text-white"
              : "bg-zinc-900/70 hover:bg-zinc-800 text-zinc-350 hover:text-white border border-white/10"
          } ${activeTab === "search" ? "hidden md:flex" : "flex"}`}
          title="Listening Room"
        >
          <Users size={14} />
        </button>

        {/* Notifications Bell (Desktop) */}
        <div className="relative hidden md:block">
          <button
            onClick={() => {
              setShowProfileMenu(false);
              setShowNotifications((prev) => !prev);
            }}
            className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer border ${
              showNotifications
                ? "bg-zinc-800 text-white border-violet-500/50"
                : "bg-zinc-900/60 hover:bg-zinc-800 text-zinc-350 hover:text-white border-zinc-850/40"
            }`}
            title="What's New"
          >
            <Bell size={14} />
          </button>

          {showNotifications && (
            <>
              <div
                className="fixed inset-0 z-40 bg-transparent cursor-default"
                onClick={() => setShowNotifications(false)}
              />
              <div className="absolute right-0 mt-2.5 w-72 bg-zinc-900 border border-zinc-800 rounded-xl shadow-2xl z-50 flex flex-col text-[13px] font-sans text-zinc-200 select-none overflow-hidden">
                <div className="px-4 py-3 border-b border-zinc-800/80 flex items-center justify-between">
                  <span className="font-bold text-white text-sm">What&apos;s New</span>
                  <button
                    onClick={() => setShowNotifications(false)}
                    className="text-zinc-500 hover:text-zinc-200 p-0.5 rounded-full hover:bg-zinc-800 transition cursor-pointer"
                    title="Close"
                  >
                    <X size={13} />
                  </button>
                </div>
                <div className="px-4 py-8 flex flex-col items-center justify-center text-center">
                  <div className="w-10 h-10 rounded-full bg-zinc-800/80 border border-white/5 flex items-center justify-center text-zinc-400 mb-3">
                    <Bell size={18} />
                  </div>
                  <div className="font-semibold text-zinc-100 text-xs">You&apos;re all caught up</div>
                  <div className="text-[11px] text-zinc-500 mt-1 leading-relaxed">
                    No new notifications or announcements right now.
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* User Profile Widget */}
        <div className="relative">
          <button
            onClick={() => {
              setShowNotifications(false);
              setShowProfileMenu((prev) => !prev);
            }}
            className={`flex items-center gap-2 bg-zinc-900/70 hover:bg-zinc-800 border ${
              privateSession ? "border-blue-500/50 hover:border-blue-400" : "border-white/10 hover:border-zinc-750"
            } p-1 rounded-full text-xs font-semibold cursor-pointer transition select-none hover:scale-105 active:scale-95`}
          >
            <div className="w-6 h-6 rounded-full overflow-hidden border border-zinc-750 bg-zinc-800 shrink-0 flex items-center justify-center text-sm relative">
              {currentUser?.avatar.startsWith("data:image") ? (
                <img
                  src={currentUser.avatar}
                  alt=""
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                currentUser?.avatar || "🎧"
              )}
              {privateSession && (
                <div className="absolute inset-0 bg-blue-600/80 flex items-center justify-center text-white text-[10px]">
                  <Lock size={9} />
                </div>
              )}
            </div>
            {privateSession && (
              <span className="text-[9px] text-blue-400 font-mono font-bold tracking-tight px-1 uppercase">
                Private
              </span>
            )}
            <span className="hidden md:inline text-[10px] text-zinc-500 font-bold tracking-tight pr-1">▼</span>
          </button>

          {showProfileMenu && (
            <>
              {/* Overlay blocker */}
              <div
                className="fixed inset-0 z-40 bg-transparent cursor-default"
                onClick={() => setShowProfileMenu(false)}
              />

              {/* Floating Dropdown Container */}
              <div className="absolute right-0 mt-2.5 w-56 bg-zinc-800 border border-zinc-800/80 rounded-xl py-1 shadow-2xl z-50 flex flex-col text-[13px] font-sans text-zinc-200 select-none animate-in fade-in slide-in-from-top-1 duration-150">
                
                {/* Account */}
                <button
                  onClick={() => {
                    setShowProfileMenu(false);
                    if (currentUser && onUserProfileClick) {
                      onUserProfileClick(currentUser.username);
                      setActiveTab("user-profile");
                    }
                  }}
                  className="w-full text-left px-4 py-2.5 hover:bg-white/10 flex items-center justify-between transition cursor-pointer"
                >
                  <span>Account</span>
                </button>

                {/* Profile */}
                <button
                  onClick={() => {
                    setShowProfileMenu(false);
                    if (currentUser && onUserProfileClick) {
                      onUserProfileClick(currentUser.username);
                      setActiveTab("user-profile");
                    }
                  }}
                  className="w-full text-left px-4 py-2.5 hover:bg-white/10 flex items-center justify-between transition cursor-pointer"
                >
                  <span>Profile</span>
                </button>

                {/* Support */}
                <button
                  onClick={() => {
                    setShowProfileMenu(false);
                    if (onSupportClick) {
                      onSupportClick();
                    } else {
                      setActiveTab("settings");
                    }
                  }}
                  className="w-full text-left px-4 py-2.5 hover:bg-white/10 flex items-center justify-between transition cursor-pointer"
                >
                  <span>Support</span>
                  <ExternalLink size={14} className="text-zinc-400" />
                </button>

                {/* Private session */}
                <button
                  onClick={() => {
                    const nextVal = !privateSession;
                    setPrivateSession(nextVal);
                  }}
                  className="w-full text-left px-4 py-2.5 hover:bg-white/10 flex items-center justify-between transition cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <span>Private session</span>
                    {privateSession && (
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                    )}
                  </div>
                  {privateSession ? (
                    <Lock size={12} className="text-blue-400" />
                  ) : (
                    <Unlock size={12} className="text-zinc-500" />
                  )}
                </button>

                {/* Explicit content toggle */}
                <button
                  onClick={() => setAllowExplicitContent(!allowExplicit)}
                  className="w-full text-left px-4 py-2.5 hover:bg-white/10 flex items-center justify-between transition cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <span>Explicit content</span>
                    <span className={`inline-flex items-center justify-center w-3.5 h-3.5 rounded-[3px] text-[9px] font-black leading-none ${
                      allowExplicit ? "bg-zinc-600 text-white" : "bg-zinc-900 text-zinc-500 line-through"
                    }`}>
                      E
                    </span>
                  </div>
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                    allowExplicit ? "bg-violet-500/20 text-violet-300" : "bg-emerald-500/20 text-emerald-300"
                  }`}>
                    {allowExplicit ? "Allowed" : "Filtered"}
                  </span>
                </button>

                {/* Settings */}
                <button
                  onClick={() => {
                    setShowProfileMenu(false);
                    setActiveTab("settings");
                  }}
                  className="w-full text-left px-4 py-2.5 hover:bg-white/10 flex items-center justify-between transition cursor-pointer"
                >
                  <span>Settings</span>
                </button>

                {/* Log out */}
                <button
                  onClick={() => {
                    setShowProfileMenu(false);
                    onLogout();
                  }}
                  className="w-full text-left px-4 py-2.5 hover:bg-white/10 flex items-center justify-between transition cursor-pointer"
                >
                  <span>Log out</span>
                </button>

              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
