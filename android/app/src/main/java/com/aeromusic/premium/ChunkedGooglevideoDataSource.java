package com.aeromusic.premium;

import android.net.Uri;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.media3.common.C;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.TransferListener;

import java.io.IOException;
import java.util.Collections;
import java.util.List;
import java.util.Map;

/**
 * Media3 DataSource wrapper that fetches YouTube googlevideo.com audio streams
 * in bounded 1 MB HTTP byte-range chunks (Range: bytes=start-end).
 *
 * YouTube's CDN rejects full-file and open-ended (bytes=0-) requests with HTTP 403,
 * while bounded chunks return HTTP 206 Partial Content. Non-googlevideo URLs
 * (Live FM HLS/MP3, local offline files, proxies) pass straight through untouched.
 */
public final class ChunkedGooglevideoDataSource implements DataSource {

    private static final String TAG = "AeroChunkedDS";
    private static final long CHUNK_SIZE = 512L * 1024L; // 512 KB bounded chunks (fast seek + guaranteed 206)

    public static final class Factory implements DataSource.Factory {
        private final DataSource.Factory upstreamFactory;

        public Factory(DataSource.Factory upstreamFactory) {
            this.upstreamFactory = upstreamFactory;
        }

        @NonNull
        @Override
        public DataSource createDataSource() {
            return new ChunkedGooglevideoDataSource(upstreamFactory.createDataSource());
        }
    }

    private final DataSource upstream;
    private DataSpec originalSpec;
    private boolean chunkedMode = false;
    private long nextPosition = 0L;
    private long totalLength = C.LENGTH_UNSET;
    private long bytesRemainingInRequest = C.LENGTH_UNSET;
    private long bytesRemainingInChunk = 0L;
    private boolean chunkOpen = false;

    public ChunkedGooglevideoDataSource(DataSource upstream) {
        this.upstream = upstream;
    }

    @Override
    public void addTransferListener(@NonNull TransferListener transferListener) {
        upstream.addTransferListener(transferListener);
    }

    @Override
    public long open(@NonNull DataSpec dataSpec) throws IOException {
        this.originalSpec = dataSpec;
        Uri uri = dataSpec.uri;
        String host = uri != null && uri.getHost() != null ? uri.getHost().toLowerCase() : "";

        // Only chunk YouTube googlevideo.com HTTP(S) streams
        if (!host.contains("googlevideo.com")) {
            chunkedMode = false;
            return upstream.open(dataSpec);
        }

        chunkedMode = true;
        nextPosition = Math.max(0L, dataSpec.position);
        totalLength = parseClen(uri);
        bytesRemainingInRequest = dataSpec.length;

        long firstOpen = openNextChunk();
        if (firstOpen == 0L && bytesRemainingInRequest == 0L) {
            return 0L;
        }
        if (bytesRemainingInRequest != C.LENGTH_UNSET) {
            return bytesRemainingInRequest;
        }
        if (totalLength != C.LENGTH_UNSET && totalLength > nextPosition - (bytesRemainingInChunk > 0 ? 0 : 0)) {
            return Math.max(0L, totalLength - dataSpec.position);
        }
        return C.LENGTH_UNSET;
    }

    private long openNextChunk() throws IOException {
        closeUpstreamQuietly();

        if (bytesRemainingInRequest != C.LENGTH_UNSET && bytesRemainingInRequest <= 0L) {
            return 0L;
        }
        if (totalLength != C.LENGTH_UNSET && nextPosition >= totalLength) {
            return 0L;
        }

        long chunkLen = CHUNK_SIZE;
        if (bytesRemainingInRequest != C.LENGTH_UNSET && bytesRemainingInRequest < chunkLen) {
            chunkLen = bytesRemainingInRequest;
        }
        if (totalLength != C.LENGTH_UNSET) {
            long leftInFile = totalLength - nextPosition;
            if (leftInFile <= 0L) return 0L;
            if (leftInFile < chunkLen) chunkLen = leftInFile;
        }

        DataSpec chunkSpec = originalSpec.buildUpon()
                .setPosition(nextPosition)
                .setLength(chunkLen)
                .build();

        long opened = upstream.open(chunkSpec);
        chunkOpen = true;

        // Parse exact total file length from Content-Range header if clen wasn't present
        if (totalLength == C.LENGTH_UNSET) {
            totalLength = parseTotalFromHeaders(upstream.getResponseHeaders());
        }

        bytesRemainingInChunk = opened > 0 ? opened : chunkLen;
        return opened;
    }

    @Override
    public int read(@NonNull byte[] buffer, int offset, int length) throws IOException {
        if (!chunkedMode) {
            return upstream.read(buffer, offset, length);
        }
        if (length == 0) return 0;
        if (bytesRemainingInRequest != C.LENGTH_UNSET && bytesRemainingInRequest <= 0L) {
            return C.RESULT_END_OF_INPUT;
        }

        while (true) {
            if (!chunkOpen || bytesRemainingInChunk <= 0L) {
                long opened = openNextChunk();
                if (opened <= 0L) {
                    return C.RESULT_END_OF_INPUT;
                }
            }

            int toRead = length;
            if (bytesRemainingInChunk < toRead) {
                toRead = (int) bytesRemainingInChunk;
            }
            if (bytesRemainingInRequest != C.LENGTH_UNSET && bytesRemainingInRequest < toRead) {
                toRead = (int) bytesRemainingInRequest;
            }

            int bytesRead = upstream.read(buffer, offset, toRead);
            if (bytesRead == C.RESULT_END_OF_INPUT) {
                bytesRemainingInChunk = 0L;
                closeUpstreamQuietly();
                if (totalLength != C.LENGTH_UNSET && nextPosition >= totalLength) {
                    return C.RESULT_END_OF_INPUT;
                }
                continue;
            }
            if (bytesRead > 0) {
                nextPosition += bytesRead;
                bytesRemainingInChunk -= bytesRead;
                if (bytesRemainingInRequest != C.LENGTH_UNSET) {
                    bytesRemainingInRequest -= bytesRead;
                }
                return bytesRead;
            }
            return bytesRead;
        }
    }

    @Nullable
    @Override
    public Uri getUri() {
        return chunkedMode && originalSpec != null ? originalSpec.uri : upstream.getUri();
    }

    @NonNull
    @Override
    public Map<String, List<String>> getResponseHeaders() {
        return upstream.getResponseHeaders() != null ? upstream.getResponseHeaders() : Collections.emptyMap();
    }

    @Override
    public void close() throws IOException {
        chunkedMode = false;
        originalSpec = null;
        bytesRemainingInChunk = 0L;
        closeUpstreamQuietly();
    }

    private void closeUpstreamQuietly() {
        if (chunkOpen) {
            chunkOpen = false;
            try {
                upstream.close();
            } catch (IOException e) {
                Log.w(TAG, "Upstream close warning: " + e.getMessage());
            }
        }
    }

    private static long parseClen(Uri uri) {
        try {
            String clen = uri.getQueryParameter("clen");
            if (clen != null && !clen.isEmpty()) {
                long v = Long.parseLong(clen);
                if (v > 0) return v;
            }
        } catch (Exception ignored) {}
        return C.LENGTH_UNSET;
    }

    private static long parseTotalFromHeaders(Map<String, List<String>> headers) {
        if (headers == null) return C.LENGTH_UNSET;
        for (Map.Entry<String, List<String>> entry : headers.entrySet()) {
            if (entry.getKey() != null && entry.getKey().equalsIgnoreCase("content-range")) {
                List<String> vals = entry.getValue();
                if (vals != null && !vals.isEmpty()) {
                    String cr = vals.get(0); // e.g. "bytes 0-524287/2370514"
                    int slash = cr.lastIndexOf('/');
                    if (slash >= 0 && slash + 1 < cr.length()) {
                        try {
                            long total = Long.parseLong(cr.substring(slash + 1).trim());
                            if (total > 0) return total;
                        } catch (NumberFormatException ignored) {}
                    }
                }
            }
        }
        return C.LENGTH_UNSET;
    }
}
