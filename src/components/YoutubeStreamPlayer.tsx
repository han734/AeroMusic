import { useEffect, useRef, useState } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import { aeroFetch, getApiBaseUrl } from "../lib/api";
import { getPreloadedStream } from "../lib/streamPreloader";
import { Capacitor } from "@capacitor/core";
import { MediaNotification } from "../lib/mediaNotification";
import { getLocalTrackUri } from "../lib/offlineStorage";

interface YoutubeStreamPlayerProps {
  videoId: string;
  isPlaying: boolean;
  volume: number; // 0 to 100
  seekToTime?: number | null; // Trigger seek when set
  onProgress?: (currentTime: number, duration: number) => void;
  onSongFinished?: () => void;
  onReady?: () => void;
  showVideo: boolean;
  forceVideoIframe?: boolean;
  onCloseVideo?: () => void;
  offlineAudioUrl?: string | null;
  trackTitle?: string;
  trackArtist?: string;
  trackArtwork?: string;
  playbackRate?: number;
  normalizeAudio?: boolean;
}

declare global {
  interface Window {
    onYouTubeIframeAPIReady?: () => void;
    YT?: any;
  }
}

const isCapacitor = Capacitor.isNativePlatform();

export default function YoutubeStreamPlayer({
  videoId,
  isPlaying,
  volume,
  seekToTime,
  onProgress,
  onSongFinished,
  onReady,
  showVideo,
  forceVideoIframe = false,
  onCloseVideo,
  offlineAudioUrl,
  trackTitle,
  trackArtist,
  trackArtwork,
  playbackRate = 1.0,
  normalizeAudio = false,
}: YoutubeStreamPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const loadedIframeVideoIdRef = useRef<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const [apiReady, setApiReady] = useState(false);

  // Stream URL fetched from backend (/api/stream-url) or client-side mirror for non-downloaded tracks
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [streamLoading, setStreamLoading] = useState(false);
  const [localFileUri, setLocalFileUri] = useState<string | null>(null);
  const fallbackProxyUrlRef = useRef<string | null>(null);
  const lastNativeClientRef = useRef<string | null>(null);
  const lastNativeUserAgentRef = useRef<string | null>(null);
  const failedNativeClientsRef = useRef<Set<string>>(new Set());
  const nativeActiveRef = useRef<boolean>(false);
  const nativePreparedRef = useRef<boolean>(false);
  const nativeTimeRef = useRef<number>(0);
  const trackTitleRef = useRef(trackTitle);
  trackTitleRef.current = trackTitle;
  const trackArtistRef = useRef(trackArtist);
  trackArtistRef.current = trackArtist;
  const trackArtworkRef = useRef(trackArtwork);
  trackArtworkRef.current = trackArtwork;

  // Effective audio URL: prefer locally-downloaded file on DEVICE, then server cache, then live stream
  // When this is set the component uses <audio> instead of the YouTube IFrame,
  // which means background playback works natively on Android.
  // When MV video mode is explicitly active, force the YouTube IFrame so the actual music video renders and plays.
  const effectiveAudioUrl = (forceVideoIframe && showVideo) ? null : (localFileUri || offlineAudioUrl || streamUrl);

  const audioContextRef = useRef<AudioContext | null>(null);
  const filtersRef = useRef<BiquadFilterNode[]>([]);
  const compressorRef = useRef<DynamicsCompressorNode | null>(null);
  const playbackRateRef = useRef<number>(playbackRate);
  playbackRateRef.current = playbackRate;
  const normalizeAudioRef = useRef<boolean>(normalizeAudio);
  normalizeAudioRef.current = normalizeAudio;

  // Update EQ Node values from localStorage
  const updateEQFilters = () => {
    if (!filtersRef.current.length) return;
    try {
      const enabled = localStorage.getItem("setting-eq-enabled") !== "false";
      const stored = localStorage.getItem("setting-eq-sliders");
      const sliders = stored ? JSON.parse(stored) : { hz60: 0, hz230: 0, hz910: 0, hz4k: 0, hz14k: 0 };
      
      const gains = [sliders.hz60, sliders.hz230, sliders.hz910, sliders.hz4k, sliders.hz14k];
      filtersRef.current.forEach((filter, idx) => {
        filter.gain.value = enabled ? gains[idx] : 0;
      });
      console.log("Updated WebAudio EQ nodes with values:", enabled ? gains : "Flat (Bypassed)");
    } catch (e) {
      console.warn("Failed to update EQ nodes:", e);
    }
  };

  // Listen to setting updates in real time (and sync Android hardware Equalizer on launch)
  useEffect(() => {
    const syncEqToNative = () => {
      if (!isCapacitor) return;
      try {
        const enabled = localStorage.getItem("setting-eq-enabled") !== "false";
        const stored = localStorage.getItem("setting-eq-sliders");
        const sliders = stored ? JSON.parse(stored) : { hz60: 0, hz230: 0, hz910: 0, hz4k: 0, hz14k: 0 };
        const bands = [sliders.hz60 || 0, sliders.hz230 || 0, sliders.hz910 || 0, sliders.hz4k || 0, sliders.hz14k || 0];
        MediaNotification.setEqualizer({ enabled, bands }).catch(() => {});
      } catch {}
    };
    syncEqToNative();
    window.addEventListener("aero-settings-updated", updateEQFilters);
    return () => window.removeEventListener("aero-settings-updated", updateEQFilters);
  }, []);

  // Resume context on play start
  useEffect(() => {
    if (isPlaying && audioContextRef.current && audioContextRef.current.state === "suspended") {
      audioContextRef.current.resume().catch(e => console.warn("Failed to resume audio context:", e));
    }
  }, [isPlaying]);

  const onSongFinishedRef = useRef(onSongFinished);
  const onProgressRef = useRef(onProgress);
  const onReadyRef = useRef(onReady);
  // Keep refs strictly synchronous on every render so async YT callbacks never see stale state
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const userPausedRef = useRef(!isPlaying);
  userPausedRef.current = !isPlaying;
  const effectiveAudioUrlRef = useRef(effectiveAudioUrl);
  effectiveAudioUrlRef.current = effectiveAudioUrl;
  const streamLoadingRef = useRef(streamLoading);
  streamLoadingRef.current = streamLoading;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const videoIdRef = useRef(videoId);
  videoIdRef.current = videoId;

  useEffect(() => {
    onSongFinishedRef.current = onSongFinished;
  }, [onSongFinished]);

  useEffect(() => {
    onProgressRef.current = onProgress;
  }, [onProgress]);

  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);

  const isElectronPlayer = typeof window !== "undefined" && (
    window.navigator.userAgent.toLowerCase().includes("electron") ||
    !!(window as any).electronAPI
  );

  const resolvedAudioUrl = effectiveAudioUrl
    ? (effectiveAudioUrl.startsWith("http")
        ? effectiveAudioUrl
        : `${(isElectronPlayer && effectiveAudioUrl.startsWith("/api/offline-audio")) ? "http://localhost:3000" : (getApiBaseUrl() || "")}${effectiveAudioUrl}`)
    : "";

  // Media notifications are centrally managed by App.tsx

  // ---------------------------------------------------------------------------
  // Check for TRUE offline file on device storage
  // ---------------------------------------------------------------------------
  useEffect(() => {
    let active = true;
    if (!isCapacitor || !videoId) {
      setLocalFileUri(null);
      return;
    }

    getLocalTrackUri(videoId).then(uri => {
      if (active) {
        if (uri) {
          console.log(`[YoutubeStreamPlayer] Found local device file: ${uri}`);
          setLocalFileUri(uri);
        } else {
          setLocalFileUri(null);
        }
      }
    });

    return () => {
      active = false;
    };
  }, [videoId]);

  // Immediately silence both audio engines whenever videoId changes so old tracks never overlap or linger
  useEffect(() => {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
        audioRef.current.removeAttribute("src");
        audioRef.current.load();
      } catch (_) {}
    }
    nativeTimeRef.current = 0;
    if (isCapacitor && nativeActiveRef.current && forceVideoIframe && showVideo) {
      nativeActiveRef.current = false;
      MediaNotification.update({
        title: trackTitleRef.current || "AeroMusic",
        artist: trackArtistRef.current || "",
        artwork: trackArtworkRef.current || "",
        isPlaying: false,
        url: "__WEBVIEW__",
      }).catch(() => {});
    }
    if (playerRef.current) {
      try {
        if (typeof playerRef.current.mute === "function") playerRef.current.mute();
        if (typeof playerRef.current.stopVideo === "function") playerRef.current.stopVideo();
        else if (typeof playerRef.current.pauseVideo === "function") playerRef.current.pauseVideo();
      } catch (_) {}
    }
    loadedIframeVideoIdRef.current = null;
  }, [videoId]);

  // ---------------------------------------------------------------------------
  // Auto-fetch direct stream URL from backend when videoId changes.
  // yt-dlp on the server extracts the raw googlevideo.com audio URL.
  // Playing it via <audio> bypasses all YouTube IFrame background-pause logic.
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (forceVideoIframe && showVideo) {
      setStreamUrl(null);
      setStreamLoading(false);
      return;
    }
    if (offlineAudioUrl) return; // offline file takes priority
    if (!videoId) return;
    if (
      videoId.startsWith("itunes-") ||
      videoId.startsWith("saavn-") ||
      videoId.startsWith("spotify-") ||
      videoId.startsWith("deezer-") ||
      videoId.startsWith("pending-") ||
      videoId.startsWith("dyn-")
    ) {
      console.warn("[YoutubeStreamPlayer] Skipping stream fetch for unresolved ID:", videoId);
      setStreamUrl(null);
      setStreamLoading(false);
      return;
    }

    fallbackProxyUrlRef.current = null;
    lastNativeClientRef.current = null;
    lastNativeUserAgentRef.current = null;
    failedNativeClientsRef.current = new Set();

    // Instant gapless hit if next-track preloader already warmed this videoId
    const preloaded = getPreloadedStream(videoId);
    if (preloaded) {
      fallbackProxyUrlRef.current = preloaded.proxyUrl || null;
      setStreamUrl(preloaded.url);
      setStreamLoading(false);
      return;
    }

    setStreamUrl(null);
    setStreamLoading(true);

    let active = true;
    const controller = new AbortController();

    const apiBase = getApiBaseUrl();
    const isLocalOrLanServer = !apiBase || /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(apiBase);

    // Native Android direct InnerTube resolver runs straight from the user's mobile IP (zero Render proxy, zero dead mirrors)
    const resolveNativeAndroidStream = async (skipClient?: string): Promise<string | null> => {
      if (!isCapacitor) return null;
      try {
        const res = await MediaNotification.resolveAudioStream(skipClient ? { videoId, skipClient } : { videoId });
        if (res?.success && res?.url) {
          lastNativeClientRef.current = res.client || null;
          lastNativeUserAgentRef.current = res.userAgent || null;
          console.log(`[YoutubeStreamPlayer] Resolved direct Android audio via ${res.client} (itag ${res.itag})`);
          return String(res.url);
        }
        if (res?.error) {
          console.warn("[YoutubeStreamPlayer] Native Android resolver reported:", res.error);
        }
      } catch (e) {
        console.warn("[YoutubeStreamPlayer] Native Android resolver failed:", e);
      }
      return null;
    };

    const isPublicWebBrowser = !isCapacitor && !isElectronPlayer && !isLocalOrLanServer;

    // On public web browsers, use YouTube's official IFrame Player API directly
    // from the guest's own IP (avoids Render datacenter IP blocks & 6.5s wait).
    if (isPublicWebBrowser) {
      setStreamUrl(null);
      setStreamLoading(false);
      return;
    }

    const serverPromise = isCapacitor
      ? Promise.resolve(null)
      : aeroFetch(`/api/stream-url?id=${encodeURIComponent(videoId)}`, {
          signal: controller.signal,
          timeout: isLocalOrLanServer ? 20000 : 6500,
        })
          .then((r) => r.json())
          .catch(() => null);

    (async () => {
      try {
        if (isCapacitor) {
          const nativeUrl = await resolveNativeAndroidStream();
          if (!active) return;
          if (nativeUrl) {
            setStreamUrl(nativeUrl);
            return;
          }
          // Fast fallback to /api/stream-url if native InnerTube didn't return a direct stream
          const fallbackData = await aeroFetch(`/api/stream-url?id=${encodeURIComponent(videoId)}`, {
            signal: controller.signal,
            timeout: 8000,
          })
            .then((r) => r.json())
            .catch(() => null);
          if (!active) return;
          if (fallbackData?.success && (fallbackData?.directUrl || fallbackData?.url)) {
            fallbackProxyUrlRef.current = fallbackData.directUrl ? fallbackData.url : null;
            setStreamUrl(fallbackData.directUrl || fallbackData.url);
            return;
          }
          console.warn("[AeroMusic] Android direct + server stream resolution failed, falling back to YouTube IFrame");
          setStreamUrl(null);
          return;
        }

        const data = await serverPromise;
        if (!active) return;

        if (data?.success && data?.directEligible && data?.directUrl) {
          fallbackProxyUrlRef.current = data.url || null;
          setStreamUrl(data.directUrl);
        } else if (data?.success && data?.url) {
          setStreamUrl(data.url);
        } else {
          console.warn("[AeroMusic] stream-url failed, falling back to YouTube IFrame");
          setStreamUrl(null);
        }
      } catch (err: any) {
        if (!active) return;
        if (err?.name !== "AbortError") {
          console.warn("[AeroMusic] stream-url fetch error, falling back to YouTube IFrame:", err);
        }
        setStreamUrl(null);
      } finally {
        if (active) setStreamLoading(false);
      }
    })();

    return () => {
      active = false;
      controller.abort();
      fallbackProxyUrlRef.current = null;
      setStreamUrl(null);
    };
  }, [videoId, offlineAudioUrl, forceVideoIframe, showVideo]);

  // Initialize YouTube IFrame API (preloaded for instant fallback readiness)
  useEffect(() => {
    if (window.YT && typeof window.YT.Player === "function") {
      setApiReady(true);
      return;
    }

    const checkInterval = setInterval(() => {
      if (window.YT && typeof window.YT.Player === "function") {
        setApiReady(true);
        clearInterval(checkInterval);
      }
    }, 200);

    // If script not loaded, load it
    const existingScript = document.getElementById("youtube-iframe-api");
    if (!existingScript) {
      const tag = document.createElement("script");
      tag.id = "youtube-iframe-api";
      tag.src = "https://www.youtube.com/iframe_api";
      document.head.appendChild(tag);
    }

    // Set callback
    const previousCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (previousCallback) previousCallback();
      setApiReady(true);
      clearInterval(checkInterval);
    };

    return () => {
      clearInterval(checkInterval);
    };
  }, []);

  // Initialize Player (YouTube IFrame fallback only)
  useEffect(() => {
    if (effectiveAudioUrl || streamLoading) {
      // Stop and mute any active YouTube iframe when switching to native audio or waiting for stream URL
      if (playerRef.current) {
        try {
          if (typeof playerRef.current.mute === "function") playerRef.current.mute();
          if (typeof playerRef.current.stopVideo === "function") playerRef.current.stopVideo();
          else if (typeof playerRef.current.pauseVideo === "function") playerRef.current.pauseVideo();
        } catch (e) {}
      }
      return;
    }
    if (!apiReady || !videoId) return;
    if (
      videoId.startsWith("itunes-") ||
      videoId.startsWith("saavn-") ||
      videoId.startsWith("spotify-") ||
      videoId.startsWith("deezer-") ||
      videoId.startsWith("pending-") ||
      videoId.startsWith("dyn-")
    ) {
      return;
    }

    const createPlayer = () => {
      const savedQuality = localStorage.getItem("setting-audio-quality") || "high";
      const ytQuality = savedQuality === "low" ? "small" : savedQuality === "medium" ? "medium" : savedQuality === "high" ? "large" : "hd720";

      if (playerRef.current && typeof playerRef.current.loadVideoById === "function") {
        // Just load new video if player already exists
        try {
          playerRef.current.unMute();
          if (loadedIframeVideoIdRef.current !== videoId) {
            loadedIframeVideoIdRef.current = videoId;
            playerRef.current.loadVideoById({
              videoId: videoId,
              suggestedQuality: ytQuality
            });
          }
          if (isPlaying) {
            playerRef.current.playVideo();
          } else {
            playerRef.current.pauseVideo();
          }
          playerRef.current.setVolume(volume);
        } catch (e) {
          console.error("Error changing video:", e);
        }
        return;
      }

      loadedIframeVideoIdRef.current = videoId;

      // Create new player
      const placeholder = document.createElement("div");
      placeholder.id = "yt-player-element";
      if (containerRef.current) {
        containerRef.current.innerHTML = "";
        containerRef.current.appendChild(placeholder);
      }

      playerRef.current = new window.YT.Player("yt-player-element", {
        height: "100%",
        width: "100%",
        videoId: videoId,
        playerVars: {
          autoplay: isPlaying ? 1 : 0,
          playsinline: 1,
          enablejsapi: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          modestbranding: 1,
          rel: 0,
          showinfo: 0,
          iv_load_policy: 3,
          ...(typeof window !== "undefined" && /^https?:/.test(window.location.origin) ? { origin: window.location.origin } : {}),
        },
        events: {
          onReady: (event: any) => {
            try {
              if (effectiveAudioUrlRef.current || streamLoadingRef.current || !isPlayingRef.current) {
                event.target.mute();
                event.target.pauseVideo();
              } else {
                event.target.unMute();
                event.target.setVolume(volumeRef.current);
                event.target.playVideo();
              }
            } catch (_) {}
            if (onReadyRef.current) onReadyRef.current();
          },
          onStateChange: (event: any) => {
            // YT.PlayerState values: ENDED=0, PLAYING=1, PAUSED=2, BUFFERING=3
            if (effectiveAudioUrlRef.current || streamLoadingRef.current) {
              if (event.data === 1 || event.data === 3) {
                try {
                  event.target.mute();
                  event.target.pauseVideo();
                } catch (_) {}
              }
              return;
            }
            if (event.data === 0) {
              // Track ended — advance to next
              if (onSongFinishedRef.current) onSongFinishedRef.current();
            }
          },
          onError: (event: any) => {
            if (effectiveAudioUrlRef.current || streamLoadingRef.current) return;
            console.warn("[YoutubeStreamPlayer] YouTube Player Error:", event.data, "for video:", videoIdRef.current);
            // Error 101/150 (not embeddable), 100 (removed/private), 2/5 (invalid)
            if (onSongFinishedRef.current) {
              setTimeout(() => {
                if (onSongFinishedRef.current) onSongFinishedRef.current();
              }, 2500);
            }
          }
        },
      });
    };

    createPlayer();

    return () => {
      // Don't destroy immediately to avoid flickering, let createPlayer re-use
    };
  }, [apiReady, videoId, offlineAudioUrl, effectiveAudioUrl, streamLoading]);

  // Native audio path — on Android Capacitor, route playback into the Foreground
  // MediaNotificationService MediaPlayer so audio NEVER stops when leaving the app
  // or locking the screen. On Web/Desktop, use HTML5 <audio>.
  useEffect(() => {
    if (!isCapacitor) return;

    const timeSub = MediaNotification.addListener("timeUpdate", (data: any) => {
      if (!nativeActiveRef.current) return;
      const cur = Number(data?.currentTime || 0);
      const dur = Number(data?.duration || 0);
      if (cur > 0) nativeTimeRef.current = cur;
      if (onProgressRef.current && dur > 0) {
        onProgressRef.current(cur, dur);
      }
    });

    const actionSub = MediaNotification.addListener("mediaAction", (data: any) => {
      if (!nativeActiveRef.current) return;
      if (data?.action === "prepared") {
        nativePreparedRef.current = true;
        onReadyRef.current?.();
      } else if (data?.action === "ended") {
        onSongFinishedRef.current?.();
      } else if (data?.action === "error") {
        nativePreparedRef.current = false;
        const currentVid = videoIdRef.current;
        const errInfo = data?.errorCode ? `${data.errorCode}: ${data.errorMessage || ""}` : "unknown";
        console.warn(`[YoutubeStreamPlayer] Native ExoPlayer error (${errInfo})`);
        if (lastNativeClientRef.current) {
          failedNativeClientsRef.current.add(lastNativeClientRef.current);
        }
        const skipList = Array.from(failedNativeClientsRef.current).join(",");
        if (failedNativeClientsRef.current.size < 4 && currentVid) {
          console.warn(`[YoutubeStreamPlayer] Retrying native Android resolver skipping [${skipList}]...`);
          MediaNotification.resolveAudioStream({ videoId: currentVid, skipClient: skipList })
            .then((res: any) => {
              if (videoIdRef.current !== currentVid) return;
              if (res?.success && res?.url) {
                lastNativeClientRef.current = res.client || null;
                lastNativeUserAgentRef.current = res.userAgent || null;
                setStreamUrl(String(res.url));
              } else {
                nativeActiveRef.current = false;
                setStreamUrl(null);
              }
            })
            .catch(() => {
              if (videoIdRef.current === currentVid) {
                nativeActiveRef.current = false;
                setStreamUrl(null);
              }
            });
          return;
        }
        console.warn("[YoutubeStreamPlayer] All native ExoPlayer clients failed; falling back to YouTube IFrame");
        nativeActiveRef.current = false;
        setStreamUrl(null);
      }
    });

    return () => {
      try { timeSub?.remove?.(); } catch (_) {}
      try { actionSub?.remove?.(); } catch (_) {}
    };
  }, []);

  useEffect(() => {
    if (!audioRef.current) return;

    // On Android Capacitor, hand off direct audio URLs to the native Foreground Service
    if (isCapacitor) {
      // Ensure WebView <audio> is completely silent so there is never double playback
      try {
        audioRef.current.pause();
        if (audioRef.current.getAttribute("src")) {
          audioRef.current.removeAttribute("src");
          audioRef.current.load();
        }
      } catch (_) {}

      if (!resolvedAudioUrl) {
        if (nativeActiveRef.current) {
          nativeActiveRef.current = false;
          MediaNotification.update({
            title: trackTitleRef.current || "AeroMusic",
            artist: trackArtistRef.current || "",
            artwork: trackArtworkRef.current || "",
            isPlaying: false,
            url: "__WEBVIEW__",
          }).catch(() => {});
        }
        return;
      }

      nativeActiveRef.current = true;
      nativePreparedRef.current = false;
      nativeTimeRef.current = 0;
      MediaNotification.update({
        title: trackTitleRef.current || "AeroMusic",
        artist: trackArtistRef.current || "",
        album: "AeroMusic Premium",
        artwork: trackArtworkRef.current || "",
        isPlaying: isPlayingRef.current,
        url: resolvedAudioUrl,
        ...(lastNativeUserAgentRef.current ? { userAgent: lastNativeUserAgentRef.current } : {}),
        volume: Math.max(0, Math.min(1, volumeRef.current / 100)),
        seekTo: -1,
      }).catch((err: any) => {
        console.warn("[YoutubeStreamPlayer] Failed to start native service playback:", err);
        nativeActiveRef.current = false;
      });
      return;
    }

    if (!resolvedAudioUrl) {
      audioRef.current.pause();
      if (audioRef.current.src) {
        audioRef.current.removeAttribute("src");
        audioRef.current.load();
      }
      return;
    }

    const audio = audioRef.current;
    const isEqSafeUrl =
      !resolvedAudioUrl.startsWith("http") ||
      resolvedAudioUrl.includes("localhost") ||
      resolvedAudioUrl.includes("127.0.0.1") ||
      resolvedAudioUrl.includes("192.168.") ||
      resolvedAudioUrl.includes("/api/stream/") ||
      resolvedAudioUrl.includes("/api/offline-audio");

    // Set up AudioContext + EQ for local offline files and CORS-safe /api/stream/ proxies on desktop/web
    // (never on native mobile Capacitor, which uses Android's hardware Equalizer inside MediaNotificationService)
    if (!isCapacitor && !audioContextRef.current && isEqSafeUrl) {
      try {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioContextClass) {
          const ctx = new AudioContextClass();
          audioContextRef.current = ctx;

          audio.crossOrigin = "anonymous";
          const source = ctx.createMediaElementSource(audio);

          const frequencies = [60, 230, 910, 4000, 14000];
          let lastNode: AudioNode = source;

          const filters = frequencies.map((freq, idx) => {
            const filter = ctx.createBiquadFilter();
            filter.type = idx === 0 ? "lowshelf" : idx === 4 ? "highshelf" : "peaking";
            filter.frequency.value = freq;
            filter.Q.value = 1.0;
            filter.gain.value = 0;
            lastNode.connect(filter);
            lastNode = filter;
            return filter;
          });

          lastNode.connect(ctx.destination);
          filtersRef.current = filters;
          try {
            const comp = ctx.createDynamicsCompressor();
            comp.threshold.value = -18;
            comp.knee.value = 18;
            comp.ratio.value = 6;
            comp.attack.value = 0.005;
            comp.release.value = 0.25;
            compressorRef.current = comp;
            if (normalizeAudioRef.current && filters.length > 0) {
              const tail = filters[filters.length - 1];
              tail.disconnect();
              tail.connect(comp);
              comp.connect(ctx.destination);
            }
          } catch (_) {}
          updateEQFilters();
        }
      } catch (err) {
        console.warn("Could not create Web Audio API context for EQ:", err);
      }
    }

    if (audio.src !== resolvedAudioUrl) {
      audio.src = resolvedAudioUrl;
      audio.load();
    }

    const tryPlayIfActive = () => {
      if (!isPlayingRef.current) return;
      if (audioContextRef.current && audioContextRef.current.state === "suspended") {
        audioContextRef.current.resume().catch(() => {});
      }
      audio.play().catch((err) => {
        console.warn("[YoutubeStreamPlayer] Native audio play() rejected:", err?.name || err);
      });
    };

    const onLoaded = () => {
      if (onReadyRef.current) onReadyRef.current();
      tryPlayIfActive();
    };
    const onCanPlay = () => {
      tryPlayIfActive();
    };
    const onTimeUpdate = () => {
      if (onProgressRef.current && audio.duration) {
        onProgressRef.current(audio.currentTime, audio.duration);
      }
    };
    const onEnded = () => {
      if (onSongFinishedRef.current) onSongFinishedRef.current();
    };
    const onError = (e: any) => {
      const code = audio.error?.code;
      const msg = audio.error?.message;
      console.warn(`[YoutubeStreamPlayer] Native audio error (code=${code}, msg=${msg}):`, e);
      // On Android, if the first InnerTube client URL failed, retry with the remaining clients
      if (isCapacitor && lastNativeClientRef.current && failedNativeClientsRef.current.size < 4 && videoIdRef.current) {
        failedNativeClientsRef.current.add(lastNativeClientRef.current);
        const skipList = Array.from(failedNativeClientsRef.current).join(",");
        const currentVid = videoIdRef.current;
        console.warn(`[YoutubeStreamPlayer] Retrying native Android resolver skipping [${skipList}]...`);
        MediaNotification.resolveAudioStream({ videoId: currentVid, skipClient: skipList })
          .then((res: any) => {
            if (videoIdRef.current !== currentVid) return;
            if (res?.success && res?.url) {
              lastNativeClientRef.current = res.client || null;
              lastNativeUserAgentRef.current = res.userAgent || null;
              console.log(`[YoutubeStreamPlayer] Retry succeeded via ${res.client} (itag ${res.itag})`);
              setStreamUrl(String(res.url));
            } else {
              console.warn("[YoutubeStreamPlayer] Retry failed, falling back to YouTube IFrame");
              setStreamUrl(null);
            }
          })
          .catch(() => {
            if (videoIdRef.current === currentVid) setStreamUrl(null);
          });
        return;
      }
      if (fallbackProxyUrlRef.current) {
        const proxyUrl = fallbackProxyUrlRef.current;
        fallbackProxyUrlRef.current = null;
        console.warn("[YoutubeStreamPlayer] Direct stream failed, retrying via server proxy:", proxyUrl);
        setStreamUrl(proxyUrl);
        return;
      }
      console.warn("[YoutubeStreamPlayer] Falling back to YouTube IFrame");
      // Immediately fallback to YouTube IFrame player so playback never stalls
      setStreamUrl(null);
    };

    audio.addEventListener("loadedmetadata", onLoaded);
    audio.addEventListener("canplay", onCanPlay);
    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onError);

    return () => {
      audio.removeEventListener("loadedmetadata", onLoaded);
      audio.removeEventListener("canplay", onCanPlay);
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onError);
    };
  }, [resolvedAudioUrl]);

  // Sync playback rate across WebAudio/HTML5 <audio>, YouTube IFrame, and Android ExoPlayer
  useEffect(() => {
    const clampedRate = Math.max(0.5, Math.min(2.0, Number(playbackRate) || 1.0));
    if (audioRef.current) {
      try {
        audioRef.current.playbackRate = clampedRate;
        // Preserve pitch cleanly when speed != 1 on supported engines
        if ("preservesPitch" in audioRef.current) {
          (audioRef.current as any).preservesPitch = true;
        }
      } catch (_) {}
    }
    if (playerRef.current && typeof playerRef.current.setPlaybackRate === "function") {
      try {
        playerRef.current.setPlaybackRate(clampedRate);
      } catch (_) {}
    }
    if (isCapacitor && nativeActiveRef.current) {
      MediaNotification.update({
        title: trackTitleRef.current || "AeroMusic",
        artist: trackArtistRef.current || "",
        artwork: trackArtworkRef.current || "",
        isPlaying: isPlayingRef.current,
        playbackRate: clampedRate,
      }).catch(() => {});
    }
  }, [playbackRate, resolvedAudioUrl]);

  // Dynamically toggle Loudness Normalization compressor in WebAudio graph
  useEffect(() => {
    const ctx = audioContextRef.current;
    const filters = filtersRef.current;
    const comp = compressorRef.current;
    if (!ctx || !filters.length || !comp) return;
    const tail = filters[filters.length - 1];
    try {
      tail.disconnect();
      comp.disconnect();
      if (normalizeAudio) {
        tail.connect(comp);
        comp.connect(ctx.destination);
      } else {
        tail.connect(ctx.destination);
      }
    } catch (_) {}
  }, [normalizeAudio]);

  // Play / pause / volume control for native audio (and Android Foreground Service)
  useEffect(() => {
    if (!resolvedAudioUrl) return;

    if (isCapacitor && nativeActiveRef.current) {
      MediaNotification.update({
        title: trackTitleRef.current || "AeroMusic",
        artist: trackArtistRef.current || "",
        artwork: trackArtworkRef.current || "",
        isPlaying,
        volume: Math.max(0, Math.min(1, volume / 100)),
      }).catch(() => {});
      return;
    }

    if (!audioRef.current) return;
    const audio = audioRef.current;
    audio.volume = volume / 100;
    if (isPlaying) {
      if (audioContextRef.current && audioContextRef.current.state === "suspended") {
        audioContextRef.current.resume().catch(() => {});
      }
      audio.play().catch(() => undefined);
    } else {
      audio.pause();
    }
  }, [resolvedAudioUrl, isPlaying, volume]);

  // Seek for native audio (and Android Foreground Service)
  useEffect(() => {
    if (!resolvedAudioUrl || seekToTime === null || seekToTime === undefined) return;

    if (isCapacitor && nativeActiveRef.current) {
      MediaNotification.update({
        title: trackTitleRef.current || "AeroMusic",
        artist: trackArtistRef.current || "",
        artwork: trackArtworkRef.current || "",
        isPlaying: isPlayingRef.current,
        seekTo: Math.max(0, Math.floor(seekToTime * 1000)),
      }).catch(() => {});
      return;
    }

    if (!audioRef.current) return;
    const audio = audioRef.current;
    audio.currentTime = seekToTime;
    if (isPlaying) {
      audio.play().catch(() => undefined);
    }
  }, [resolvedAudioUrl, seekToTime, isPlaying]);

  // Sync Pause/Play states (YouTube IFrame fallback only)
  useEffect(() => {
    if (effectiveAudioUrl) return; // handled by native audio above
    if (!playerRef.current || typeof playerRef.current.pauseVideo !== "function") return;
    try {
      if (isPlaying) {
        playerRef.current.playVideo();
      } else {
        playerRef.current.pauseVideo();
      }
    } catch (e) {
      console.warn("Player sync error:", e);
    }
  }, [isPlaying, effectiveAudioUrl]);

  // Global safety pause: whenever isPlaying becomes false, guarantee any active IFrame is paused
  useEffect(() => {
    if (!isPlaying && playerRef.current && typeof playerRef.current.pauseVideo === "function") {
      try { playerRef.current.pauseVideo(); } catch (_) {}
    }
  }, [isPlaying]);

  // Background playback safety watchdog: periodically verify YouTube continues playing ONLY when isPlaying is true and user has NOT paused
  useEffect(() => {
    if (effectiveAudioUrl) return;
    const watchdog = setInterval(() => {
      // If user paused or playback is not active, never auto-resume
      if (userPausedRef.current || !isPlayingRef.current) return;

      if (playerRef.current && typeof playerRef.current.getPlayerState === "function") {
        try {
          const state = playerRef.current.getPlayerState();
          // If paused unexpectedly by Android while isPlaying is true (e.g. background/screen lock), resume
          if (state === 2 && isPlayingRef.current && !userPausedRef.current) {
            playerRef.current.playVideo();
          }
        } catch (_) {}
      }
    }, 1500);
    return () => clearInterval(watchdog);
  }, [effectiveAudioUrl]);

  // Stall Recovery Watchdog: Monitors if playback has failed to emit audio after 6-12s
  useEffect(() => {
    if (!isPlaying || !videoId || streamLoading) return;

    let stallSeconds = 0;
    const interval = setInterval(() => {
      // If user paused, do not count as stall
      if (userPausedRef.current || !isPlayingRef.current) {
        stallSeconds = 0;
        return;
      }

      // Check native Android Foreground Service playback progress (never kick a prepared native stream back to WebView IFrame)
      if (isCapacitor && nativeActiveRef.current) {
        if (nativeTimeRef.current > 0 || nativePreparedRef.current) {
          stallSeconds = 0;
          return;
        }
        stallSeconds++;
        if (stallSeconds >= 18) {
          console.warn("[YoutubeStreamPlayer] Native MediaPlayer stalled preparing for 18s. Retrying/falling back...");
          stallSeconds = 0;
          nativeActiveRef.current = false;
          setStreamUrl(null);
        }
        return;
      }

      // Check native audio progress
      if (audioRef.current && !audioRef.current.paused && audioRef.current.currentTime > 0) {
        stallSeconds = 0;
        return;
      }

      // Check YouTube player state (1 = PLAYING)
      if (playerRef.current && typeof playerRef.current.getPlayerState === "function") {
        try {
          const state = playerRef.current.getPlayerState();
          if (state === 1) {
            stallSeconds = 0;
            return;
          }
        } catch (_) {}
      }

      stallSeconds++;

      // At 6 seconds of silence/stall: if trying native streamUrl, failover to YouTube IFrame
      if (stallSeconds === 6 && streamUrl) {
        console.warn("[YoutubeStreamPlayer] Native stream stalled at 0:00 for 6s. Failing over to YouTube IFrame player...");
        setStreamUrl(null);
        return;
      }

      // At 8 seconds: if on YouTube IFrame, attempt unmuting and playing
      if (stallSeconds === 8) {
        if (playerRef.current && typeof playerRef.current.playVideo === "function") {
          try {
            console.warn("[YoutubeStreamPlayer] Stalled at 0:00 for 8s. Re-triggering play...");
            playerRef.current.unMute();
            playerRef.current.playVideo();
          } catch (_) {}
        }
      }

      // At 12 seconds: if still stalled at 0:00, auto-advance so player never freezes permanently
      if (stallSeconds >= 12) {
        console.warn("[YoutubeStreamPlayer] Playback permanently stalled at 0:00 for 12s. Auto-advancing to next track.");
        stallSeconds = 0;
        if (onSongFinishedRef.current) {
          onSongFinishedRef.current();
        }
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [isPlaying, videoId, streamUrl, streamLoading]);

  // Sync Volume states (YouTube IFrame fallback only)
  useEffect(() => {
    if (effectiveAudioUrl) return;
    if (!playerRef.current || typeof playerRef.current.setVolume !== "function") return;
    try {
      playerRef.current.setVolume(volume);
    } catch (e) {
      console.warn("Volume sync error:", e);
    }
  }, [volume, effectiveAudioUrl]);

  // Sync Seek states (YouTube IFrame fallback only)
  useEffect(() => {
    if (effectiveAudioUrl) return;
    if (seekToTime === null || seekToTime === undefined || !playerRef.current) return;
    try {
      playerRef.current.seekTo(seekToTime, true);
      if (isPlaying && typeof playerRef.current.playVideo === "function") {
        playerRef.current.playVideo();
      }
    } catch (e) {
      console.warn("Seek error:", e);
    }
  }, [seekToTime, isPlaying, effectiveAudioUrl]);

  // Progress polling (YouTube IFrame fallback only — <audio> uses timeupdate event)
  useEffect(() => {
    if (effectiveAudioUrl) return;
    if (intervalRef.current) clearInterval(intervalRef.current);

    intervalRef.current = setInterval(() => {
      if (!playerRef.current || typeof playerRef.current.getCurrentTime !== "function") return;
      try {
        const current = playerRef.current.getCurrentTime() || 0;
        const total = playerRef.current.getDuration() || 0;
        if (onProgressRef.current && total > 0) {
          onProgressRef.current(current, total);
        }
      } catch (e) {
        // Silent error
      }
    }, 500);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [videoId, effectiveAudioUrl]);

  const [isMaximized, setIsMaximized] = useState(false);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const handleDragStart = (clientX: number, clientY: number, currentTarget: HTMLElement) => {
    if (isMaximized) return;
    const rect = currentTarget.getBoundingClientRect();
    dragRef.current = {
      startX: clientX,
      startY: clientY,
      origX: rect.left,
      origY: rect.top
    };
    setIsDragging(true);
  };

  const handleDragMove = (clientX: number, clientY: number) => {
    if (!dragRef.current) return;
    const dx = clientX - dragRef.current.startX;
    const dy = clientY - dragRef.current.startY;
    
    let newX = dragRef.current.origX + dx;
    let newY = dragRef.current.origY + dy;
    
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const playerWidth = 280;
    const playerHeight = 190;
    
    if (newX < 0) newX = 0;
    if (newX > viewportWidth - playerWidth) newX = viewportWidth - playerWidth;
    if (newY < 0) newY = 0;
    if (newY > viewportHeight - playerHeight) newY = viewportHeight - playerHeight;
    
    setPosition({ x: newX, y: newY });
  };

  const handleDragEnd = () => {
    dragRef.current = null;
    setIsDragging(false);
  };

  const startDragMouse = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const container = document.getElementById("yt-player-container");
    if (!container) return;
    handleDragStart(e.clientX, e.clientY, container);
    
    const onMouseMove = (moveEvent: MouseEvent) => {
      handleDragMove(moveEvent.clientX, moveEvent.clientY);
    };
    
    const onMouseUp = () => {
      handleDragEnd();
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
    
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const startDragTouch = (e: React.TouchEvent<HTMLDivElement>) => {
    const container = document.getElementById("yt-player-container");
    if (!container) return;
    const touch = e.touches[0];
    handleDragStart(touch.clientX, touch.clientY, container);
    
    const onTouchMove = (moveEvent: TouchEvent) => {
      if (moveEvent.cancelable) {
        moveEvent.preventDefault();
      }
      const t = moveEvent.touches[0];
      handleDragMove(t.clientX, t.clientY);
    };
    
    const onTouchEnd = () => {
      handleDragEnd();
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
    };
    
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd);
  };

  // Reset maximization when video feed is hidden
  useEffect(() => {
    if (!showVideo) {
      setIsMaximized(false);
    }
  }, [showVideo]);

  // Allow pressing Escape on desktop to exit fullscreen video
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isMaximized) {
        setIsMaximized(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isMaximized]);

  return (
    <div
      style={{
        position: "fixed",
        bottom: showVideo ? (isMaximized ? "0px" : (position ? "auto" : "16px")) : "0px",
        left: showVideo ? (isMaximized ? "0px" : (position ? `${position.x}px` : "auto")) : "auto",
        right: showVideo ? (isMaximized ? "0px" : (position ? "auto" : "16px")) : "0px",
        top: showVideo ? (isMaximized ? "0px" : (position ? `${position.y}px` : "auto")) : "auto",
        width: showVideo ? (isMaximized ? "100%" : "280px") : "200px",
        height: showVideo ? (isMaximized ? "100%" : "190px") : "200px",
        opacity: showVideo ? 1 : 0.005,
        transition: isDragging ? "none" : "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
        borderRadius: showVideo ? (isMaximized ? "0px" : "12px") : "0px",
        overflow: "hidden",
        boxShadow: showVideo ? "0 10px 25px -5px rgba(0, 0, 0, 0.5)" : "none",
        border: showVideo ? (isMaximized ? "none" : "1px solid #27272a") : "none",
        zIndex: showVideo ? (isMaximized ? 9999 : 50) : -50,
        pointerEvents: showVideo ? "auto" : "none",
        display: "flex",
        flexDirection: "column",
        backgroundColor: "#000",
      }}
      id="yt-player-container"
    >
      {/* Native HTML5 Audio element — always mounted so audioRef is never null */}
      <audio ref={audioRef} preload="auto" />

      {showVideo && (
        <div 
          onMouseDown={startDragMouse}
          onTouchStart={startDragTouch}
          className={`flex items-center justify-between bg-zinc-950 px-3 py-2 border-b border-zinc-900 text-[10px] font-mono text-zinc-400 font-semibold uppercase select-none shrink-0 cursor-grab active:cursor-grabbing ${
            isMaximized ? "md:pr-44" : ""
          }`}
        >
          <div className="flex items-center gap-2">
            <span>Video Stream Feed {isMaximized && "(Fullscreen)"}</span>
            {isMaximized && (
              <span className="hidden md:inline-block text-[9px] text-zinc-500 bg-zinc-900 px-1.5 py-0.5 rounded border border-zinc-800 lowercase">
                press esc to restore
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsMaximized((prev) => !prev)}
              className="hover:text-white transition cursor-pointer text-zinc-400 hover:bg-zinc-900 p-1.5 rounded flex items-center justify-center border border-zinc-800"
              style={{ pointerEvents: "auto" }}
              title={isMaximized ? "Restore size (Esc)" : "Maximize / Fullscreen"}
            >
              {isMaximized ? <Minimize2 size={13} /> : <Maximize2 size={12} />}
            </button>
            <button
              onClick={onCloseVideo}
              className="hover:text-white transition cursor-pointer text-zinc-400 hover:bg-zinc-900 p-1.5 rounded flex items-center justify-center font-extrabold text-xs border border-zinc-800"
              style={{ pointerEvents: "auto" }}
              title="Close feed"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Floating Restore button when in fullscreen video */}
      {showVideo && isMaximized && (
        <button
          onClick={() => setIsMaximized(false)}
          className="hidden md:flex fixed bottom-6 right-6 z-[10001] items-center gap-2 px-4 py-2 rounded-full bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700/60 text-xs font-mono text-zinc-200 shadow-2xl backdrop-blur transition cursor-pointer active:scale-95"
          style={{ pointerEvents: "auto" }}
          title="Exit Fullscreen (Esc)"
        >
          <Minimize2 size={14} />
          <span>Exit Fullscreen (Esc)</span>
        </button>
      )}
      <div
        ref={containerRef}
        style={{
          flex: 1,
          width: "100%",
          height: "100%",
        }}
      />
    </div>
  );
}
