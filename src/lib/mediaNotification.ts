import { registerPlugin } from "@capacitor/core";

export interface MediaNotificationPluginInterface {
  update(opts: {
    title: string;
    artist: string;
    album?: string;
    artwork: string;
    isPlaying: boolean;
    duration?: number;
    position?: number;
    url?: string;
    userAgent?: string;
    seekTo?: number;
    volume?: number;
    playbackRate?: number;
  }): Promise<void>;
  dismiss(): Promise<void>;
  resolveAudioStream(opts: { videoId: string; skipClient?: string }): Promise<{
    success: boolean;
    url?: string;
    userAgent?: string;
    client?: string;
    itag?: number;
    bitrate?: number;
    mimeType?: string;
    error?: string;
  }>;
  setQueue(opts: { queue: string; index: number }): Promise<void>;
  setEqualizer(opts: { enabled: boolean; bands: number[] }): Promise<void>;
  minimizeApp(): Promise<void>;
  downloadTrack(opts: { trackId: string; url: string; userAgent?: string }): Promise<{
    success: boolean;
    path?: string;
    uri?: string;
    totalBytes?: number;
  }>;
  cancelDownload(opts: { trackId: string }): Promise<void>;
  nativeRequest(opts: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  }): Promise<{ data: string; status: number }>;
  fetchUrl(opts: { url: string }): Promise<{ data: string; status: number }>;
  isIgnoringBatteryOptimizations(): Promise<{ isIgnoring: boolean }>;
  requestIgnoreBatteryOptimizations(): Promise<void>;
  getAvailableStorage(): Promise<{ availableBytes: number }>;
  addListener(event: string, handler: (data: any) => void): any;
}

// Single shared registration across the whole app (prevents duplicate registration warnings)
export const MediaNotification = registerPlugin<MediaNotificationPluginInterface>("MediaNotification");
