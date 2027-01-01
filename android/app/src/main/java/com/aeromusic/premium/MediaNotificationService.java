package com.aeromusic.premium;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.audiofx.Equalizer;
import android.net.Uri;
import android.os.AsyncTask;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import android.util.Log;
import android.util.LruCache;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.media.app.NotificationCompat.MediaStyle;
import androidx.media.session.MediaButtonReceiver;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.database.StandaloneDatabaseProvider;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.cache.CacheDataSource;
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor;
import androidx.media3.datasource.cache.SimpleCache;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Foreground media playback service powered by Google Media3 ExoPlayer.
 * Handles both online YouTube googlevideo.com adaptive audio streams (itag 140/139/251)
 * and local offline audio files reliably in the foreground, background, and screen-off.
 */
public class MediaNotificationService extends Service implements AudioManager.OnAudioFocusChangeListener {

    private static final String TAG = "AeroMusicService";

    public static final String CHANNEL_ID       = "aeromusic_playback";
    public static final String ACTION_PLAY      = "com.aeromusic.premium.ACTION_PLAY";
    public static final String ACTION_PAUSE     = "com.aeromusic.premium.ACTION_PAUSE";
    public static final String ACTION_NEXT      = "com.aeromusic.premium.ACTION_NEXT";
    public static final String ACTION_PREV      = "com.aeromusic.premium.ACTION_PREV";
    public static final String ACTION_LIKE      = "com.aeromusic.premium.ACTION_LIKE";
    public static final String ACTION_UPDATE    = "com.aeromusic.premium.ACTION_UPDATE";
    public static final String ACTION_SET_QUEUE = "com.aeromusic.premium.ACTION_SET_QUEUE";
    public static final String ACTION_SET_EQ    = "com.aeromusic.premium.ACTION_SET_EQ";
    public static final String ACTION_STOP      = "com.aeromusic.premium.ACTION_STOP";
    public static final String BROADCAST_ACTION = "com.aeromusic.premium.MEDIA_ACTION";

    private static final long AUDIO_CACHE_MAX_BYTES = 150L * 1024L * 1024L; // 150 MB LRU disk cache
    private static SimpleCache sharedAudioCache = null;

    private static final class QueueItem {
        final String videoId;
        final String title;
        final String artist;
        final String artwork;

        QueueItem(String videoId, String title, String artist, String artwork) {
            this.videoId = videoId;
            this.title = title;
            this.artist = artist;
            this.artwork = artwork;
        }
    }

    public static final int NOTIFICATION_ID = 7001;

    private static final String DEFAULT_UA =
            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36";

    private MediaSessionCompat mediaSession;
    private NotificationManager notificationManager;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;

    // Headphone unplug receiver
    private final BroadcastReceiver becomingNoisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                handlePauseAction();
                showNotification(lastBitmap);
            }
        }
    };

    // Media3 ExoPlayer for rock-solid background playback
    private ExoPlayer exoPlayer;
    private String currentUrl = "";
    private String currentUserAgent = DEFAULT_UA;
    private boolean isPrepared = false;
    private boolean isBuffering = false;
    private String lastError = "";
    private boolean resumeOnFocusGain = false;
    private boolean isForegroundStarted = false;

    // Native background queue for zero-WebView track transitions (Spotify-style)
    private final List<QueueItem> nativeQueue = new ArrayList<>();
    private int nativeQueueIndex = -1;
    private volatile int queueGeneration = 0;
    private final ExecutorService resolveExecutor = Executors.newSingleThreadExecutor();

    // Native Android hardware Equalizer attached to ExoPlayer's audio session
    private Equalizer hardwareEq = null;
    private boolean eqEnabled = true;
    private final float[] eqBandGainsDb = new float[]{0f, 0f, 0f, 0f, 0f};

    private final Handler progressHandler = new Handler(Looper.getMainLooper());
    private final Runnable progressUpdater = new Runnable() {
        @Override
        public void run() {
            if (exoPlayer != null && !currentUrl.isEmpty()) {
                long current = exoPlayer.getCurrentPosition();
                long duration = exoPlayer.getDuration();
                if (duration != C.TIME_UNSET && duration > 0) {
                    lastDurationMs = duration;
                    lastPositionMs = Math.max(0, current);
                    if (exoPlayer.isPlaying()) {
                        broadcastTimeUpdate(current / 1000.0, duration / 1000.0);
                    }
                }
            }
            progressHandler.postDelayed(this, 500);
        }
    };

    // Last known metadata/playback state
    private String  lastTitle      = "AeroMusic";
    private String  lastArtist     = "";
    private String  lastArtwork    = "";
    private boolean lastIsPlaying  = false;
    private float   lastVolume     = 1.0f;
    private float   lastPlaybackRate = 1.0f;
    private int     gaplessQueuedNextIndex = -1;
    private long    lastDurationMs = 0;
    private long    lastPositionMs = 0;
    private Bitmap  lastBitmap     = null;
    private final LruCache<String, Bitmap> artworkCache = new LruCache<>(20);
    private PowerManager.WakeLock wakeLock = null;

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();

        audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "AeroMusic:PlaybackWakeLock");
                wakeLock.setReferenceCounted(false);
            }
        } catch (Exception e) {
            Log.w(TAG, "Could not initialize WakeLock: " + e.getMessage());
        }

        ComponentName mbr = new ComponentName(this, MediaButtonReceiver.class);
        mediaSession = new MediaSessionCompat(this, "AeroMusicSession", mbr, null);
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                handlePlayAction();
            }

            @Override
            public void onPause() {
                handlePauseAction();
            }

            @Override
            public void onSkipToNext() {
                broadcastAction("next");
            }

            @Override
            public void onSkipToPrevious() {
                broadcastAction("prev");
            }

            @Override
            public void onSeekTo(long pos) {
                lastPositionMs = Math.max(0, pos);
                if (exoPlayer != null && !currentUrl.isEmpty()) {
                    exoPlayer.seekTo(lastPositionMs);
                }
                updateMediaSession();
                broadcastSeek(lastPositionMs / 1000.0);
            }
        });

        Intent mediaButtonIntent = new Intent(Intent.ACTION_MEDIA_BUTTON);
        mediaButtonIntent.setClass(this, MediaButtonReceiver.class);
        PendingIntent mbrIntent = PendingIntent.getBroadcast(this, 0, mediaButtonIntent, PendingIntent.FLAG_IMMUTABLE);
        mediaSession.setMediaButtonReceiver(mbrIntent);
        mediaSession.setFlags(MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS | MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS);
        mediaSession.setActive(true);

        initExoPlayer(DEFAULT_UA);

        registerReceiver(becomingNoisyReceiver, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
        progressHandler.post(progressUpdater);
    }

    private synchronized SimpleCache getAudioCache() {
        if (sharedAudioCache == null) {
            try {
                File cacheDir = new File(getCacheDir(), "aeromusic_audio_cache");
                LeastRecentlyUsedCacheEvictor evictor = new LeastRecentlyUsedCacheEvictor(AUDIO_CACHE_MAX_BYTES);
                StandaloneDatabaseProvider dbProvider = new StandaloneDatabaseProvider(getApplicationContext());
                sharedAudioCache = new SimpleCache(cacheDir, evictor, dbProvider);
            } catch (Exception e) {
                Log.w(TAG, "SimpleCache init skipped: " + e.getMessage());
                return null;
            }
        }
        return sharedAudioCache;
    }

    private void initExoPlayer(String userAgent) {
        releaseExoPlayer();
        currentUserAgent = (userAgent != null && !userAgent.isEmpty()) ? userAgent : DEFAULT_UA;

        DefaultHttpDataSource.Factory httpFactory = new DefaultHttpDataSource.Factory()
                .setUserAgent(currentUserAgent)
                .setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(10000)
                .setReadTimeoutMs(15000);

        DataSource.Factory chunkedHttpFactory = new ChunkedGooglevideoDataSource.Factory(httpFactory);
        DataSource.Factory upstreamFactory = new DefaultDataSource.Factory(getApplicationContext(), chunkedHttpFactory);
        SimpleCache cache = getAudioCache();
        DataSource.Factory dataSourceFactory = (cache != null)
                ? new CacheDataSource.Factory()
                        .setCache(cache)
                        .setUpstreamDataSourceFactory(upstreamFactory)
                        .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
                : upstreamFactory;

        androidx.media3.common.AudioAttributes m3AudioAttrs = new androidx.media3.common.AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build();

        // We manage AudioFocus manually so WebView playback (Live FM / MV video)
        // never triggers the AudioFocus self-kill loop.
        exoPlayer = new ExoPlayer.Builder(getApplicationContext())
                .setMediaSourceFactory(new DefaultMediaSourceFactory(dataSourceFactory))
                .setAudioAttributes(m3AudioAttrs, false)
                .setWakeMode(C.WAKE_MODE_NETWORK)
                .build();

        exoPlayer.setVolume(lastVolume);
        exoPlayer.setPlaybackParameters(new PlaybackParameters(lastPlaybackRate));
        attachHardwareEqualizer();
        exoPlayer.addListener(new Player.Listener() {
            @Override
            public void onMediaItemTransition(MediaItem mediaItem, int reason) {
                if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO && gaplessQueuedNextIndex >= 0) {
                    final QueueItem transitionedItem;
                    final int newIdx = gaplessQueuedNextIndex;
                    gaplessQueuedNextIndex = -1;
                    synchronized (nativeQueue) {
                        if (newIdx < nativeQueue.size()) {
                            nativeQueueIndex = newIdx;
                            transitionedItem = nativeQueue.get(newIdx);
                        } else {
                            transitionedItem = null;
                        }
                    }
                    if (transitionedItem != null) {
                        Log.i(TAG, "Gapless auto-transitioned to: " + transitionedItem.title);
                        lastTitle = transitionedItem.title;
                        lastArtist = transitionedItem.artist;
                        lastArtwork = transitionedItem.artwork;
                        lastPositionMs = 0;
                        lastIsPlaying = true;
                        File local = findLocalOfflineFile(transitionedItem.videoId);
                        if (local != null) currentUrl = Uri.fromFile(local).toString();
                        Intent adv = new Intent(BROADCAST_ACTION);
                        adv.setPackage(getPackageName());
                        adv.putExtra("action", "queueAdvance");
                        adv.putExtra("videoId", transitionedItem.videoId);
                        adv.putExtra("index", newIdx);
                        sendBroadcast(adv);
                        updateMediaSession();
                        showNotification(lastBitmap);
                        if (lastArtwork != null && !lastArtwork.isEmpty()) {
                            new ArtworkLoader().execute(lastArtwork);
                        }
                        tryPrequeueNextGaplessOffline(newIdx);
                    }
                }
            }

            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (playbackState == Player.STATE_BUFFERING) {
                    isBuffering = true;
                    if (!currentUrl.isEmpty()) {
                        broadcastAction("buffering");
                        updateMediaSession();
                    }
                } else if (playbackState == Player.STATE_READY) {
                    isPrepared = true;
                    isBuffering = false;
                    lastError = "";
                    if (hardwareEq == null) {
                        attachHardwareEqualizer();
                    }
                    long dur = exoPlayer.getDuration();
                    if (dur != C.TIME_UNSET && dur > 0) {
                        lastDurationMs = dur;
                    }
                    broadcastAction("prepared");
                    updateMediaSession();
                    showNotification(lastBitmap);
                } else if (playbackState == Player.STATE_ENDED) {
                    isPrepared = false;
                    isBuffering = false;
                    lastIsPlaying = false;
                    currentUrl = "";
                    if (tryAdvanceNativeQueue(1)) {
                        return;
                    }
                    releaseWakeLock();
                    updateMediaSession();
                    showNotification(lastBitmap);
                    broadcastAction("ended");
                    stopForeground(false);
                }
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                if (currentUrl.isEmpty()) return;
                if (isPrepared) {
                    lastIsPlaying = isPlaying;
                }
                updateMediaSession();
                showNotification(lastBitmap);
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                String codeName = error.getErrorCodeName();
                String msg = error.getMessage() != null ? error.getMessage() : "Unknown ExoPlayer error";
                Log.e(TAG, "ExoPlayer error (" + codeName + "): " + msg);
                currentUrl = "";
                isPrepared = false;
                isBuffering = false;
                lastIsPlaying = false;
                lastError = codeName + ": " + msg;
                releaseWakeLock();
                updateMediaSession();
                showNotification(lastBitmap);
                broadcastError(codeName, msg);
            }
        });
    }

    private void attachHardwareEqualizer() {
        releaseHardwareEqualizer();
        if (exoPlayer == null) return;
        try {
            int sessionId = exoPlayer.getAudioSessionId();
            if (sessionId == C.AUDIO_SESSION_ID_UNSET || sessionId <= 0) return;
            hardwareEq = new Equalizer(0, sessionId);
            applyHardwareEqualizerSettings();
        } catch (Throwable t) {
            Log.w(TAG, "Hardware Equalizer unavailable on this device: " + t.getMessage());
            hardwareEq = null;
        }
    }

    private void releaseHardwareEqualizer() {
        if (hardwareEq != null) {
            try {
                hardwareEq.release();
            } catch (Throwable ignored) {}
            hardwareEq = null;
        }
    }

    private void applyHardwareEqualizerSettings() {
        if (hardwareEq == null) return;
        try {
            hardwareEq.setEnabled(eqEnabled);
            short numBands = hardwareEq.getNumberOfBands();
            short[] range = hardwareEq.getBandLevelRange(); // millibels (typically -1500..+1500)
            if (numBands <= 0 || range == null || range.length < 2) return;
            short minMb = range[0];
            short maxMb = range[1];
            for (short b = 0; b < numBands; b++) {
                int srcIdx = Math.min(eqBandGainsDb.length - 1, Math.round((float) b * (eqBandGainsDb.length - 1) / Math.max(1, numBands - 1)));
                float gainDb = eqEnabled ? eqBandGainsDb[srcIdx] : 0f;
                int targetMb = Math.round(gainDb * 100f);
                short clamped = (short) Math.max(minMb, Math.min(maxMb, targetMb));
                hardwareEq.setBandLevel(b, clamped);
            }
        } catch (Throwable t) {
            Log.w(TAG, "Failed to apply hardware EQ settings: " + t.getMessage());
        }
    }

    private void releaseExoPlayer() {
        releaseHardwareEqualizer();
        if (exoPlayer != null) {
            try {
                exoPlayer.stop();
                exoPlayer.release();
            } catch (Exception ignored) {}
            exoPlayer = null;
        }
    }

    private void acquireWakeLock() {
        if (wakeLock != null && !wakeLock.isHeld()) {
            try {
                wakeLock.acquire(24 * 60 * 60 * 1000L);
            } catch (Exception e) {
                Log.w(TAG, "Failed to acquire wakeLock: " + e.getMessage());
            }
        }
    }

    private void releaseWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) {
            try {
                wakeLock.release();
            } catch (Exception e) {
                Log.w(TAG, "Failed to release wakeLock: " + e.getMessage());
            }
        }
    }

    private void handlePlayAction() {
        lastIsPlaying = true;
        acquireWakeLock();
        if (!currentUrl.isEmpty()) {
            requestAudioFocus();
            playExoPlayer();
        }
        broadcastAction("play");
        updateMediaSession();
        showNotification(lastBitmap);
    }

    private void handlePauseAction() {
        lastIsPlaying = false;
        releaseWakeLock();
        pauseExoPlayer();
        broadcastAction("pause");
        updateMediaSession();
        showNotification(lastBitmap);
        stopForeground(false);
    }

    private void playExoPlayer() {
        if (exoPlayer != null && !currentUrl.isEmpty()) {
            try {
                exoPlayer.setVolume(lastVolume);
                exoPlayer.play();
            } catch (Exception e) {
                Log.e(TAG, "playExoPlayer error: " + e.getMessage());
            }
        }
    }

    private void pauseExoPlayer() {
        if (exoPlayer != null) {
            try {
                exoPlayer.pause();
            } catch (Exception e) {
                Log.e(TAG, "pauseExoPlayer error: " + e.getMessage());
            }
        }
    }

    private void broadcastSeek(double seconds) {
        Intent i = new Intent(BROADCAST_ACTION);
        i.setPackage(getPackageName());
        i.putExtra("action", "seek");
        i.putExtra("position", seconds);
        sendBroadcast(i);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        MediaButtonReceiver.handleIntent(mediaSession, intent);
        if (!isForegroundStarted) {
            try {
                showNotification(lastBitmap);
            } catch (Exception e) {
                Log.w(TAG, "Early startForeground fallback failed: " + e.getMessage());
            }
        }
        if (intent == null) return START_STICKY;

        String action = intent.getAction();
        if (action == null) action = ACTION_UPDATE;

        switch (action) {
            case ACTION_PLAY:
                handlePlayAction();
                return START_STICKY;
            case ACTION_PAUSE:
                handlePauseAction();
                return START_STICKY;
            case ACTION_NEXT:
                if (!tryAdvanceNativeQueue(1)) {
                    broadcastAction("next");
                }
                return START_STICKY;
            case ACTION_PREV:
                if (!tryAdvanceNativeQueue(-1)) {
                    broadcastAction("prev");
                }
                return START_STICKY;
            case ACTION_LIKE:
                broadcastAction("like");
                return START_STICKY;
            case ACTION_SET_QUEUE:
                updateNativeQueue(intent.getStringExtra("queueJson"), intent.getIntExtra("queueIndex", -1));
                return START_STICKY;
            case ACTION_SET_EQ:
                eqEnabled = intent.getBooleanExtra("eqEnabled", true);
                String eqBandsCsv = intent.getStringExtra("eqBands");
                if (eqBandsCsv != null && !eqBandsCsv.isEmpty()) {
                    String[] parts = eqBandsCsv.split(",");
                    for (int i = 0; i < Math.min(eqBandGainsDb.length, parts.length); i++) {
                        try {
                            eqBandGainsDb[i] = Float.parseFloat(parts[i].trim());
                        } catch (NumberFormatException ignored) {}
                    }
                }
                if (hardwareEq == null) {
                    attachHardwareEqualizer();
                } else {
                    applyHardwareEqualizerSettings();
                }
                return START_STICKY;
            case ACTION_STOP:
                lastIsPlaying = false;
                currentUrl = "";
                isPrepared = false;
                if (exoPlayer != null) {
                    try {
                        exoPlayer.stop();
                        exoPlayer.clearMediaItems();
                    } catch (Exception ignored) {}
                }
                abandonAudioFocus();
                releaseWakeLock();
                isForegroundStarted = false;
                stopForeground(true);
                stopSelf();
                return START_NOT_STICKY;
            default:
                break; // ACTION_UPDATE
        }

        String nextTitle = intent.getStringExtra("title");
        String nextArtist = intent.getStringExtra("artist");
        String nextArtwork = intent.getStringExtra("artwork");
        if (nextTitle != null) lastTitle = nextTitle;
        if (nextArtist != null) lastArtist = nextArtist;
        if (nextArtwork != null) lastArtwork = nextArtwork;
        // Preserve real error/stopped state on metadata-only updates (no url)
        boolean incomingIsPlaying = intent.getBooleanExtra("isPlaying", false);
        String url = intent.getStringExtra("url");
        if (url == null && currentUrl.isEmpty() && !lastError.isEmpty()) {
            lastIsPlaying = false;
        } else {
            lastIsPlaying = incomingIsPlaying;
        }

        long durationMs = intent.getLongExtra("durationMs", 0);
        long positionMs = intent.getLongExtra("positionMs", 0);
        if (durationMs > 0) lastDurationMs = durationMs;
        if (positionMs >= 0) lastPositionMs = positionMs;

        float volume = intent.getFloatExtra("volume", -1f);
        if (volume >= 0f && volume <= 1f) {
            lastVolume = volume;
            if (exoPlayer != null) {
                exoPlayer.setVolume(lastVolume);
            }
        }

        float playbackRate = intent.getFloatExtra("playbackRate", -1f);
        if (playbackRate >= 0.5f && playbackRate <= 2.0f) {
            lastPlaybackRate = playbackRate;
            if (exoPlayer != null) {
                exoPlayer.setPlaybackParameters(new PlaybackParameters(lastPlaybackRate));
            }
        }

        String userAgent = intent.getStringExtra("userAgent");
        int seekToMs = intent.getIntExtra("seekTo", -1);

        // Explicit handoff back to WebView (Live FM HLS / MV video)
        if ("__WEBVIEW__".equals(url)) {
            currentUrl = "";
            isPrepared = false;
            abandonAudioFocus();
            if (exoPlayer != null) {
                try {
                    exoPlayer.stop();
                    exoPlayer.clearMediaItems();
                } catch (Exception ignored) {}
            }
        } else if (url != null && !url.isEmpty() && !isSameMediaUrl(url, currentUrl)) {
            currentUrl = url;
            isPrepared = false;
            isBuffering = true;
            lastError = "";

            String desiredUa = (userAgent != null && !userAgent.isEmpty()) ? userAgent : DEFAULT_UA;
            if (exoPlayer == null || !desiredUa.equals(currentUserAgent)) {
                initExoPlayer(desiredUa);
            }

            try {
                Uri mediaUri = resolveMediaUri(url);

                gaplessQueuedNextIndex = -1;
                MediaItem mediaItem = MediaItem.fromUri(mediaUri);
                exoPlayer.setMediaItem(mediaItem);
                if (seekToMs > 0) {
                    exoPlayer.seekTo(seekToMs);
                }
                exoPlayer.setVolume(lastVolume);
                exoPlayer.prepare();
                if ("file".equals(mediaUri.getScheme())) {
                    tryPrequeueNextGaplessOffline(nativeQueueIndex);
                }
                if (lastIsPlaying) {
                    acquireWakeLock();
                    requestAudioFocus();
                    exoPlayer.setPlayWhenReady(true);
                } else {
                    exoPlayer.setPlayWhenReady(false);
                }
            } catch (Exception e) {
                Log.e(TAG, "Error preparing ExoPlayer source: " + e.getMessage());
                currentUrl = "";
                isPrepared = false;
                broadcastAction("error");
            }
        } else {
            // Metadata / play-pause / seek update for active track
            if (!currentUrl.isEmpty() && exoPlayer != null) {
                if (lastIsPlaying) {
                    acquireWakeLock();
                    requestAudioFocus();
                    exoPlayer.setPlayWhenReady(true);
                } else {
                    releaseWakeLock();
                    exoPlayer.setPlayWhenReady(false);
                }
                if (seekToMs >= 0) {
                    exoPlayer.seekTo(seekToMs);
                }
            } else if (lastIsPlaying) {
                // WebView mode (Live FM / MV video): keep WakeLock only, do NOT steal AudioFocus
                acquireWakeLock();
            } else {
                releaseWakeLock();
            }
        }

        updateMediaSession();
        showNotification(lastBitmap);

        if (lastArtwork != null && !lastArtwork.isEmpty()) {
            new ArtworkLoader().execute(lastArtwork);
        }

        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if (!lastIsPlaying) {
            stopSelf();
        }
        super.onTaskRemoved(rootIntent);
    }

    private void updateMediaSession() {
        MediaMetadataCompat.Builder metaBuilder = new MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, lastTitle)
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, lastArtist);

        if (lastDurationMs > 0) {
            metaBuilder.putLong(MediaMetadataCompat.METADATA_KEY_DURATION, lastDurationMs);
        }
        if (lastBitmap != null) {
            metaBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, lastBitmap);
        }
        mediaSession.setMetadata(metaBuilder.build());

        long actions = PlaybackStateCompat.ACTION_PLAY | PlaybackStateCompat.ACTION_PAUSE
                | PlaybackStateCompat.ACTION_SKIP_TO_NEXT | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
                | PlaybackStateCompat.ACTION_SEEK_TO | PlaybackStateCompat.ACTION_PLAY_PAUSE;

        long currentPos = (!currentUrl.isEmpty() && exoPlayer != null)
                ? Math.max(0, exoPlayer.getCurrentPosition())
                : lastPositionMs;

        int sessionState;
        if (!currentUrl.isEmpty() && isBuffering && lastIsPlaying) {
            sessionState = PlaybackStateCompat.STATE_BUFFERING;
        } else if (lastIsPlaying && (!currentUrl.isEmpty() || isPrepared)) {
            sessionState = PlaybackStateCompat.STATE_PLAYING;
        } else {
            sessionState = PlaybackStateCompat.STATE_PAUSED;
        }

        PlaybackStateCompat state = new PlaybackStateCompat.Builder()
                .setActions(actions)
                .setState(sessionState, currentPos, sessionState == PlaybackStateCompat.STATE_PLAYING ? 1.0f : 0.0f)
                .build();
        mediaSession.setPlaybackState(state);
    }

    private void showNotification(Bitmap artwork) {
        PendingIntent openApp = PendingIntent.getActivity(
                this, 0,
                new Intent(this, MainActivity.class),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        NotificationCompat.Action prevAction = new NotificationCompat.Action(
                android.R.drawable.ic_media_previous, "Previous",
                makeServicePendingIntent(ACTION_PREV, 0));

        int ppIcon = lastIsPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play;
        String ppAct = lastIsPlaying ? ACTION_PAUSE : ACTION_PLAY;
        NotificationCompat.Action playPauseAction = new NotificationCompat.Action(
                ppIcon, lastIsPlaying ? "Pause" : "Play",
                makeServicePendingIntent(ppAct, 1));

        NotificationCompat.Action nextAction = new NotificationCompat.Action(
                android.R.drawable.ic_media_next, "Next",
                makeServicePendingIntent(ACTION_NEXT, 2));

        NotificationCompat.Action likeAction = new NotificationCompat.Action(
                android.R.drawable.btn_star_big_off, "Like",
                makeServicePendingIntent(ACTION_LIKE, 3));

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle(lastTitle)
                .setContentText(lastArtist)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentIntent(openApp)
                .setOngoing(lastIsPlaying)
                .setShowWhen(false)
                .setSilent(true)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .addAction(prevAction)
                .addAction(playPauseAction)
                .addAction(nextAction)
                .addAction(likeAction)
                .setStyle(new MediaStyle()
                        .setMediaSession(mediaSession.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2));

        if (artwork != null) {
            builder.setLargeIcon(artwork);
        }

        Notification notification = builder.build();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
        isForegroundStarted = true;
        if (!lastIsPlaying) {
            releaseWakeLock();
            stopForeground(false);
            isForegroundStarted = false;
            notificationManager.notify(NOTIFICATION_ID, notification);
        } else {
            acquireWakeLock();
        }
    }

    private PendingIntent makeServicePendingIntent(String action, int requestCode) {
        Intent i = new Intent(this, MediaNotificationService.class);
        i.setAction(action);
        return PendingIntent.getService(
                this, requestCode, i,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private void createNotificationChannel() {
        notificationManager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID, "AeroMusic Playback", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("Now Playing controls");
            ch.setShowBadge(false);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            ch.setSound(null, null);
            notificationManager.createNotificationChannel(ch);
        }
    }

    private boolean requestAudioFocus() {
        if (audioManager == null) return false;
        int result;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            AudioAttributes aa = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build();
            audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(aa)
                    .setAcceptsDelayedFocusGain(true)
                    .setOnAudioFocusChangeListener(this)
                    .build();
            result = audioManager.requestAudioFocus(audioFocusRequest);
        } else {
            //noinspection deprecation
            result = audioManager.requestAudioFocus(this, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
        }
        return result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private void abandonAudioFocus() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
                audioFocusRequest = null;
            } else {
                //noinspection deprecation
                audioManager.abandonAudioFocus(this);
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onAudioFocusChange(int focusChange) {
        if (currentUrl == null || currentUrl.isEmpty()) return;
        switch (focusChange) {
            case AudioManager.AUDIOFOCUS_GAIN:
                if (exoPlayer != null) {
                    exoPlayer.setVolume(lastVolume);
                }
                if (resumeOnFocusGain) {
                    handlePlayAction();
                    resumeOnFocusGain = false;
                }
                break;
            case AudioManager.AUDIOFOCUS_LOSS:
                handlePauseAction();
                resumeOnFocusGain = false;
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
                handlePauseAction();
                resumeOnFocusGain = true;
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                if (exoPlayer != null) {
                    exoPlayer.setVolume(Math.min(lastVolume, 0.2f));
                }
                break;
        }
    }

    private void updateNativeQueue(String queueJson, int index) {
        synchronized (nativeQueue) {
            nativeQueue.clear();
            nativeQueueIndex = -1;
            if (queueJson == null || queueJson.isEmpty()) return;
            try {
                JSONArray arr = new JSONArray(queueJson);
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject obj = arr.optJSONObject(i);
                    if (obj == null) continue;
                    String vid = obj.optString("id", "").trim();
                    if (vid.isEmpty()) continue;
                    nativeQueue.add(new QueueItem(
                            vid,
                            obj.optString("title", "AeroMusic"),
                            obj.optString("artist", ""),
                            obj.optString("thumbnail", "")
                    ));
                }
                if (index >= 0 && index < nativeQueue.size()) {
                    nativeQueueIndex = index;
                }
            } catch (Exception e) {
                Log.w(TAG, "Failed to parse native queue JSON: " + e.getMessage());
            }
        }
    }

    /**
     * Advances the native queue and resolves the next YouTube stream directly inside Java,
     * keeping background playback alive even if the WebView is asleep or suspended.
     */
    private boolean tryAdvanceNativeQueue(int delta) {
        final QueueItem nextItem;
        final int nextIdx;
        final int gen;
        synchronized (nativeQueue) {
            if (nativeQueue.size() <= 1 || nativeQueueIndex < 0) return false;
            nextIdx = (nativeQueueIndex + delta + nativeQueue.size()) % nativeQueue.size();
            nextItem = nativeQueue.get(nextIdx);
            nativeQueueIndex = nextIdx;
            gen = ++queueGeneration;
        }
        if (nextItem == null || nextItem.videoId.isEmpty()) return false;

        lastTitle = nextItem.title;
        lastArtist = nextItem.artist;
        lastArtwork = nextItem.artwork;
        lastIsPlaying = true;
        isBuffering = true;
        isPrepared = false;
        lastError = "";
        lastDurationMs = 0;
        lastPositionMs = 0;
        acquireWakeLock();
        updateMediaSession();
        showNotification(lastBitmap);
        if (lastArtwork != null && !lastArtwork.isEmpty()) {
            new ArtworkLoader().execute(lastArtwork);
        }

        // Notify React if awake so the UI mirrors native track advancement
        Intent adv = new Intent(BROADCAST_ACTION);
        adv.setPackage(getPackageName());
        adv.putExtra("action", "queueAdvance");
        adv.putExtra("videoId", nextItem.videoId);
        adv.putExtra("index", nextIdx);
        sendBroadcast(adv);

        // Prefer local downloaded audio file so offline playlists auto-advance seamlessly
        File localFile = findLocalOfflineFile(nextItem.videoId);
        if (localFile != null) {
            Log.i(TAG, "Native queue advancing to offline file: " + localFile.getAbsolutePath());
            startPreparedStream(Uri.fromFile(localFile).toString(), DEFAULT_UA);
            tryPrequeueNextGaplessOffline(nextIdx);
            return true;
        }

        resolveExecutor.execute(() -> {
            InnerTubeResolver.StreamResult res = InnerTubeResolver.resolve(nextItem.videoId, "");
            progressHandler.post(() -> {
                if (gen != queueGeneration) return;
                if (!res.success || res.url == null || res.url.isEmpty()) {
                    Log.w(TAG, "Native queue resolve failed for " + nextItem.videoId + ": " + res.error);
                    lastIsPlaying = false;
                    isBuffering = false;
                    lastError = res.error != null ? res.error : "Resolve failed";
                    releaseWakeLock();
                    updateMediaSession();
                    showNotification(lastBitmap);
                    broadcastError("RESOLVE_FAILED", lastError);
                    return;
                }
                startPreparedStream(res.url, res.userAgent);
            });
        });
        return true;
    }

    private File findLocalOfflineFile(String videoId) {
        if (videoId == null || videoId.isEmpty()) return null;
        File offlineDir = new File(getFilesDir(), "offline_audio");
        File mp3 = new File(offlineDir, videoId + ".mp3");
        if (mp3.exists() && mp3.length() > 0) {
            return mp3;
        }
        return null;
    }

    private Uri resolveMediaUri(String url) {
        if (url == null || url.isEmpty()) return Uri.EMPTY;
        int capIdx = url.indexOf("/_capacitor_file_/");
        if (capIdx >= 0) {
            String decodedPath = Uri.decode(url.substring(capIdx + "/_capacitor_file_".length()));
            if (!decodedPath.startsWith("/")) decodedPath = "/" + decodedPath;
            return Uri.fromFile(new File(decodedPath));
        } else if (url.startsWith("/")) {
            return Uri.fromFile(new File(url));
        } else {
            return Uri.parse(url);
        }
    }

    private boolean isSameMediaUrl(String a, String b) {
        if (a == null || b == null || a.isEmpty() || b.isEmpty()) return false;
        if (a.equals(b)) return true;
        try {
            return resolveMediaUri(a).toString().equals(resolveMediaUri(b).toString());
        } catch (Exception e) {
            return false;
        }
    }

    private void tryPrequeueNextGaplessOffline(int currentIdx) {
        if (exoPlayer == null) return;
        final int candidateIdx;
        final QueueItem candidateItem;
        synchronized (nativeQueue) {
            if (nativeQueue.size() <= 1 || currentIdx < 0) return;
            candidateIdx = (currentIdx + 1) % nativeQueue.size();
            if (candidateIdx == currentIdx) return;
            candidateItem = nativeQueue.get(candidateIdx);
        }
        if (candidateItem == null) return;
        File nextOffline = findLocalOfflineFile(candidateItem.videoId);
        if (nextOffline != null) {
            try {
                exoPlayer.addMediaItem(MediaItem.fromUri(Uri.fromFile(nextOffline)));
                gaplessQueuedNextIndex = candidateIdx;
                Log.i(TAG, "Pre-queued gapless offline track: " + candidateItem.title);
            } catch (Exception e) {
                gaplessQueuedNextIndex = -1;
                Log.w(TAG, "Gapless pre-queue skipped: " + e.getMessage());
            }
        } else {
            gaplessQueuedNextIndex = -1;
        }
    }

    private void startPreparedStream(String url, String userAgent) {
        currentUrl = url;
        isPrepared = false;
        isBuffering = true;
        lastError = "";
        String desiredUa = (userAgent != null && !userAgent.isEmpty()) ? userAgent : DEFAULT_UA;
        if (exoPlayer == null || !desiredUa.equals(currentUserAgent)) {
            initExoPlayer(desiredUa);
        }
        try {
            gaplessQueuedNextIndex = -1;
            MediaItem mediaItem = MediaItem.fromUri(resolveMediaUri(url));
            exoPlayer.setMediaItem(mediaItem);
            exoPlayer.setVolume(lastVolume);
            exoPlayer.prepare();
            acquireWakeLock();
            requestAudioFocus();
            exoPlayer.setPlayWhenReady(true);
            updateMediaSession();
            showNotification(lastBitmap);
        } catch (Exception e) {
            Log.e(TAG, "startPreparedStream error: " + e.getMessage());
            currentUrl = "";
            isPrepared = false;
            isBuffering = false;
            lastIsPlaying = false;
            lastError = e.getMessage() != null ? e.getMessage() : "Playback error";
            releaseWakeLock();
            updateMediaSession();
            showNotification(lastBitmap);
            broadcastError("PREPARE_ERROR", lastError);
        }
    }

    private void broadcastAction(String action) {
        Intent i = new Intent(BROADCAST_ACTION);
        i.setPackage(getPackageName());
        i.putExtra("action", action);
        sendBroadcast(i);
    }

    private void broadcastError(String errorCode, String errorMessage) {
        Intent i = new Intent(BROADCAST_ACTION);
        i.setPackage(getPackageName());
        i.putExtra("action", "error");
        i.putExtra("errorCode", errorCode != null ? errorCode : "UNKNOWN");
        i.putExtra("errorMessage", errorMessage != null ? errorMessage : "");
        sendBroadcast(i);
    }

    private void broadcastTimeUpdate(double currentTime, double duration) {
        Intent i = new Intent(BROADCAST_ACTION);
        i.setPackage(getPackageName());
        i.putExtra("action", "timeUpdate");
        i.putExtra("currentTime", currentTime);
        i.putExtra("duration", duration);
        sendBroadcast(i);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        releaseWakeLock();
        abandonAudioFocus();
        try {
            unregisterReceiver(becomingNoisyReceiver);
        } catch (Exception ignored) {}
        progressHandler.removeCallbacks(progressUpdater);
        resolveExecutor.shutdownNow();
        releaseExoPlayer();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
        }
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    private class ArtworkLoader extends AsyncTask<String, Void, Bitmap> {
        private String requestedUrl = "";

        @Override
        protected Bitmap doInBackground(String... urls) {
            if (urls == null || urls.length == 0 || urls[0] == null || urls[0].isEmpty()) return null;
            requestedUrl = urls[0];
            Bitmap cached = artworkCache.get(requestedUrl);
            if (cached != null && !cached.isRecycled()) {
                return cached;
            }
            try {
                URL url = new URL(requestedUrl);
                HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(8000);
                conn.setDoInput(true);
                conn.connect();
                InputStream is = conn.getInputStream();
                Bitmap bmp = BitmapFactory.decodeStream(is);
                is.close();
                if (bmp != null) {
                    artworkCache.put(requestedUrl, bmp);
                }
                return bmp;
            } catch (Exception e) {
                return null;
            }
        }

        @Override
        protected void onPostExecute(Bitmap bmp) {
            if (bmp != null) {
                lastBitmap = bmp;
                updateMediaSession();
                showNotification(lastBitmap);
            }
        }
    }
}
