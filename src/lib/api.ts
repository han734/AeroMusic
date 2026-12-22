import { DEFAULT_API_ENDPOINT } from "./default_endpoint";

// Client API Helper with dynamic server endpoint support for standalone APK/EXE builds.

const isLanUrl = (url: string): boolean =>
  /^https?:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.|localhost|127\.0\.0\.1)/i.test(url.trim());

export const CLOUD_API_ENDPOINT =
  (typeof import.meta !== "undefined" && (import.meta as any).env?.VITE_API_ENDPOINT) ||
  (DEFAULT_API_ENDPOINT && !isLanUrl(DEFAULT_API_ENDPOINT) ? DEFAULT_API_ENDPOINT : "") ||
  "https://aeromusic.onrender.com";

// Returns the saved API base URL or defaults to the current origin
export function getApiBaseUrl(): string {
  // 1. Check if running in Electron (where local Express backend server is running in-process)
  const isElectron = typeof window !== "undefined" && (
    window.navigator.userAgent.toLowerCase().includes("electron") ||
    !!(window as any).electronAPI
  );

  // If running in Electron, prioritize the local in-process Express server!
  if (isElectron) {
    if (window.location.port === "5173") {
      return "http://localhost:3000";
    }
    return "";
  }

  // 2. Check localStorage for user-configured endpoint
  try {
    const saved = localStorage.getItem("aero-api-endpoint");
    if (saved) {
      // Auto-migrate stale local LAN IPs on Android/mobile back to the public HTTPS backend
      const isMobile = typeof window !== "undefined" && (!!(window as any).Capacitor || /Android|iPhone|iPad|iPod/i.test(window.navigator.userAgent));
      if (isMobile && isLanUrl(saved)) {
        localStorage.removeItem("aero-api-endpoint");
        return CLOUD_API_ENDPOINT;
      }
      return saved;
    }
  } catch (e) {
    // Ignore localStorage failures
  }

  // 3. If running in development browser (Vite port 5173), automatically fallback to local backend server port
  if (typeof window !== "undefined" && window.location.port === "5173") {
    return "http://localhost:3000";
  }

  // 4. Same-origin optimization when browsing the hosted web app directly (avoids CORS preflight overhead)
  if (typeof window !== "undefined" && window.location.origin === CLOUD_API_ENDPOINT) {
    return "";
  }

  // 5. Check if running on Android/iOS Capacitor or mobile WebView
  const isCapacitorOrMobile = typeof window !== "undefined" && (
    !!(window as any).Capacitor ||
    window.location.protocol === "file:" ||
    /Android|iPhone|iPad|iPod/i.test(window.navigator.userAgent)
  );

  // 5. Default to public HTTPS cloud server for standalone mobile builds (never trap mobile on a LAN IP)
  if (isCapacitorOrMobile) {
    return CLOUD_API_ENDPOINT;
  }
  const endpointStr: string = DEFAULT_API_ENDPOINT;
  if (endpointStr && !isLanUrl(endpointStr)) {
    return endpointStr;
  }

  // 6. If running in a standard desktop browser accessing localhost directly (not inside Android WebView)
  if (typeof window !== "undefined" && !isCapacitorOrMobile && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")) {
    return "";
  }
  
  // Default to empty string (relative paths) for standard web preview
  return "";
}

export const DEFAULT_COVER_SVG = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300"><rect width="300" height="300" fill="url(%23grad)"/><defs><linearGradient id="grad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="%231e1b4b"/><stop offset="100%" stop-color="%230f172a"/></linearGradient></defs><circle cx="150" cy="150" r="60" fill="%232e1065" opacity="0.4"/><path d="M130 110 v80 c0 11-9 20-20 20 s-20-9-20-20 s9-20 20-20 c5 0 9 2 12 5 V130 l40-10 v50 c0 11-9 20-20 20 s-20-9-20-20 s9-20 20-20 c5 0 9 2 12 5 V110 Z" fill="%23a78bfa"/></svg>`;

export function getPlaceholderUrl(url: string): string {
  if (!url || url.includes("unsplash.com")) {
    return DEFAULT_COVER_SVG;
  }
  return url;
}

/**
 * Upgrades low-resolution thumbnail URLs (YouTube Music lh3, ytimg, iTunes, Spotify)
 * to crisp high-resolution artwork for large displays like ExtendedPlayer.
 */
export function getHighResArtwork(url?: string): string {
  if (!url || url.includes("unsplash.com")) {
    return DEFAULT_COVER_SVG;
  }
  let high = url.trim();
  // Google / YouTube Music thumbnails (=w120-h120-l90-rj, =s120, etc.) -> 1200x1200
  if (/googleusercontent\.com|ggpht\.com/i.test(high)) {
    if (/=w\d+-h\d+[^&]*/i.test(high)) {
      high = high.replace(/=w\d+-h\d+[^&]*/i, "=w1200-h1200-l90-rj");
    } else if (/=s\d+[^&]*/i.test(high)) {
      high = high.replace(/=s\d+[^&]*/i, "=s1200");
    }
    return high;
  }
  // YouTube video thumbnails -> maxresdefault.jpg (caller should fall back onError)
  if (/ytimg\.com|img\.youtube\.com/i.test(high)) {
    return high.replace(/\/(default|mqdefault|hqdefault|sddefault)(\.(?:jpg|webp))(\?.*)?$/i, "/maxresdefault$2$3");
  }
  // Apple / iTunes artwork -> 1200x1200
  if (/mzstatic\.com/i.test(high)) {
    return high.replace(/\/\d+x\d+(bb|sr)\./i, "/1200x1200$1.");
  }
  // Spotify CDN artwork -> 640x640
  if (/i\.scdn\.co/i.test(high)) {
    return high.replace(/ab67616d0000(?:4851|1e02)/i, "ab67616d0000b273");
  }
  return high;
}

export function saveApiBaseUrl(url: string): void {
  try {
    // Ensure no trailing slash
    const cleanUrl = url.trim().replace(/\/$/, "");
    if (cleanUrl) {
      localStorage.setItem("aero-api-endpoint", cleanUrl);
    } else {
      localStorage.removeItem("aero-api-endpoint");
    }
  } catch (e) {
    console.warn("Failed to save API endpoint:", e);
  }
}

// Probes an IP:port to check if the AeroMusic Express server is live
export async function probeEndpoint(url: string, timeoutMs = 800): Promise<boolean> {
  if (!url) return false;
  try {
    const clean = url.trim().replace(/\/$/, "");
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(`${clean}/api/health`, {
      method: "GET",
      signal: controller.signal
    });
    clearTimeout(tid);
    if (res.ok) {
      const data = await res.json().catch(() => null);
      return data?.app === "AeroMusic" || data?.status === "ok";
    }
  } catch (_) {}
  return false;
}

let discoveryInProgress = false;
let discoveryPromise: Promise<string | null> | null = null;

// Rapid subnet scanner that auto-detects the host PC server on the local Wi-Fi
export async function autoDiscoverLanServer(): Promise<string | null> {
  if (discoveryPromise) return discoveryPromise;

  discoveryInProgress = true;
  discoveryPromise = (async () => {
    try {
      // 1. First probe current saved endpoint
      const current = getApiBaseUrl();
      if (current && await probeEndpoint(current, 800)) {
        return current;
      }

      // 2. Probe default configured endpoint if different
      if (DEFAULT_API_ENDPOINT && DEFAULT_API_ENDPOINT !== current && await probeEndpoint(DEFAULT_API_ENDPOINT, 800)) {
        saveApiBaseUrl(DEFAULT_API_ENDPOINT);
        return DEFAULT_API_ENDPOINT;
      }

      // 3. Scan nearby IP addresses on the local subnet (only when user explicitly triggers LAN discovery)
      const baseMatch = (current || "").match(/(192\.168\.\d+\.)|(10\.\d+\.\d+\.)/);
      const subnet = baseMatch ? baseMatch[0] : "192.168.1.";

      const candidateIps: string[] = [];
      const defaultOctet = parseInt((current || "").match(/\.(\d+):/)?.[1] || "100", 10);
      
      // Check closest octets first (+- 10 from known IP)
      for (let offset = -10; offset <= 10; offset++) {
        const oct = defaultOctet + offset;
        if (oct > 1 && oct < 255) candidateIps.push(`${subnet}${oct}`);
      }
      // Common DHCP pool ranges
      for (let i = 2; i <= 60; i++) {
        const ip = `${subnet}${i}`;
        if (!candidateIps.includes(ip)) candidateIps.push(ip);
      }
      for (let i = 100; i <= 130; i++) {
        const ip = `${subnet}${i}`;
        if (!candidateIps.includes(ip)) candidateIps.push(ip);
      }

      // Scan candidates in parallel batches of 12
      const batchSize = 12;
      for (let b = 0; b < candidateIps.length; b += batchSize) {
        const batch = candidateIps.slice(b, b + batchSize);
        const probes = batch.map(async (ip) => {
          const testUrl = `http://${ip}:3000`;
          const ok = await probeEndpoint(testUrl, 750);
          return ok ? testUrl : null;
        });

        const results = await Promise.all(probes);
        const liveServer = results.find(Boolean);
        if (liveServer) {
          console.log(`[LAN Auto-Discovery] Found active AeroMusic server at: ${liveServer}`);
          saveApiBaseUrl(liveServer);
          return liveServer;
        }
      }

      // 4. Fallback to Render cloud server if no PC server is active on LAN
      // Save immediately without blocking on a short health-probe timeout (Render free tier can take 15-45s to wake)
      console.log(`[LAN Auto-Discovery] No local PC found; switching to cloud server: ${CLOUD_API_ENDPOINT}`);
      saveApiBaseUrl(CLOUD_API_ENDPOINT);
      return CLOUD_API_ENDPOINT;
    } catch (e) {
      console.warn("LAN Auto-Discovery encountered an error:", e);
    } finally {
      discoveryInProgress = false;
      discoveryPromise = null;
    }
    return null;
  })();

  return discoveryPromise;
}

// Client-side in-memory response cache for rapid instant navigation
const apiCache = new Map<string, { data: string; timestamp: number }>();
const CACHE_TTL_MS = 120000; // 2 minutes

export interface AeroFetchOptions extends RequestInit {
  timeout?: number;
}

// Wrapper for fetch that automatically prepends the current active server base URL and caches GET requests
export async function aeroFetch(endpoint: string, options: AeroFetchOptions = {}): Promise<Response> {
  let baseUrl = getApiBaseUrl();

  // Detect Electron environment
  const isElectron = typeof window !== "undefined" && (
    window.navigator.userAgent.toLowerCase().includes("electron") ||
    !!(window as any).electronAPI
  );

  // For offline file downloads and metadata management, Electron must always request its local in-process Express server!
  if (isElectron && (endpoint.startsWith("/api/download") || endpoint.startsWith("/api/downloaded") || endpoint.startsWith("/api/offline-audio"))) {
    baseUrl = "http://localhost:3000";
  }

  // For account auth, profile, playlists, liked songs, listening stats, and tickets,
  // route Electron to the shared cloud backend (Supabase) so Windows & Android stay in sync!
  if (
    isElectron &&
    (endpoint.startsWith("/api/auth/") ||
      endpoint.startsWith("/api/tickets") ||
      endpoint.startsWith("/api/user/") ||
      endpoint.startsWith("/api/announcements/active"))
  ) {
    baseUrl = CLOUD_API_ENDPOINT;
  }

  const fullUrl = baseUrl ? `${baseUrl}${endpoint}` : endpoint;
  const isGet = !options.method || options.method.toUpperCase() === "GET";
  const isCacheable = isGet && (
    endpoint.startsWith("/api/curated") ||
    endpoint.startsWith("/api/charts") ||
    endpoint.startsWith("/api/new-releases") ||
    endpoint.startsWith("/api/system-announcements")
  );

  if (isCacheable) {
    const cached = apiCache.get(fullUrl);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return new Response(cached.data, {
        status: 200,
        headers: { "Content-Type": "application/json", "X-Aero-Cached": "true" }
      });
    }
  }

  let signal = options.signal;
  let timeoutId: any = null;
  if (!signal) {
    const controller = new AbortController();
    signal = controller.signal;
    
    // Determine sensible timeout per endpoint category
    let timeoutMs = options.timeout;
    if (!timeoutMs) {
      if (endpoint.startsWith("/api/download") || endpoint.startsWith("/api/import")) {
        timeoutMs = 300000; // 5 minutes for bulk downloads and full-playlist imports
      } else if (endpoint.startsWith("/api/auth/")) {
        const isLanIp = /^https?:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(fullUrl);
        timeoutMs = isLanIp ? 6000 : 45000; // Fast LAN failover; generous timeout for Render cold wake
      } else if (endpoint.startsWith("/api/resolve") || endpoint.startsWith("/api/stream-url") || endpoint.startsWith("/api/playlist-covers")) {
        timeoutMs = 45000; // Generous timeout for stream resolution and bulk YouTube Music cover fetches
      } else {
        const isMobile = typeof window !== "undefined" && (!!(window as any).Capacitor || /Android|iPhone/i.test(navigator.userAgent));
        timeoutMs = isMobile ? 4000 : 8000; // Fast failover on mobile to prevent UI stalling
      }
    }

    timeoutId = setTimeout(() => {
      controller.abort(new Error(`Request to ${endpoint} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
  }

  let res: Response;
  try {
    res = await fetch(fullUrl, { ...options, signal });
    if (timeoutId) clearTimeout(timeoutId);
  } catch (err) {
    if (timeoutId) clearTimeout(timeoutId);
    throw err;
  }

  if (isCacheable && res.ok) {
    try {
      const cloned = res.clone();
      const text = await cloned.text();
      apiCache.set(fullUrl, { data: text, timestamp: Date.now() });
    } catch {}
  }

  return res;
}

// Returns the WebSocket URL corresponding to the active server endpoint
export function getWebSocketUrl(): string {
  const baseUrl = getApiBaseUrl();
  
  if (baseUrl) {
    // Convert http:// or https:// to ws:// or wss://
    if (baseUrl.startsWith("http://")) {
      return baseUrl.replace(/^http:\/\//, "ws://");
    }
    if (baseUrl.startsWith("https://")) {
      return baseUrl.replace(/^https:\/\//, "wss://");
    }
    // If it doesn't have a protocol but is an IP/domain
    return `ws://${baseUrl}`;
  }
  
  // Check if running in Electron
  const isElectron = typeof window !== "undefined" && (
    window.navigator.userAgent.toLowerCase().includes("electron") ||
    !!(window as any).electronAPI
  );
  
  if (isElectron) {
    // Route Co-Listening Rooms through the shared cloud WebSocket server so Windows & Android share rooms
    return CLOUD_API_ENDPOINT.replace(/^https:\/\//i, "wss://").replace(/^http:\/\//i, "ws://");
  }
  
  // Default to current location
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const host = window.location.host || "localhost:3000";
  return `${protocol}//${host}`;
}