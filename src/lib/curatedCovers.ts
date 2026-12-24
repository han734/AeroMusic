// Crisp, zero-weight Spotify-style SVG graphic covers for charts & signature curated playlists.
// Works seamlessly in <img> tags across Web, Windows, and Android with instant offline loading.

interface CoverSpec {
  kicker: string;
  title: string;
  subtitle?: string;
  bg1: string;
  bg2: string;
  accent: string;
  tag?: string;
}

const COVER_SPECS: Record<string, CoverSpec> = {
  "global-top-50": {
    kicker: "AEROMUSIC CHARTS",
    title: "Top 50",
    subtitle: "GLOBAL",
    bg1: "#1e1b4b",
    bg2: "#5b21b6",
    accent: "#38bdf8",
    tag: "WEEKLY",
  },
  "global-viral-50": {
    kicker: "AEROMUSIC CHARTS",
    title: "Viral 50",
    subtitle: "GLOBAL",
    bg1: "#064e3b",
    bg2: "#0d9488",
    accent: "#a7f3d0",
    tag: "VIRAL",
  },
  "chart-viral": {
    kicker: "AEROMUSIC CHARTS",
    title: "Viral 50",
    subtitle: "GLOBAL",
    bg1: "#064e3b",
    bg2: "#0d9488",
    accent: "#a7f3d0",
    tag: "VIRAL",
  },
  "chart-india": {
    kicker: "AEROMUSIC CHARTS",
    title: "Top 50",
    subtitle: "INDIA",
    bg1: "#7c2d12",
    bg2: "#be123c",
    accent: "#fbbf24",
    tag: "DESI",
  },
  "country-india": {
    kicker: "AEROMUSIC CHARTS",
    title: "Top 50",
    subtitle: "INDIA",
    bg1: "#7c2d12",
    bg2: "#be123c",
    accent: "#fbbf24",
    tag: "DESI",
  },
  "chart-billboard": {
    kicker: "AEROMUSIC CHARTS",
    title: "Top 50",
    subtitle: "USA",
    bg1: "#1e3a8a",
    bg2: "#9f1239",
    accent: "#93c5fd",
    tag: "BILLBOARD",
  },
  "country-usa": {
    kicker: "AEROMUSIC CHARTS",
    title: "Top 50",
    subtitle: "USA",
    bg1: "#1e3a8a",
    bg2: "#9f1239",
    accent: "#93c5fd",
    tag: "USA",
  },
  "country-uk": {
    kicker: "AEROMUSIC CHARTS",
    title: "Top Songs",
    subtitle: "UK",
    bg1: "#0f172a",
    bg2: "#1d4ed8",
    accent: "#f43f5e",
    tag: "UK",
  },
  "country-japan": {
    kicker: "AEROMUSIC CHARTS",
    title: "Top Songs",
    subtitle: "JAPAN",
    bg1: "#4c0519",
    bg2: "#be185d",
    accent: "#fbcfe8",
    tag: "J-POP",
  },
  "country-france": {
    kicker: "AEROMUSIC CHARTS",
    title: "Top Songs",
    subtitle: "FRANCE",
    bg1: "#1e1b4b",
    bg2: "#be123c",
    accent: "#e0e7ff",
    tag: "FR",
  },
  "aero-top-20": {
    kicker: "AUDIOPHILE SELECT",
    title: "Top 20",
    subtitle: "AEROMUSIC",
    bg1: "#09090b",
    bg2: "#6d28d9",
    accent: "#e879f9",
    tag: "HI-FI",
  },
  "discover-weekly": {
    kicker: "MADE FOR YOU",
    title: "Discover",
    subtitle: "WEEKLY",
    bg1: "#2e1065",
    bg2: "#701a75",
    accent: "#fde047",
    tag: "FRESH",
  },
  "made-discover-weekly": {
    kicker: "MADE FOR YOU",
    title: "Discover",
    subtitle: "WEEKLY",
    bg1: "#2e1065",
    bg2: "#701a75",
    accent: "#fde047",
    tag: "FRESH",
  },
  "release-radar": {
    kicker: "NEW THIS FRIDAY",
    title: "Release",
    subtitle: "RADAR",
    bg1: "#052e16",
    bg2: "#4c1d95",
    accent: "#4ade80",
    tag: "NEW",
  },
  "daylist": {
    kicker: "EVOLVES WITH YOU",
    title: "daylist",
    subtitle: "MIX",
    bg1: "#4c1d95",
    bg2: "#db2777",
    accent: "#fde68a",
    tag: "LIVE",
  },
  "made-daily-mix-1": {
    kicker: "MADE FOR YOU",
    title: "Mix 01",
    subtitle: "DAILY",
    bg1: "#0c4a6e",
    bg2: "#312e81",
    accent: "#38bdf8",
    tag: "01",
  },
  "made-daily-mix-2": {
    kicker: "MADE FOR YOU",
    title: "Mix 02",
    subtitle: "DAILY",
    bg1: "#581c87",
    bg2: "#831843",
    accent: "#f472b6",
    tag: "02",
  },
  "latest-hindi": {
    kicker: "BOLLYWOOD",
    title: "Hindi",
    subtitle: "TRENDING",
    bg1: "#7c2d12",
    bg2: "#b45309",
    accent: "#fde68a",
  },
  "latest-tamil": {
    kicker: "KOLLYWOOD",
    title: "Tamil",
    subtitle: "TRENDING",
    bg1: "#4c1d95",
    bg2: "#0f766e",
    accent: "#5eead4",
  },
  "latest-telugu": {
    kicker: "TOLLYWOOD",
    title: "Telugu",
    subtitle: "TRENDING",
    bg1: "#881337",
    bg2: "#7e22ce",
    accent: "#fda4af",
  },
  "latest-malayalam": {
    kicker: "MOLLYWOOD",
    title: "Malayalam",
    subtitle: "TRENDING",
    bg1: "#064e3b",
    bg2: "#1e3a8a",
    accent: "#6ee7b7",
  },
};

const coverUriCache = new Map<string, string>();

function escXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function getBrandedCuratedCover(id: string): string | null {
  const spec = COVER_SPECS[id];
  if (!spec) return null;
  if (coverUriCache.has(id)) return coverUriCache.get(id)!;

  const badge = spec.tag
    ? `<rect x="34" y="34" rx="14" ry="14" width="${Math.max(76, spec.tag.length * 14 + 34)}" height="32" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
       <text x="${34 + Math.max(76, spec.tag.length * 14 + 34) / 2}" y="55" text-anchor="middle" fill="${spec.accent}" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="13" font-weight="800" letter-spacing="2.2">${escXml(spec.tag)}</text>`
    : "";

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
  <circle cx="440" cy="80" r="150" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="2"/>
  <circle cx="440" cy="80" r="220" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="2"/>
  <circle cx="80" cy="480" r="190" fill="rgba(0,0,0,0.22)"/>
  ${badge}
  <text x="38" y="330" fill="rgba(255,255,255,0.72)" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="17" font-weight="700" letter-spacing="3.2">${escXml(spec.kicker)}</text>
  <text x="34" y="420" fill="#ffffff" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="96" font-weight="900" letter-spacing="-3">${escXml(spec.title)}</text>
  <line x1="38" y1="446" x2="148" y2="446" stroke="${spec.accent}" stroke-width="6" stroke-linecap="round"/>
  ${spec.subtitle ? `<text x="166" y="454" fill="${spec.accent}" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="24" font-weight="800" letter-spacing="4">${escXml(spec.subtitle)}</text>` : ""}
</svg>`;

  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  coverUriCache.set(id, uri);
  return uri;
}
