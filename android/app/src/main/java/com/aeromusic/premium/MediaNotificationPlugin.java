package com.aeromusic.premium;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.PowerManager;
import android.os.StatFs;
import android.provider.Settings;
import android.net.Uri;
import android.os.Environment;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "MediaNotification")
public class MediaNotificationPlugin extends Plugin {

    private BroadcastReceiver receiver;
    private final ExecutorService downloadExecutor = Executors.newFixedThreadPool(2);
    private final ExecutorService streamExecutor = Executors.newCachedThreadPool();
    private final ConcurrentHashMap<String, HttpURLConnection> activeDownloads = new ConcurrentHashMap<>();

    @Override
    public void load() {
        // Listen for broadcasts from MediaNotificationService button clicks and playback progress
        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context ctx, Intent intent) {
                String action = intent.getStringExtra("action");
                if (action != null) {
                    JSObject data = new JSObject();
                    data.put("action", action);
                    
                    if ("timeUpdate".equals(action)) {
                        data.put("currentTime", intent.getDoubleExtra("currentTime", 0.0));
                        data.put("duration", intent.getDoubleExtra("duration", 0.0));
                        notifyListeners("timeUpdate", data);
                    } else if ("seek".equals(action)) {
                        data.put("position", intent.getDoubleExtra("position", 0.0));
                        notifyListeners("mediaAction", data);
                    } else if ("error".equals(action)) {
                        data.put("errorCode", intent.getStringExtra("errorCode"));
                        data.put("errorMessage", intent.getStringExtra("errorMessage"));
                        notifyListeners("mediaAction", data);
                    } else if ("queueAdvance".equals(action)) {
                        data.put("videoId", intent.getStringExtra("videoId"));
                        data.put("index", intent.getIntExtra("index", -1));
                        notifyListeners("mediaAction", data);
                    } else {
                        notifyListeners("mediaAction", data);
                    }
                }
            }
        };
        IntentFilter filter = new IntentFilter(MediaNotificationService.BROADCAST_ACTION);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getContext().registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED);
        } else {
            getContext().registerReceiver(receiver, filter);
        }
    }

    /** Called from JS with { title, artist, album, artwork, isPlaying, duration, position, url, seekTo } */
    @PluginMethod
    public void update(PluginCall call) {
        String title     = call.getString("title");
        if (title == null) title = "AeroMusic";

        String artist    = call.getString("artist");
        if (artist == null) artist = "";

        String album     = call.getString("album");
        if (album == null) album = "";

        String artwork   = call.getString("artwork");
        if (artwork == null) artwork = "";

        Boolean playing  = call.getBoolean("isPlaying");
        if (playing == null) playing = false;

        String url       = call.getString("url");
        String userAgent = call.getString("userAgent");
        Double volumeDouble = call.getDouble("volume");
        Double playbackRateDouble = call.getDouble("playbackRate");

        Double seekToDouble = call.getDouble("seekTo");
        int seekTo = seekToDouble != null ? seekToDouble.intValue() : -1;

        Double durationSec = call.getDouble("duration");
        long durationMs = durationSec != null ? (long) (durationSec * 1000) : 0;

        Double positionSec = call.getDouble("position");
        long positionMs = positionSec != null ? (long) (positionSec * 1000) : 0;

        Intent serviceIntent = new Intent(getContext(), MediaNotificationService.class);
        serviceIntent.setAction(MediaNotificationService.ACTION_UPDATE);
        serviceIntent.putExtra("title",      title);
        serviceIntent.putExtra("artist",     artist);
        serviceIntent.putExtra("album",      album);
        serviceIntent.putExtra("artwork",    artwork);
        serviceIntent.putExtra("isPlaying",  playing);
        if (url != null) {
            serviceIntent.putExtra("url", url);
        }
        if (userAgent != null && !userAgent.isEmpty()) {
            serviceIntent.putExtra("userAgent", userAgent);
        }
        if (volumeDouble != null) {
            serviceIntent.putExtra("volume", volumeDouble.floatValue());
        }
        if (playbackRateDouble != null) {
            serviceIntent.putExtra("playbackRate", playbackRateDouble.floatValue());
        }
        serviceIntent.putExtra("seekTo",     seekTo);
        serviceIntent.putExtra("durationMs", durationMs);
        serviceIntent.putExtra("positionMs", positionMs);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getContext().startForegroundService(serviceIntent);
        } else {
            getContext().startService(serviceIntent);
        }
        call.resolve();
    }

    /** Configures Android's native hardware Equalizer attached to ExoPlayer's audio session */
    @PluginMethod
    public void setEqualizer(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled", true);
        com.getcapacitor.JSArray bandsArr = call.getArray("bands");
        StringBuilder csv = new StringBuilder();
        if (bandsArr != null) {
            for (int i = 0; i < bandsArr.length(); i++) {
                if (i > 0) csv.append(",");
                try {
                    csv.append(bandsArr.getDouble(i));
                } catch (Exception e) {
                    csv.append("0");
                }
            }
        }
        Intent serviceIntent = new Intent(getContext(), MediaNotificationService.class);
        serviceIntent.setAction(MediaNotificationService.ACTION_SET_EQ);
        serviceIntent.putExtra("eqEnabled", enabled != null && enabled);
        serviceIntent.putExtra("eqBands", csv.toString());
        try {
            getContext().startService(serviceIntent);
        } catch (Exception ignored) {}
        call.resolve();
    }

    /** Syncs the active playback queue to MediaNotificationService for zero-WebView background auto-advance */
    @PluginMethod
    public void setQueue(PluginCall call) {
        String queueJson = call.getString("queue", "[]");
        Integer index = call.getInt("index", -1);
        Intent serviceIntent = new Intent(getContext(), MediaNotificationService.class);
        serviceIntent.setAction(MediaNotificationService.ACTION_SET_QUEUE);
        serviceIntent.putExtra("queueJson", queueJson != null ? queueJson : "[]");
        serviceIntent.putExtra("queueIndex", index != null ? index : -1);
        try {
            getContext().startService(serviceIntent);
        } catch (Exception ignored) {}
        call.resolve();
    }

    /** Called from JS when the user stops playback entirely */
    @PluginMethod
    public void dismiss(PluginCall call) {
        Intent serviceIntent = new Intent(getContext(), MediaNotificationService.class);
        serviceIntent.setAction(MediaNotificationService.ACTION_STOP);
        getContext().startService(serviceIntent);
        call.resolve();
    }

    /** Moves the app task to background without killing the Activity or audio playback */
    @PluginMethod
    public void minimizeApp(PluginCall call) {
        if (getActivity() != null) {
            getActivity().moveTaskToBack(true);
        }
        call.resolve();
    }

    /** Checks if the app is ignored by battery optimizations */
    @PluginMethod
    public void isIgnoringBatteryOptimizations(PluginCall call) {
        JSObject data = new JSObject();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            data.put("isIgnoring", pm.isIgnoringBatteryOptimizations(getContext().getPackageName()));
        } else {
            data.put("isIgnoring", true);
        }
        call.resolve(data);
    }

    /** Opens battery optimization settings for the app */
    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent intent = new Intent();
            intent.setAction(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            getContext().startActivity(intent);
        }
        call.resolve();
    }

    /** Returns available storage space in bytes */
    @PluginMethod
    public void getAvailableStorage(PluginCall call) {
        JSObject data = new JSObject();
        try {
            StatFs stat = new StatFs(getContext().getFilesDir().getPath());
            long bytesAvailable;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2) {
                bytesAvailable = stat.getAvailableBytes();
            } else {
                //noinspection deprecation
                bytesAvailable = (long) stat.getAvailableBlocks() * (long) stat.getBlockSize();
            }
            data.put("availableBytes", bytesAvailable);
            call.resolve(data);
        } catch (Exception e) {
            String msg = e.getMessage() != null ? e.getMessage() : e.toString();
            call.reject("Failed to get storage space: " + msg);
        }
    }

    /**
     * Downloads an audio file directly from a URL to device storage (files/offline_audio/{trackId}.mp3).
     * Completely bypasses the JavaScript heap: no Blobs, no Base64 strings, no bridge data transfer.
     * Memory footprint: ~16KB fixed streaming buffer.
     */
    @PluginMethod
    public void downloadTrack(PluginCall call) {
        String trackId = call.getString("trackId");
        String url = call.getString("url");
        String userAgent = call.getString("userAgent");
        final String effectiveUa = (userAgent != null && !userAgent.trim().isEmpty())
                ? userAgent.trim()
                : "AeroMusic-Android/1.0";

        if (trackId == null || trackId.isEmpty() || url == null || url.isEmpty()) {
            call.reject("trackId and url are required.");
            return;
        }

        downloadExecutor.execute(() -> {
            HttpURLConnection connection = null;
            InputStream in = null;
            FileOutputStream out = null;
            File tempFile = null;

            try {
                File offlineDir = new File(getContext().getFilesDir(), "offline_audio");
                if (!offlineDir.exists()) {
                    offlineDir.mkdirs();
                }

                // Verify available storage space
                StatFs stat = new StatFs(getContext().getFilesDir().getPath());
                long availableBytes;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2) {
                    availableBytes = stat.getAvailableBytes();
                } else {
                    //noinspection deprecation
                    availableBytes = (long) stat.getAvailableBlocks() * (long) stat.getBlockSize();
                }

                File finalFile = new File(offlineDir, trackId + ".mp3");
                tempFile = new File(offlineDir, trackId + ".tmp");
                out = new FileOutputStream(tempFile);

                Uri parsedUri = Uri.parse(url);
                String host = parsedUri.getHost() != null ? parsedUri.getHost().toLowerCase() : "";
                boolean isGooglevideo = host.contains("googlevideo.com");
                long totalBytesRead = 0;

                if (isGooglevideo) {
                    // Fetch YouTube googlevideo.com audio in bounded 512 KB byte-range chunks (HTTP 206)
                    // using the matching InnerTube client User-Agent to avoid throttling and HTTP 403.
                    long expectedTotal = -1L;
                    try {
                        String clenStr = parsedUri.getQueryParameter("clen");
                        if (clenStr != null && !clenStr.isEmpty()) {
                            expectedTotal = Long.parseLong(clenStr);
                        }
                    } catch (Exception ignored) {}

                    if (expectedTotal > 0 && (expectedTotal * 1.2 > availableBytes)) {
                        throw new Exception("STORAGE_FULL");
                    }

                    final long CHUNK_SIZE = 512L * 1024L;
                    long pos = 0L;
                    long lastProgressTime = 0;
                    byte[] buffer = new byte[16384];

                    while (expectedTotal <= 0 || pos < expectedTotal) {
                        long end = (expectedTotal > 0)
                                ? Math.min(expectedTotal - 1, pos + CHUNK_SIZE - 1)
                                : (pos + CHUNK_SIZE - 1);

                        URL chunkUrl = new URL(url);
                        connection = (HttpURLConnection) chunkUrl.openConnection();
                        connection.setConnectTimeout(12000);
                        connection.setReadTimeout(20000);
                        connection.setInstanceFollowRedirects(true);
                        connection.setRequestProperty("User-Agent", effectiveUa);
                        connection.setRequestProperty("Range", "bytes=" + pos + "-" + end);
                        connection.connect();
                        activeDownloads.put(trackId, connection);

                        int code = connection.getResponseCode();
                        if (code == 416) {
                            connection.disconnect();
                            connection = null;
                            break;
                        }
                        if (code < 200 || code >= 300) {
                            call.reject("Server returned HTTP " + code);
                            return;
                        }

                        if (expectedTotal <= 0) {
                            String cr = connection.getHeaderField("Content-Range");
                            if (cr != null) {
                                int slash = cr.lastIndexOf('/');
                                if (slash >= 0 && slash + 1 < cr.length()) {
                                    try {
                                        expectedTotal = Long.parseLong(cr.substring(slash + 1).trim());
                                    } catch (NumberFormatException ignored) {}
                                }
                            }
                        }

                        long chunkRead = 0;
                        in = new BufferedInputStream(connection.getInputStream(), 32768);
                        int bytesRead;
                        while ((bytesRead = in.read(buffer)) != -1) {
                            out.write(buffer, 0, bytesRead);
                            totalBytesRead += bytesRead;
                            chunkRead += bytesRead;

                            long now = System.currentTimeMillis();
                            if (now - lastProgressTime >= 100 || (expectedTotal > 0 && totalBytesRead >= expectedTotal)) {
                                lastProgressTime = now;
                                JSObject progressData = new JSObject();
                                progressData.put("trackId", trackId);
                                progressData.put("receivedBytes", totalBytesRead);
                                progressData.put("totalBytes", expectedTotal > 0 ? expectedTotal : totalBytesRead);
                                double fraction = expectedTotal > 0 ? (double) totalBytesRead / (double) expectedTotal : 0.0;
                                progressData.put("fraction", fraction);
                                notifyListeners("downloadProgress", progressData);
                            }
                        }
                        in.close();
                        in = null;
                        connection.disconnect();
                        connection = null;

                        if (chunkRead <= 0) break;
                        pos += chunkRead;
                        if (code == 200 && expectedTotal <= 0) break;
                    }
                } else {
                    URL downloadUrl = new URL(url);
                    connection = (HttpURLConnection) downloadUrl.openConnection();
                    connection.setConnectTimeout(15000);
                    connection.setReadTimeout(30000);
                    connection.setInstanceFollowRedirects(true);
                    connection.setRequestProperty("User-Agent", effectiveUa);
                    connection.connect();

                    int responseCode = connection.getResponseCode();
                    if (responseCode < 200 || responseCode >= 300) {
                        call.reject("Server returned HTTP " + responseCode);
                        return;
                    }

                    long contentLength = -1;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        contentLength = connection.getContentLengthLong();
                    } else {
                        contentLength = connection.getContentLength();
                    }

                    if (contentLength > 0 && (contentLength * 1.2 > availableBytes)) {
                        call.reject("STORAGE_FULL");
                        return;
                    }

                    activeDownloads.put(trackId, connection);

                    in = new BufferedInputStream(connection.getInputStream(), 32768);
                    byte[] buffer = new byte[16384]; // 16KB streaming buffer
                    int bytesRead;
                    long lastProgressTime = 0;

                    while ((bytesRead = in.read(buffer)) != -1) {
                        out.write(buffer, 0, bytesRead);
                        totalBytesRead += bytesRead;

                        long now = System.currentTimeMillis();
                        if (now - lastProgressTime >= 100 || (contentLength > 0 && totalBytesRead == contentLength)) {
                            lastProgressTime = now;
                            JSObject progressData = new JSObject();
                            progressData.put("trackId", trackId);
                            progressData.put("receivedBytes", totalBytesRead);
                            progressData.put("totalBytes", contentLength > 0 ? contentLength : totalBytesRead);
                            double fraction = contentLength > 0 ? (double) totalBytesRead / (double) contentLength : 0.0;
                            progressData.put("fraction", fraction);
                            notifyListeners("downloadProgress", progressData);
                        }
                    }
                    in.close();
                    in = null;
                }

                out.flush();
                out.close();
                out = null;

                // Move tempFile to final destination
                if (finalFile.exists()) {
                    finalFile.delete();
                }
                if (!tempFile.renameTo(finalFile)) {
                    copyFile(tempFile, finalFile);
                    tempFile.delete();
                }

                activeDownloads.remove(trackId);

                JSObject ret = new JSObject();
                ret.put("success", true);
                ret.put("path", finalFile.getAbsolutePath());
                ret.put("uri", Uri.fromFile(finalFile).toString());
                ret.put("totalBytes", totalBytesRead);
                call.resolve(ret);

            } catch (Exception e) {
                if (tempFile != null && tempFile.exists()) {
                    try { tempFile.delete(); } catch (Exception ignored) {}
                }
                activeDownloads.remove(trackId);
                String msg = e.getMessage() != null ? e.getMessage() : e.toString();
                if ("STORAGE_FULL".equals(msg)) {
                    call.reject("STORAGE_FULL");
                } else {
                    call.reject("Download failed: " + msg);
                }
            } finally {
                activeDownloads.remove(trackId);
                try { if (in != null) in.close(); } catch (Exception ignored) {}
                try { if (out != null) out.close(); } catch (Exception ignored) {}
                if (connection != null) connection.disconnect();
            }
        });
    }

    /**
     * Cancels an active track download by trackId.
     */
    @PluginMethod
    public void cancelDownload(PluginCall call) {
        String trackId = call.getString("trackId");
        if (trackId != null) {
            HttpURLConnection conn = activeDownloads.remove(trackId);
            if (conn != null) {
                new Thread(() -> {
                    try {
                        conn.disconnect();
                    } catch (Exception ignored) {}
                }).start();
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void fetchUrl(PluginCall call) {
        String urlStr = call.getString("url");
        if (urlStr == null || urlStr.isEmpty()) {
            call.reject("URL is required");
            return;
        }

        downloadExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36");
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                conn.setInstanceFollowRedirects(true);

                int code = conn.getResponseCode();
                if (code >= 200 && code < 400) {
                    try (InputStream is = new BufferedInputStream(conn.getInputStream())) {
                        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
                        byte[] buf = new byte[8192];
                        int r;
                        while ((r = is.read(buf)) != -1) {
                            bos.write(buf, 0, r);
                        }
                        String content = new String(bos.toByteArray(), java.nio.charset.StandardCharsets.UTF_8);
                        JSObject ret = new JSObject();
                        ret.put("data", content);
                        ret.put("status", code);
                        call.resolve(ret);
                    }
                } else {
                    call.reject("HTTP response code: " + code);
                }
            } catch (Exception e) {
                call.reject("fetchUrl error: " + e.getMessage());
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    @PluginMethod
    public void nativeRequest(PluginCall call) {
        String urlStr = call.getString("url");
        String method = call.getString("method");
        if (method == null || method.isEmpty()) method = "GET";
        JSObject headersObj = call.getObject("headers");
        String body = call.getString("body");

        if (urlStr == null || urlStr.isEmpty()) {
            call.reject("URL is required");
            return;
        }

        final String finalMethod = method;
        downloadExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod(finalMethod);
                conn.setConnectTimeout(9000);
                conn.setReadTimeout(9000);
                conn.setInstanceFollowRedirects(true);

                if (headersObj != null) {
                    java.util.Iterator<String> keys = headersObj.keys();
                    while (keys.hasNext()) {
                        String key = keys.next();
                        conn.setRequestProperty(key, headersObj.getString(key));
                    }
                }

                if (body != null && ("POST".equalsIgnoreCase(finalMethod) || "PUT".equalsIgnoreCase(finalMethod))) {
                    conn.setDoOutput(true);
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(body.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                        os.flush();
                    }
                }

                int code = conn.getResponseCode();
                InputStream is = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream();
                String content = "";
                if (is != null) {
                    try (BufferedInputStream bis = new BufferedInputStream(is)) {
                        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
                        byte[] buf = new byte[8192];
                        int r;
                        while ((r = bis.read(buf)) != -1) {
                            bos.write(buf, 0, r);
                        }
                        content = new String(bos.toByteArray(), java.nio.charset.StandardCharsets.UTF_8);
                    }
                }

                JSObject ret = new JSObject();
                ret.put("data", content);
                ret.put("status", code);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("nativeRequest error: " + e.getMessage());
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    /**
     * Resolves a direct playable googlevideo.com audio stream URL directly from the user's mobile IP
     * using YouTube InnerTube (ANDROID_VR / ANDROID / IOS clients), bypassing datacenter IP blocks and dead mirrors.
     */
    @PluginMethod
    public void resolveAudioStream(PluginCall call) {
        String videoId = call.getString("videoId");
        if (videoId == null || videoId.trim().isEmpty()) {
            call.reject("videoId is required");
            return;
        }
        final String cleanId = videoId.trim();
        final String skipClient = call.getString("skipClient", "");

        streamExecutor.execute(() -> {
            InnerTubeResolver.StreamResult res = InnerTubeResolver.resolve(cleanId, skipClient);
            JSObject ret = new JSObject();
            if (res.success) {
                ret.put("success", true);
                ret.put("url", res.url);
                ret.put("mimeType", res.mimeType);
                ret.put("itag", res.itag);
                ret.put("bitrate", res.bitrate);
                ret.put("client", res.client);
                ret.put("userAgent", res.userAgent);
            } else {
                ret.put("success", false);
                ret.put("error", res.error != null ? res.error : "No direct audio stream found");
            }
            call.resolve(ret);
        });
    }

    private void copyFile(File src, File dst) throws IOException {
        try (InputStream srcIn = new FileInputStream(src); OutputStream dstOut = new FileOutputStream(dst)) {
            byte[] buf = new byte[16384];
            int len;
            while ((len = srcIn.read(buf)) > 0) {
                dstOut.write(buf, 0, len);
            }
        }
    }

    @Override
    protected void handleOnDestroy() {
        try {
            if (receiver != null) getContext().unregisterReceiver(receiver);
        } catch (Exception ignored) {}
        for (HttpURLConnection conn : activeDownloads.values()) {
            try { conn.disconnect(); } catch (Exception ignored) {}
        }
        activeDownloads.clear();
        downloadExecutor.shutdownNow();
        streamExecutor.shutdownNow();
    }
}
