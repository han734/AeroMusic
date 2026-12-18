import React from "react";
import {
  Play,
  Download,
  Radio,
  Music,
  Sparkles,
  Shield,
  Link2,
  Languages,
  Monitor,
  Smartphone,
  ArrowRight,
  LogIn,
  Headphones,
} from "lucide-react";

interface LandingPageProps {
  onLaunchWebPlayer: () => void;
  onSignIn: () => void;
}

const WINDOWS_DOWNLOAD_URL =
  "https://github.com/han734/AeroMusic/releases/download/Initial-release/AeroMusicInstaller.exe";
const ANDROID_DOWNLOAD_URL =
  "https://github.com/han734/AeroMusic/releases/download/Initial-release/AeroMusic.apk";
const GITHUB_REPO_URL = "https://github.com/han734/AeroMusic";

const FEATURES = [
  {
    icon: Headphones,
    title: "Web Music Player (Instant)",
    desc: "Stream music, search tracks, browse curated playlists, and listen cleanly right in your browser—no install required.",
    badge: "Web + App",
    accent: "text-violet-400 bg-violet-500/10 border-violet-500/20",
  },
  {
    icon: Languages,
    title: "Live Synced Lyrics & Translation",
    desc: "Real-time karaoke lyrics with timestamp-preserved translations in 14+ languages inside the AeroMusic app.",
    badge: "App Exclusive",
    accent: "text-indigo-400 bg-indigo-500/10 border-indigo-500/20",
  },
  {
    icon: Radio,
    title: "Co-Listening Rooms",
    desc: "Create a room code, invite friends, sync playback in real time, and chat together in the desktop & mobile apps.",
    badge: "App Exclusive",
    accent: "text-fuchsia-400 bg-fuchsia-500/10 border-fuchsia-500/20",
  },
  {
    icon: Link2,
    title: "Spotify Playlist Importer",
    desc: "Bring your Spotify playlists, CSVs, or JSON exports in seconds with automatic artwork and track matching.",
    badge: "App Exclusive",
    accent: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
  },
  {
    icon: Sparkles,
    title: "AeroWrapped Insights",
    desc: "Track your listening minutes, top songs, top artists, and genres in real time across your synced profile.",
    badge: "App Exclusive",
    accent: "text-pink-400 bg-pink-500/10 border-pink-500/20",
  },
  {
    icon: Shield,
    title: "Offline Downloads & Family Filter",
    desc: "Save tracks for offline listening, export real MP3/M3U bundles, and toggle Explicit (E) content filtering.",
    badge: "App Exclusive",
    accent: "text-amber-400 bg-amber-500/10 border-amber-500/20",
  },
];

export default function LandingPage({ onLaunchWebPlayer, onSignIn }: LandingPageProps) {
  return (
    <div className="min-h-screen w-full bg-zinc-950 text-white font-sans selection:bg-violet-500/30 overflow-y-auto custom-scrollbar">
      {/* Ambient Background Glow */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <div className="absolute -top-40 left-1/4 w-[500px] h-[500px] bg-violet-600/15 rounded-full blur-[140px]" />
        <div className="absolute top-1/3 right-1/5 w-[420px] h-[420px] bg-indigo-600/10 rounded-full blur-[140px]" />
      </div>

      {/* Sticky Top Navbar */}
      <header className="sticky top-0 z-40 bg-zinc-950/80 backdrop-blur-2xl border-b border-white/[0.06]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl overflow-hidden border border-white/10 shadow-lg shadow-violet-500/15 bg-zinc-900 shrink-0">
              <img src="/logo.png" alt="AeroMusic" className="w-full h-full object-cover" />
            </div>
            <span className="font-black text-base tracking-tight">
              Aero<span className="text-violet-400">Music</span>
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-xs font-semibold text-zinc-400">
            <a href="#features" className="hover:text-white transition">Features</a>
            <a href="#downloads" className="hover:text-white transition">Download Apps</a>
            <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer" className="hover:text-white transition">GitHub</a>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              onClick={onSignIn}
              className="px-3.5 py-2 rounded-full text-xs font-bold text-zinc-200 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-white/10 transition cursor-pointer flex items-center gap-1.5"
            >
              <LogIn size={13} />
              <span>Sign In</span>
            </button>
            <button
              onClick={onLaunchWebPlayer}
              className="px-4 py-2 rounded-full text-xs font-extrabold bg-white hover:bg-zinc-100 text-black transition cursor-pointer flex items-center gap-1.5 shadow-lg shadow-white/10"
            >
              <Play size={12} fill="black" />
              <span>Web Player</span>
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 pt-14 pb-16 md:pt-24 md:pb-24 text-center">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-violet-500/10 border border-violet-500/25 text-violet-300 text-[11px] font-mono font-bold uppercase tracking-widest mb-6">
          <Sparkles size={13} />
          <span>Web Player • Windows • Android</span>
        </div>

        <h1 className="text-4xl sm:text-5xl md:text-6xl font-black tracking-tight leading-[1.08] max-w-3xl mx-auto">
          Music Without Limits.{" "}
          <span className="bg-gradient-to-r from-violet-400 via-fuchsia-400 to-indigo-400 bg-clip-text text-transparent">
            Listen Together.
          </span>
        </h1>

        <p className="text-zinc-400 text-sm sm:text-base max-w-2xl mx-auto mt-5 leading-relaxed">
          Stream millions of tracks, import your Spotify playlists, sing along with live translated lyrics, and host synchronized Co-Listening Rooms—right in your browser or on Windows and Android.
        </p>

        {/* Primary CTAs */}
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5 mt-8">
          <button
            onClick={onLaunchWebPlayer}
            className="w-full sm:w-auto px-7 py-3.5 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white font-extrabold text-sm shadow-xl shadow-violet-600/25 transition active:scale-95 cursor-pointer flex items-center justify-center gap-2"
          >
            <Play size={16} fill="white" />
            <span>Launch Web Player</span>
            <ArrowRight size={15} />
          </button>

          <button
            onClick={onSignIn}
            className="w-full sm:w-auto px-7 py-3.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-100 font-bold text-sm transition active:scale-95 cursor-pointer"
          >
            Sign In / Sync Account
          </button>
        </div>

        {/* Quick App Badges */}
        <div className="flex flex-wrap items-center justify-center gap-3 mt-6 text-xs text-zinc-400">
          <a
            href={WINDOWS_DOWNLOAD_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-zinc-900/80 hover:bg-zinc-800 border border-white/10 text-zinc-300 hover:text-white transition"
          >
            <Monitor size={13} className="text-sky-400" />
            <span>Download Windows (.exe)</span>
          </a>
          <a
            href={ANDROID_DOWNLOAD_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-zinc-900/80 hover:bg-zinc-800 border border-white/10 text-zinc-300 hover:text-white transition"
          >
            <Smartphone size={13} className="text-emerald-400" />
            <span>Download Android (.apk)</span>
          </a>
        </div>
      </section>

      {/* Features Grid */}
      <section id="features" className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-12 md:py-16">
        <div className="text-center mb-10">
          <h2 className="text-2xl sm:text-3xl font-black tracking-tight">Everything You Expect, Built Cleaner</h2>
          <p className="text-zinc-400 text-xs sm:text-sm mt-2">
            Zero ads, cross-device profile sync, and real-time social listening.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div
                key={f.title}
                className="bg-zinc-900/50 border border-white/[0.07] hover:border-violet-500/30 rounded-2xl p-5 transition backdrop-blur-sm"
              >
                <div className="flex items-center justify-between mb-4">
                  <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${f.accent}`}>
                    <Icon size={18} />
                  </div>
                  <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                    f.badge === "Web + App"
                      ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300"
                      : "bg-violet-500/10 border-violet-500/25 text-violet-300"
                  }`}>
                    {f.badge}
                  </span>
                </div>
                <h3 className="font-bold text-sm text-white mb-1.5">{f.title}</h3>
                <p className="text-xs text-zinc-400 leading-relaxed">{f.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Native Downloads Section */}
      <section id="downloads" className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-12 md:py-16">
        <div className="bg-gradient-to-br from-zinc-900/90 to-zinc-950 border border-white/10 rounded-3xl p-6 sm:p-10">
          <div className="text-center mb-8">
            <h2 className="text-2xl sm:text-3xl font-black tracking-tight">Get the Native Apps</h2>
            <p className="text-zinc-400 text-xs sm:text-sm mt-2">
              Unlock background lock-screen playback on Android, Discord Rich Presence on Windows, and offline MP3 caching.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Windows Card */}
            <div className="bg-black/40 border border-white/10 rounded-2xl p-6 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-400 flex items-center justify-center">
                    <Monitor size={20} />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-base text-white">AeroMusic for Windows</h3>
                    <p className="text-[11px] text-zinc-400">Windows 10 / 11 Installer (.exe)</p>
                  </div>
                </div>
                <ul className="text-xs text-zinc-400 space-y-1.5 pl-1">
                  <li>• Discord Rich Presence integration</li>
                  <li>• Taskbar thumbnail playback controls</li>
                  <li>• Local MP3 offline library &amp; 5-band Equalizer</li>
                </ul>
              </div>
              <a
                href={WINDOWS_DOWNLOAD_URL}
                target="_blank"
                rel="noreferrer"
                className="w-full py-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-black font-extrabold text-xs text-center transition flex items-center justify-center gap-2"
              >
                <Download size={14} />
                <span>Download AeroMusicInstaller.exe</span>
              </a>
            </div>

            {/* Android Card */}
            <div className="bg-black/40 border border-white/10 rounded-2xl p-6 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center">
                    <Smartphone size={20} />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-base text-white">AeroMusic for Android</h3>
                    <p className="text-[11px] text-zinc-400">Android APK (Mobile App)</p>
                  </div>
                </div>
                <ul className="text-xs text-zinc-400 space-y-1.5 pl-1">
                  <li>• Background &amp; lock-screen media controls</li>
                  <li>• On-device offline audio storage</li>
                  <li>• Compact edge-to-edge mobile UI</li>
                </ul>
              </div>
              <a
                href={ANDROID_DOWNLOAD_URL}
                target="_blank"
                rel="noreferrer"
                className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-extrabold text-xs text-center transition flex items-center justify-center gap-2"
              >
                <Download size={14} />
                <span>Download AeroMusic.apk</span>
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="relative z-10 border-t border-white/[0.06] py-8 px-4 sm:px-6 text-center text-xs text-zinc-500">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Music size={14} className="text-violet-400" />
            <span className="font-bold text-zinc-300">AeroMusic</span>
            <span>— Web Player, Windows &amp; Android</span>
          </div>
          <div className="flex items-center gap-4">
            <button onClick={onLaunchWebPlayer} className="hover:text-white transition cursor-pointer">
              Open Web Player
            </button>
            <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer" className="hover:text-white transition">
              GitHub Repository
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
