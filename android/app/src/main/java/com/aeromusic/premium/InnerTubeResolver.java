package com.aeromusic.premium;

import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;

/**
 * Shared YouTube InnerTube audio stream resolver used by both MediaNotificationPlugin (JS)
 * and MediaNotificationService (zero-WebView background queue auto-advance).
 */
public final class InnerTubeResolver {

    private static final String TAG = "AeroInnerTube";

    public static final class StreamResult {
        public final boolean success;
        public final String url;
        public final String mimeType;
        public final int itag;
        public final int bitrate;
        public final String client;
        public final String userAgent;
        public final String error;

        private StreamResult(boolean success, String url, String mimeType, int itag, int bitrate,
                             String client, String userAgent, String error) {
            this.success = success;
            this.url = url;
            this.mimeType = mimeType;
            this.itag = itag;
            this.bitrate = bitrate;
            this.client = client;
            this.userAgent = userAgent;
            this.error = error;
        }

        public static StreamResult ok(String url, String mimeType, int itag, int bitrate,
                                      String client, String userAgent) {
            return new StreamResult(true, url, mimeType, itag, bitrate, client, userAgent, null);
        }

        public static StreamResult fail(String error) {
            return new StreamResult(false, null, null, 0, 0, null, null, error);
        }
    }

    // { clientName, clientVersion, osOrSdk, userAgent, youtubeClientNameId }
    // Try ANDROID first (most reliable without bot check), then IOS, then ANDROID_VR
    private static final String[][] CLIENTS = new String[][]{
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
        },
        {
            "ANDROID_VR",
            "1.60.19",
            "32",
            "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
            "28"
        }
    };

    private InnerTubeResolver() {}

    public static StreamResult resolve(String videoId, String skipClientCsv) {
        if (videoId == null || videoId.trim().isEmpty()) {
            return StreamResult.fail("videoId is required");
        }
        String cleanId = videoId.trim();
        Set<String> skipSet = new HashSet<>();
        if (skipClientCsv != null && !skipClientCsv.trim().isEmpty()) {
            for (String part : skipClientCsv.split(",")) {
                String p = part.trim().toUpperCase();
                if (!p.isEmpty()) skipSet.add(p);
            }
        }

        String lastError = "No direct audio stream found";

        for (String[] client : CLIENTS) {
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

                JSONObject clientObj = new JSONObject();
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

                JSONObject contextObj = new JSONObject();
                contextObj.put("client", clientObj);

                JSONObject payload = new JSONObject();
                payload.put("videoId", cleanId);
                payload.put("context", contextObj);

                byte[] body = payload.toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(body);
                }

                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    lastError = client[0] + " returned HTTP " + code;
                    continue;
                }

                BufferedReader br = new BufferedReader(
                        new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
                br.close();

                JSONObject root = new JSONObject(sb.toString());
                JSONObject playability = root.optJSONObject("playabilityStatus");
                if (playability != null && !"OK".equals(playability.optString("status"))) {
                    lastError = client[0] + " playability=" + playability.optString("status")
                            + " (" + playability.optString("reason", "") + ")";
                    continue;
                }

                JSONObject streamingData = root.optJSONObject("streamingData");
                if (streamingData == null) {
                    lastError = client[0] + " missing streamingData";
                    continue;
                }
                JSONArray formats = streamingData.optJSONArray("adaptiveFormats");
                if (formats == null) {
                    lastError = client[0] + " missing adaptiveFormats";
                    continue;
                }

                JSONObject best = null;
                int bestScore = -1;
                for (int i = 0; i < formats.length(); i++) {
                    JSONObject f = formats.optJSONObject(i);
                    if (f == null) continue;
                    String streamUrl = f.optString("url", "");
                    String mime = f.optString("mimeType", "");
                    if (streamUrl.isEmpty() || !mime.startsWith("audio/")) continue;

                    int itag = f.optInt("itag", 0);
                    int score;
                    if (itag == 140) score = 100;       // AAC 128kbps MP4 (best Android compatibility)
                    else if (mime.startsWith("audio/mp4")) score = 80;
                    else if (itag == 139) score = 70;
                    else if (itag == 251) score = 60;   // Opus WebM
                    else score = 40;

                    if (score > bestScore) {
                        bestScore = score;
                        best = f;
                    }
                }

                if (best != null) {
                    Log.i(TAG, "Resolved " + cleanId + " via " + client[0] + " (itag " + best.optInt("itag", 0) + ")");
                    return StreamResult.ok(
                            best.optString("url"),
                            best.optString("mimeType", "audio/mp4"),
                            best.optInt("itag", 140),
                            best.optInt("bitrate", 128000),
                            client[0],
                            client[3]
                    );
                } else {
                    lastError = client[0] + " had no direct audio URLs";
                }
            } catch (Exception e) {
                lastError = client[0] + " error: " + (e.getMessage() != null ? e.getMessage() : e.toString());
            } finally {
                if (conn != null) conn.disconnect();
            }
        }

        Log.w(TAG, "Failed to resolve " + cleanId + ": " + lastError);
        return StreamResult.fail(lastError);
    }
}
