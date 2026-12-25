import { Filesystem, Directory } from '@capacitor/filesystem';
import { Capacitor, registerPlugin } from '@capacitor/core';

const OFFLINE_DIR = 'offline_audio';

const MediaNotification = registerPlugin<any>("MediaNotification");

/**
 * Initializes the offline storage directory on the device.
 */
export async function initOfflineStorage() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await Filesystem.mkdir({
      path: OFFLINE_DIR,
      directory: Directory.Data,
      recursive: true,
    });
  } catch (e) {
    // Directory might already exist
  }
}

/**
 * Returns the available storage space on the device in bytes.
 */
export async function getAvailableStorageBytes(): Promise<number> {
  if (!Capacitor.isNativePlatform()) return Number.MAX_SAFE_INTEGER;
  try {
    const result = await MediaNotification.getAvailableStorage();
    return result.availableBytes;
  } catch (e) {
    console.warn("[OfflineStorage] Failed to get available storage:", e);
    return Number.MAX_SAFE_INTEGER; // Fallback to avoid blocking if check fails
  }
}

/**
 * Saves a track to the device's local storage directly via native streaming I/O.
 * Bypasses JavaScript heap entirely: 0 Blobs, 0 Base64 strings, and 0 IPC serialization.
 * Consumes ~16KB native buffer instead of 50-80MB heap allocations.
 *
 * @param trackId The YouTube video ID or unique track identifier.
 * @param serverUrl The URL on the server to fetch the audio bytes from.
 * @param onProgress Optional callback reporting progress (fraction 0..1, receivedBytes, totalBytes).
 * @param abortSignal Optional AbortSignal to cancel download.
 */
export async function saveTrackOffline(
  trackId: string,
  serverUrl: string,
  onProgress?: (fraction: number, receivedBytes: number, totalBytes: number) => void,
  abortSignal?: AbortSignal,
  userAgent?: string
): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) return null;

  let progressListener: any = null;
  if (onProgress) {
    try {
      progressListener = await MediaNotification.addListener(
        "downloadProgress",
        (data: { trackId: string; fraction: number; receivedBytes: number; totalBytes: number }) => {
          if (data.trackId === trackId) {
            onProgress(data.fraction, data.receivedBytes, data.totalBytes);
          }
        }
      );
    } catch (e) {
      console.warn("[OfflineStorage] Failed to bind downloadProgress listener:", e);
    }
  }

  const handleAbort = () => {
    try {
      MediaNotification.cancelDownload({ trackId }).catch(() => {});
    } catch (_) {}
  };

  if (abortSignal) {
    if (abortSignal.aborted) {
      if (progressListener) {
        try { progressListener.remove(); } catch (_) {}
      }
      return null;
    }
    abortSignal.addEventListener("abort", handleAbort, { once: true });
  }

  try {
    const result = await MediaNotification.downloadTrack({
      trackId,
      url: serverUrl,
      ...(userAgent ? { userAgent } : {}),
    });

    if (onProgress) {
      onProgress(1, result?.totalBytes || 1, result?.totalBytes || 1);
    }

    console.log(`[OfflineStorage] Native streaming download finished for ${trackId}:`, result?.path);
    return result?.uri || null;
  } catch (err: any) {
    if (abortSignal?.aborted || err?.message === "ABORTED") {
      console.log(`[OfflineStorage] Download cancelled for track ${trackId}`);
      return null;
    }
    console.error(`[OfflineStorage] Native download failed for track ${trackId}:`, err);
    throw err;
  } finally {
    if (progressListener) {
      try { progressListener.remove(); } catch (_) {}
    }
    if (abortSignal) {
      abortSignal.removeEventListener("abort", handleAbort);
    }
  }
}

/**
 * Checks if a track exists in the device's local storage and returns its web-compatible URI.
 */
export async function getLocalTrackUri(trackId: string): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) return null;

  const fileName = `${trackId}.mp3`;
  const path = `${OFFLINE_DIR}/${fileName}`;

  try {
    const stat = await Filesystem.stat({
      path,
      directory: Directory.Data,
    });

    if (stat) {
      return Capacitor.convertFileSrc(stat.uri);
    }
  } catch (e) {
    // File doesn't exist
  }
  return null;
}

/**
 * Deletes a track from the device's local storage.
 */
export async function deleteLocalTrack(trackId: string) {
  if (!Capacitor.isNativePlatform()) return;

  try {
    await Filesystem.deleteFile({
      path: `${OFFLINE_DIR}/${trackId}.mp3`,
      directory: Directory.Data,
    });
  } catch (e) {
    // File might not exist
  }
}
