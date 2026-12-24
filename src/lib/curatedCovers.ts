// Crisp, zero-weight Spotify-style SVG graphic covers for all curated playlists, mixes,
// charts, releases, genres, moods, languages, and regional hubs.
// Works seamlessly in <img> tags across Web, Windows, and Android with instant offline loading.

type CoverMotif = "rings" | "bars" | "diagonal" | "dots" | "arc";

interface CoverSpec {
  kicker: string;
  title: string;
  subtitle?: string;
  bg1: string;
  bg2: string;
  accent: string;
  tag?: string;
  motif?: CoverMotif;
}

const COVER_SPECS: Record<string, CoverSpec> = {
  // ===== Charts & Countries =====
  "global-top-50": {
    kicker: "AEROMUSIC CHARTS",
    title: "Top 50",
    subtitle: "GLOBAL",
    bg1: "#1e1b4b",
    bg2: "#5b21b6",
    accent: "#38bdf8",
    tag: "WEEKLY",
    motif: "rings",
  },
  "global-viral-50": {
    kicker: "AEROMUSIC CHARTS",
    title: "Viral 50",
    subtitle: "GLOBAL",
    bg1: "#064e3b",
    bg2: "#0d9488",
    accent: "#a7f3d0",
    tag: "VIRAL",
    motif: "bars",
  },
  "chart-viral": {
    kicker: "AEROMUSIC CHARTS",
    title: "Viral 50",
    subtitle: "GLOBAL",
    bg1: "#064e3b",
    bg2: "#0d9488",
    accent: "#a7f3d0",
    tag: "VIRAL",
    motif: "bars",
  },
  "chart-india": {
    kicker: "AEROMUSIC CHARTS",
    title: "Top 50",
    subtitle: "INDIA",
    bg1: "#7c2d12",
    bg2: "#be123c",
    accent: "#fbbf24",
    tag: "DESI",
    motif: "arc",
  },
  "country-india": {
    kicker: "AEROMUSIC CHARTS",
    title: "Top 50",
    subtitle: "INDIA",
    bg1: "#7c2d12",
    bg2: "#be123c",
    accent: "#fbbf24",
    tag: "DESI",
    motif: "arc",
  },
  "chart-billboard": {
    kicker: "AEROMUSIC CHARTS",
    title: "Top 50",
    subtitle: "USA",
    bg1: "#1e3a8a",
    bg2: "#9f1239",
    accent: "#93c5fd",
    tag: "BILLBOARD",
    motif: "diagonal",
  },
  "country-usa": {
    kicker: "AEROMUSIC CHARTS",
    title: "Top 50",
    subtitle: "USA",
    bg1: "#1e3a8a",
    bg2: "#9f1239",
    accent: "#93c5fd",
    tag: "USA",
    motif: "diagonal",
  },
  "country-uk": {
    kicker: "AEROMUSIC CHARTS",
    title: "Top Songs",
    subtitle: "UK",
    bg1: "#0f172a",
    bg2: "#1d4ed8",
    accent: "#f43f5e",
    tag: "UK",
    motif: "rings",
  },
  "country-japan": {
    kicker: "AEROMUSIC CHARTS",
    title: "Top Songs",
    subtitle: "JAPAN",
    bg1: "#4c0519",
    bg2: "#be185d",
    accent: "#fbcfe8",
    tag: "J-POP",
    motif: "dots",
  },
  "country-france": {
    kicker: "AEROMUSIC CHARTS",
    title: "Top Songs",
    subtitle: "FRANCE",
    bg1: "#1e1b4b",
    bg2: "#be123c",
    accent: "#e0e7ff",
    tag: "FR",
    motif: "arc",
  },
  "aero-top-20": {
    kicker: "AUDIOPHILE SELECT",
    title: "Top 20",
    subtitle: "AEROMUSIC",
    bg1: "#09090b",
    bg2: "#6d28d9",
    accent: "#e879f9",
    tag: "HI-FI",
    motif: "bars",
  },

  // ===== New Releases / Featured =====
  "friday-new-releases": {
    kicker: "FRESH DROPS",
    title: "New",
    subtitle: "FRIDAY",
    bg1: "#3b0764",
    bg2: "#0e7490",
    accent: "#67e8f9",
    tag: "NEW",
    motif: "diagonal",
  },
  "nmf-india": {
    kicker: "NEW MUSIC FRIDAY",
    title: "India",
    subtitle: "RELEASES",
    bg1: "#9a3412",
    bg2: "#831843",
    accent: "#fde047",
    tag: "FRIDAY",
    motif: "arc",
  },
  "nmf-global": {
    kicker: "NEW MUSIC FRIDAY",
    title: "Global",
    subtitle: "RELEASES",
    bg1: "#1e1b4b",
    bg2: "#0f766e",
    accent: "#5eead4",
    tag: "FRIDAY",
    motif: "rings",
  },
  "nmf-release-radar": {
    kicker: "NEW THIS FRIDAY",
    title: "Release",
    subtitle: "RADAR",
    bg1: "#052e16",
    bg2: "#4c1d95",
    accent: "#4ade80",
    tag: "RADAR",
    motif: "rings",
  },
  "nmf-love-tamil": {
    kicker: "KOLLYWOOD ROMANCE",
    title: "Love",
    subtitle: "TAMIL",
    bg1: "#831843",
    bg2: "#be123c",
    accent: "#fecdd3",
    tag: "MELODY",
    motif: "dots",
  },
  "nmf-tamil": {
    kicker: "KOLLYWOOD FRESH",
    title: "Tamil",
    subtitle: "NEW HITS",
    bg1: "#4c1d95",
    bg2: "#0f766e",
    accent: "#5eead4",
    tag: "FRESH",
    motif: "bars",
  },
  "nmf-malayalam": {
    kicker: "MOLLYWOOD FRESH",
    title: "Malayalam",
    subtitle: "NEW HITS",
    bg1: "#064e3b",
    bg2: "#1d4ed8",
    accent: "#6ee7b7",
    tag: "FRESH",
    motif: "arc",
  },

  // ===== Made for You & Mixes =====
  "discover-weekly": {
    kicker: "MADE FOR YOU",
    title: "Discover",
    subtitle: "WEEKLY",
    bg1: "#2e1065",
    bg2: "#701a75",
    accent: "#fde047",
    tag: "FRESH",
    motif: "dots",
  },
  "made-discover-weekly": {
    kicker: "MADE FOR YOU",
    title: "Discover",
    subtitle: "WEEKLY",
    bg1: "#2e1065",
    bg2: "#701a75",
    accent: "#fde047",
    tag: "FRESH",
    motif: "dots",
  },
  "release-radar": {
    kicker: "NEW THIS FRIDAY",
    title: "Release",
    subtitle: "RADAR",
    bg1: "#052e16",
    bg2: "#4c1d95",
    accent: "#4ade80",
    tag: "NEW",
    motif: "rings",
  },
  "made-release-radar": {
    kicker: "NEW THIS FRIDAY",
    title: "Release",
    subtitle: "RADAR",
    bg1: "#052e16",
    bg2: "#4c1d95",
    accent: "#4ade80",
    tag: "NEW",
    motif: "rings",
  },
  "daylist": {
    kicker: "EVOLVES WITH YOU",
    title: "daylist",
    subtitle: "MIX",
    bg1: "#4c1d95",
    bg2: "#db2777",
    accent: "#fde68a",
    tag: "LIVE",
    motif: "arc",
  },
  "made-daily-mix-1": {
    kicker: "MADE FOR YOU",
    title: "Mix 01",
    subtitle: "DAILY",
    bg1: "#0c4a6e",
    bg2: "#312e81",
    accent: "#38bdf8",
    tag: "01",
    motif: "bars",
  },
  "made-daily-mix-2": {
    kicker: "MADE FOR YOU",
    title: "Mix 02",
    subtitle: "DAILY",
    bg1: "#581c87",
    bg2: "#831843",
    accent: "#f472b6",
    tag: "02",
    motif: "diagonal",
  },
  "mix-hype": {
    kicker: "HIGH ENERGY MIX",
    title: "Hype",
    subtitle: "ENERGY",
    bg1: "#991b1b",
    bg2: "#ea580c",
    accent: "#fde047",
    tag: "BOOST",
    motif: "diagonal",
  },
  "mix-quiet": {
    kicker: "CALM & UNPLUGGED",
    title: "Quiet",
    subtitle: "ACOUSTIC",
    bg1: "#1e293b",
    bg2: "#0f766e",
    accent: "#99f6e4",
    tag: "CHILL",
    motif: "rings",
  },
  "mix-workout": {
    kicker: "GYM & CARDIO",
    title: "Workout",
    subtitle: "POWER",
    bg1: "#450a0a",
    bg2: "#b91c1c",
    accent: "#fca5a5",
    tag: "SWEAT",
    motif: "bars",
  },
  "mix-soft": {
    kicker: "GENTLE MELODIES",
    title: "Soft",
    subtitle: "VIBES",
    bg1: "#312e81",
    bg2: "#701a75",
    accent: "#e9d5ff",
    tag: "CALM",
    motif: "dots",
  },

  // ===== Genres =====
  "genre-pop": {
    kicker: "GENRE ESSENTIALS",
    title: "Pop",
    subtitle: "HITS",
    bg1: "#831843",
    bg2: "#db2777",
    accent: "#fbcfe8",
    tag: "POP",
    motif: "dots",
  },
  "genre-rock": {
    kicker: "GENRE ESSENTIALS",
    title: "Rock",
    subtitle: "ANTHEMS",
    bg1: "#18181b",
    bg2: "#991b1b",
    accent: "#fca5a5",
    tag: "ROCK",
    motif: "diagonal",
  },
  "genre-hiphop": {
    kicker: "GENRE ESSENTIALS",
    title: "Hip-Hop",
    subtitle: "RAP",
    bg1: "#1c1917",
    bg2: "#a16207",
    accent: "#fde047",
    tag: "BEATS",
    motif: "bars",
  },
  "genre-edm": {
    kicker: "GENRE ESSENTIALS",
    title: "EDM",
    subtitle: "DANCE",
    bg1: "#0f172a",
    bg2: "#06b6d4",
    accent: "#a5f3fc",
    tag: "DROP",
    motif: "bars",
  },
  "genre-synthpop": {
    kicker: "RETRO FUTURISM",
    title: "Synthwave",
    subtitle: "NEON",
    bg1: "#2e1065",
    bg2: "#be185d",
    accent: "#22d3ee",
    tag: "RETRO",
    motif: "diagonal",
  },
  "genre-lofi": {
    kicker: "CHILL & STUDY",
    title: "Lo-Fi",
    subtitle: "BEATS",
    bg1: "#1e1b4b",
    bg2: "#334155",
    accent: "#c4b5fd",
    tag: "STUDY",
    motif: "dots",
  },
  "genre-indie": {
    kicker: "GENRE ESSENTIALS",
    title: "Indie",
    subtitle: "ALT",
    bg1: "#134e4a",
    bg2: "#4d7c0f",
    accent: "#d9f99d",
    tag: "INDIE",
    motif: "arc",
  },
  "genre-electronic": {
    kicker: "GENRE ESSENTIALS",
    title: "Electronic",
    subtitle: "PULSE",
    bg1: "#020617",
    bg2: "#4f46e5",
    accent: "#67e8f9",
    tag: "CLUB",
    motif: "rings",
  },
  "genre-workout": {
    kicker: "NO EXCUSES",
    title: "Beast",
    subtitle: "MODE",
    bg1: "#7f1d1d",
    bg2: "#18181b",
    accent: "#fb923c",
    tag: "GYM",
    motif: "diagonal",
  },
  "genre-acoustic": {
    kicker: "UNPLUGGED",
    title: "Acoustic",
    subtitle: "CHILL",
    bg1: "#451a03",
    bg2: "#0f766e",
    accent: "#fde68a",
    tag: "WARM",
    motif: "arc",
  },

  // ===== Languages & Regional =====
  "lang-english": {
    kicker: "LANGUAGE HUB",
    title: "English",
    subtitle: "GLOBAL",
    bg1: "#1e3a8a",
    bg2: "#4f46e5",
    accent: "#bfdbfe",
    tag: "EN",
    motif: "rings",
  },
  "lang-spanish": {
    kicker: "LANGUAGE HUB",
    title: "Spanish",
    subtitle: "LATIN",
    bg1: "#9a3412",
    bg2: "#ca8a04",
    accent: "#fef08a",
    tag: "ES",
    motif: "arc",
  },
  "lang-kpop": {
    kicker: "SEOUL SOUND",
    title: "K-Pop",
    subtitle: "TRENDING",
    bg1: "#581c87",
    bg2: "#ec4899",
    accent: "#fbcfe8",
    tag: "KR",
    motif: "dots",
  },
  "lang-jpop": {
    kicker: "TOKYO SOUND",
    title: "J-Pop",
    subtitle: "ANIME",
    bg1: "#4c0519",
    bg2: "#e11d48",
    accent: "#fecdd3",
    tag: "JP",
    motif: "rings",
  },
  "lang-hindi": {
    kicker: "BOLLYWOOD",
    title: "Hindi",
    subtitle: "HITS",
    bg1: "#7c2d12",
    bg2: "#b45309",
    accent: "#fde68a",
    tag: "HI",
    motif: "arc",
  },
  "lang-tamil": {
    kicker: "KOLLYWOOD",
    title: "Tamil",
    subtitle: "HITS",
    bg1: "#4c1d95",
    bg2: "#0f766e",
    accent: "#5eead4",
    tag: "TA",
    motif: "bars",
  },
  "lang-telugu": {
    kicker: "TOLLYWOOD",
    title: "Telugu",
    subtitle: "HITS",
    bg1: "#881337",
    bg2: "#7e22ce",
    accent: "#fda4af",
    tag: "TE",
    motif: "diagonal",
  },
  "lang-malayalam": {
    kicker: "MOLLYWOOD",
    title: "Malayalam",
    subtitle: "HITS",
    bg1: "#064e3b",
    bg2: "#1e3a8a",
    accent: "#6ee7b7",
    tag: "ML",
    motif: "arc",
  },
  "reg-tamil": {
    kicker: "KOLLYWOOD",
    title: "Tamil",
    subtitle: "REGIONAL",
    bg1: "#4c1d95",
    bg2: "#0f766e",
    accent: "#5eead4",
    tag: "TA",
    motif: "bars",
  },
  "reg-hindi": {
    kicker: "BOLLYWOOD",
    title: "Hindi",
    subtitle: "REGIONAL",
    bg1: "#7c2d12",
    bg2: "#b45309",
    accent: "#fde68a",
    tag: "HI",
    motif: "arc",
  },
  "reg-punjabi": {
    kicker: "DESI BEATS",
    title: "Punjabi",
    subtitle: "POP",
    bg1: "#854d0e",
    bg2: "#991b1b",
    accent: "#fde047",
    tag: "PA",
    motif: "diagonal",
  },
  "reg-telugu": {
    kicker: "TOLLYWOOD",
    title: "Telugu",
    subtitle: "REGIONAL",
    bg1: "#881337",
    bg2: "#7e22ce",
    accent: "#fda4af",
    tag: "TE",
    motif: "diagonal",
  },
  "reg-malayalam": {
    kicker: "MOLLYWOOD",
    title: "Malayalam",
    subtitle: "MELODY",
    bg1: "#064e3b",
    bg2: "#1e3a8a",
    accent: "#6ee7b7",
    tag: "ML",
    motif: "arc",
  },
  "reg-kpop": {
    kicker: "SEOUL SOUND",
    title: "K-Pop",
    subtitle: "HITS",
    bg1: "#581c87",
    bg2: "#ec4899",
    accent: "#fbcfe8",
    tag: "KR",
    motif: "dots",
  },
  "reg-jpop": {
    kicker: "TOKYO SOUND",
    title: "J-Pop",
    subtitle: "HITS",
    bg1: "#4c0519",
    bg2: "#e11d48",
    accent: "#fecdd3",
    tag: "JP",
    motif: "rings",
  },
  "reg-latin": {
    kicker: "FIESTA GLOBAL",
    title: "Latin",
    subtitle: "VIBES",
    bg1: "#9a3412",
    bg2: "#be123c",
    accent: "#fde047",
    tag: "LATIN",
    motif: "arc",
  },

  // ===== Latest Trending =====
  "latest-hindi": {
    kicker: "BOLLYWOOD",
    title: "Hindi",
    subtitle: "TRENDING",
    bg1: "#7c2d12",
    bg2: "#b45309",
    accent: "#fde68a",
    motif: "arc",
  },
  "latest-tamil": {
    kicker: "KOLLYWOOD",
    title: "Tamil",
    subtitle: "TRENDING",
    bg1: "#4c1d95",
    bg2: "#0f766e",
    accent: "#5eead4",
    motif: "bars",
  },
  "latest-telugu": {
    kicker: "TOLLYWOOD",
    title: "Telugu",
    subtitle: "TRENDING",
    bg1: "#881337",
    bg2: "#7e22ce",
    accent: "#fda4af",
    motif: "diagonal",
  },
  "latest-malayalam": {
    kicker: "MOLLYWOOD",
    title: "Malayalam",
    subtitle: "TRENDING",
    bg1: "#064e3b",
    bg2: "#1e3a8a",
    accent: "#6ee7b7",
    motif: "arc",
  },

  // ===== Moods =====
  "mood-chill": {
    kicker: "MOOD PLAYLIST",
    title: "Chill",
    subtitle: "UNWIND",
    bg1: "#0f766e",
    bg2: "#1e293b",
    accent: "#99f6e4",
    tag: "MOOD",
    motif: "rings",
  },
  "mood-workout": {
    kicker: "MOOD PLAYLIST",
    title: "Workout",
    subtitle: "ENERGY",
    bg1: "#7f1d1d",
    bg2: "#c2410c",
    accent: "#fed7aa",
    tag: "MOOD",
    motif: "bars",
  },
  "mood-party": {
    kicker: "MOOD PLAYLIST",
    title: "Party",
    subtitle: "DANCE",
    bg1: "#4c1d95",
    bg2: "#be185d",
    accent: "#f9a8d4",
    tag: "MOOD",
    motif: "diagonal",
  },
  "mood-focus": {
    kicker: "MOOD PLAYLIST",
    title: "Focus",
    subtitle: "FLOW",
    bg1: "#0c4a6e",
    bg2: "#0f172a",
    accent: "#7dd3fc",
    tag: "MOOD",
    motif: "dots",
  },
  "mood-sleep": {
    kicker: "MOOD PLAYLIST",
    title: "Sleep",
    subtitle: "NIGHT",
    bg1: "#020617",
    bg2: "#312e81",
    accent: "#a5b4fc",
    tag: "MOOD",
    motif: "arc",
  },
  "mood-drive": {
    kicker: "MOOD PLAYLIST",
    title: "Drive",
    subtitle: "NIGHT",
    bg1: "#172554",
    bg2: "#581c87",
    accent: "#38bdf8",
    tag: "MOOD",
    motif: "diagonal",
  },
  "mood-romance": {
    kicker: "MOOD PLAYLIST",
    title: "Romance",
    subtitle: "LOVE",
    bg1: "#4c0519",
    bg2: "#9d174d",
    accent: "#fbcfe8",
    tag: "MOOD",
    motif: "dots",
  },
  "mood-sad": {
    kicker: "MOOD PLAYLIST",
    title: "Melancholy",
    subtitle: "REFLECT",
    bg1: "#0f172a",
    bg2: "#334155",
    accent: "#94a3b8",
    tag: "MOOD",
    motif: "rings",
  },
};

const coverUriCache = new Map<string, string>();

function escXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function renderMotif(motif: CoverMotif, accent: string): string {
  switch (motif) {
    case "bars":
      return `
  <rect x="330" y="96" width="18" height="120" rx="9" fill="${accent}" opacity="0.28"/>
  <rect x="360" y="64" width="18" height="164" rx="9" fill="${accent}" opacity="0.40"/>
  <rect x="390" y="112" width="18" height="104" rx="9" fill="${accent}" opacity="0.26"/>
  <rect x="420" y="48" width="18" height="186" rx="9" fill="${accent}" opacity="0.34"/>
  <rect x="450" y="88" width="18" height="132" rx="9" fill="${accent}" opacity="0.22"/>`;
    case "diagonal":
      return `
  <path d="M260 -20 L540 260" stroke="${accent}" stroke-width="26" stroke-opacity="0.16"/>
  <path d="M320 -20 L540 200" stroke="${accent}" stroke-width="10" stroke-opacity="0.28"/>
  <path d="M370 -20 L540 150" stroke="#ffffff" stroke-width="4" stroke-opacity="0.18"/>`;
    case "dots":
      return `
  <circle cx="360" cy="70" r="8" fill="${accent}" opacity="0.32"/>
  <circle cx="400" cy="70" r="8" fill="${accent}" opacity="0.22"/>
  <circle cx="440" cy="70" r="8" fill="${accent}" opacity="0.42"/>
  <circle cx="360" cy="110" r="8" fill="${accent}" opacity="0.18"/>
  <circle cx="400" cy="110" r="8" fill="${accent}" opacity="0.38"/>
  <circle cx="440" cy="110" r="8" fill="${accent}" opacity="0.24"/>
  <circle cx="360" cy="150" r="8" fill="${accent}" opacity="0.44"/>
  <circle cx="400" cy="150" r="8" fill="${accent}" opacity="0.20"/>
  <circle cx="440" cy="150" r="8" fill="${accent}" opacity="0.30"/>`;
    case "arc":
      return `
  <circle cx="470" cy="60" r="170" fill="none" stroke="${accent}" stroke-width="22" stroke-opacity="0.16"/>
  <circle cx="470" cy="60" r="120" fill="none" stroke="#ffffff" stroke-width="3" stroke-opacity="0.22"/>`;
    case "rings":
    default:
      return `
  <circle cx="440" cy="80" r="150" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="2"/>
  <circle cx="440" cy="80" r="220" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="2"/>`;
  }
}

export function getBrandedCuratedCover(id: string): string | null {
  const spec = COVER_SPECS[id];
  if (!spec) return null;
  if (coverUriCache.has(id)) return coverUriCache.get(id)!;

  const badge = spec.tag
    ? `<rect x="34" y="34" rx="14" ry="14" width="${Math.max(76, spec.tag.length * 14 + 34)}" height="32" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
       <text x="${34 + Math.max(76, spec.tag.length * 14 + 34) / 2}" y="55" text-anchor="middle" fill="${spec.accent}" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="13" font-weight="800" letter-spacing="2.2">${escXml(spec.tag)}</text>`
    : "";

  const len = spec.title.length;
  const titleSize = len <= 7 ? 92 : len <= 9 ? 76 : len <= 11 ? 64 : 54;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${spec.bg1}"/>
      <stop offset="100%" stop-color="${spec.bg2}"/>
    </linearGradient>
    <radialGradient id="glow" cx="85%" cy="18%" r="60%">
      <stop offset="0%" stop-color="${spec.accent}" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="${spec.accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="512" height="512" fill="url(#bg)"/>
  <rect width="512" height="512" fill="url(#glow)"/>
  ${renderMotif(spec.motif || "rings", spec.accent)}
  <circle cx="80" cy="480" r="190" fill="rgba(0,0,0,0.22)"/>
  ${badge}
  <text x="38" y="330" fill="rgba(255,255,255,0.72)" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="17" font-weight="700" letter-spacing="3.2">${escXml(spec.kicker)}</text>
  <text x="34" y="420" fill="#ffffff" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="${titleSize}" font-weight="900" letter-spacing="-3">${escXml(spec.title)}</text>
  <line x1="38" y1="446" x2="148" y2="446" stroke="${spec.accent}" stroke-width="6" stroke-linecap="round"/>
  ${spec.subtitle ? `<text x="166" y="454" fill="${spec.accent}" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="24" font-weight="800" letter-spacing="4">${escXml(spec.subtitle)}</text>` : ""}
</svg>`;

  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  coverUriCache.set(id, uri);
  return uri;
}
