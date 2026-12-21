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

                URL downloadUrl = new URL(url);
                connection = (HttpURLConnection) downloadUrl.openConnection();
                connection.setConnectTimeout(15000);
                connection.setReadTimeout(30000);
                connection.setInstanceFollowRedirects(true);
                connection.setRequestProperty("User-Agent", "AeroMusic-Android/1.0");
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

                File finalFile = new File(offlineDir, trackId + ".mp3");
                tempFile = new File(offlineDir, trackId + ".tmp");

                in = new BufferedInputStream(connection.getInputStream(), 32768);
                out = new FileOutputStream(tempFile);

                byte[] buffer = new byte[16384]; // 16KB streaming buffer
                int bytesRead;
                long totalBytesRead = 0;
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

                out.flush();
                out.close();
                out = null;
                in.close();
                in = null;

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
        final java.util.Set<String> skipSet = new java.util.HashSet<>();
        if (skipClient != null && !skipClient.trim().isEmpty()) {
            for (String part : skipClient.split(",")) {
                String p = part.trim().toUpperCase();
                if (!p.isEmpty()) skipSet.add(p);
            }
        }

        streamExecutor.execute(() -> {
            // { clientName, clientVersion, osOrSdk, userAgent, youtubeClientNameId }
            String[][] clients = new String[][] {
                {
                    "ANDROID_VR",
                    "1.60.19",
                    "32",
                    "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
                    "28"
                },
                {
                    "ANDROID",
                    "20.10.38",
                    "34",
                    "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip",
                    "3"
                },
                {
                    "IOS",
                    "20.10.4",
                    "18.3.2.22D82",
                    "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
                    "5"
                }
            };

            String lastError = "No direct audio stream found";

            for (String[] client : clients) {
                if (skipSet.contains(client[0].toUpperCase())) {
                    continue;
                }
                HttpURLConnection conn = null;
                try {
                    URL url = new URL("https://www.youtube.com/youtubei/v1/player");
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("POST");
                    conn.setConnectTimeout(6000);
                    conn.setReadTimeout(8000);
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type", "application/json");
                    conn.setRequestProperty("User-Agent", client[3]);
                    conn.setRequestProperty("X-YouTube-Client-Name", client[4]);
                    conn.setRequestProperty("X-YouTube-Client-Version", client[1]);

                    org.json.JSONObject clientObj = new org.json.JSONObject();
                    clientObj.put("clientName", client[0]);
                    clientObj.put("clientVersion", client[1]);
                    if ("IOS".equals(client[0])) {
                        clientObj.put("deviceMake", "Apple");
                        clientObj.put("deviceModel", "iPhone16,2");
                        clientObj.put("osName", "iPhone");
                        clientObj.put("osVersion", client[2]);
                    } else {
                        clientObj.put("androidSdkVersion", Integer.parseInt(client[2]));
                    }
                    clientObj.put("hl", "en");
                    clientObj.put("gl", "US");

                    org.json.JSONObject contextObj = new org.json.JSONObject();
                    contextObj.put("client", clientObj);

                    org.json.JSONObject payload = new org.json.JSONObject();
                    payload.put("videoId", cleanId);
                    payload.put("context", contextObj);

                    byte[] body = payload.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(body);
                    }

                    int code = conn.getResponseCode();
                    if (code < 200 || code >= 300) {
                        lastError = client[0] + " returned HTTP " + code;
                        continue;
                    }

                    java.io.BufferedReader br = new java.io.BufferedReader(
                        new java.io.InputStreamReader(conn.getInputStream(), java.nio.charset.StandardCharsets.UTF_8)
                    );
                    StringBuilder sb = new StringBuilder();
                    String line;
                    while ((line = br.readLine()) != null) sb.append(line);
                    br.close();

                    org.json.JSONObject root = new org.json.JSONObject(sb.toString());
                    org.json.JSONObject playability = root.optJSONObject("playabilityStatus");
                    if (playability != null && !"OK".equals(playability.optString("status"))) {
                        lastError = client[0] + " playability=" + playability.optString("status")
                            + " (" + playability.optString("reason", "") + ")";
                        continue;
                    }

                    org.json.JSONObject streamingData = root.optJSONObject("streamingData");
                    if (streamingData == null) {
                        lastError = client[0] + " missing streamingData";
                        continue;
                    }
                    org.json.JSONArray formats = streamingData.optJSONArray("adaptiveFormats");
                    if (formats == null) {
                        lastError = client[0] + " missing adaptiveFormats";
                        continue;
                    }

                    org.json.JSONObject best = null;
                    int bestScore = -1;
                    for (int i = 0; i < formats.length(); i++) {
                        org.json.JSONObject f = formats.optJSONObject(i);
                        if (f == null) continue;
                        String streamUrl = f.optString("url", "");
                        String mime = f.optString("mimeType", "");
                        if (streamUrl.isEmpty() || !mime.startsWith("audio/")) continue;

                        int itag = f.optInt("itag", 0);
                        int score = 0;
                        if (itag == 140) score = 100; // AAC 128kbps MP4 (best Android compatibility)
                        else if (mime.startsWith("audio/mp4")) score = 80;
                        else if (itag == 139) score = 70;
                        else if (itag == 251) score = 60; // Opus WebM
                        else score = 40;

                        if (score > bestScore) {
                            bestScore = score;
                            best = f;
                        }
                    }

                    if (best != null) {
                        JSObject ret = new JSObject();
                        ret.put("success", true);
                        ret.put("url", best.optString("url"));
                        ret.put("mimeType", best.optString("mimeType", "audio/mp4"));
                        ret.put("itag", best.optInt("itag", 140));
                        ret.put("bitrate", best.optInt("bitrate", 128000));
                        ret.put("client", client[0]);
                        ret.put("userAgent", client[3]);
                        call.resolve(ret);
                        return;
                    } else {
                        lastError = client[0] + " had no direct audio URLs";
                    }
                } catch (Exception e) {
                    lastError = client[0] + " error: " + (e.getMessage() != null ? e.getMessage() : e.toString());
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }

            JSObject fail = new JSObject();
            fail.put("success", false);
            fail.put("error", lastError);
            call.resolve(fail);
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
