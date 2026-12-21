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
import android.media.MediaPlayer;
import android.os.AsyncTask;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.PowerManager;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;

import androidx.core.app.NotificationCompat;
import androidx.media.app.NotificationCompat.MediaStyle;
import androidx.media.session.MediaButtonReceiver;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class MediaNotificationService extends Service implements
        MediaPlayer.OnPreparedListener,
        MediaPlayer.OnCompletionListener,
        MediaPlayer.OnErrorListener,
        MediaPlayer.OnSeekCompleteListener,
        AudioManager.OnAudioFocusChangeListener {

    public static final String CHANNEL_ID       = "aeromusic_playback";
    public static final String ACTION_PLAY       = "com.aeromusic.premium.ACTION_PLAY";
    public static final String ACTION_PAUSE      = "com.aeromusic.premium.ACTION_PAUSE";
    public static final String ACTION_NEXT       = "com.aeromusic.premium.ACTION_NEXT";
    public static final String ACTION_PREV       = "com.aeromusic.premium.ACTION_PREV";
    public static final String ACTION_UPDATE     = "com.aeromusic.premium.ACTION_UPDATE";
    public static final String ACTION_STOP       = "com.aeromusic.premium.ACTION_STOP";
    public static final String BROADCAST_ACTION  = "com.aeromusic.premium.MEDIA_ACTION";

    public static final int NOTIFICATION_ID = 7001;

    private MediaSessionCompat mediaSession;
    private NotificationManager notificationManager;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;

    // Receiver for when headphones are unplugged
    private final BroadcastReceiver becomingNoisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                handlePauseAction();
                showNotification(lastBitmap);
            }
        }
    };

    // Native MediaPlayer for background play
    private MediaPlayer mediaPlayer;
    private String currentUrl = "";
    private boolean isPrepared = false;
    private int startPositionMs = 0;
    private boolean resumeOnFocusGain = false;

    // Handler for progress updates
    private final Handler progressHandler = new Handler();
    private final Runnable progressUpdater = new Runnable() {
        @Override
        public void run() {
            if (mediaPlayer != null && mediaPlayer.isPlaying()) {
                int current = mediaPlayer.getCurrentPosition();
                int duration = mediaPlayer.getDuration();
                broadcastTimeUpdate(current / 1000.0, duration / 1000.0);
            }
            progressHandler.postDelayed(this, 500);
        }
    };

    // Last known metadata/playback state for redraw
    private String  lastTitle      = "";
    private String  lastArtist     = "";
    private String  lastArtwork    = "";
    private boolean lastIsPlaying  = false;
    private float   lastVolume     = 1.0f;
    private long    lastDurationMs = 0;
    private long    lastPositionMs = 0;
    private Bitmap  lastBitmap     = null;
    private PowerManager.WakeLock wakeLock = null;

    // -------------------------------------------------------------------------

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
            android.util.Log.w("AeroMusicService", "Could not initialize WakeLock: " + e.getMessage());
        }

        // MediaSessionCompat setup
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
                lastPositionMs = pos;
                if (mediaPlayer != null && isPrepared) {
                    mediaPlayer.seekTo((int) pos);
                }
                updateMediaSession();
                broadcastSeek(pos / 1000.0);
            }
        });
        
        Intent mediaButtonIntent = new Intent(Intent.ACTION_MEDIA_BUTTON);
        mediaButtonIntent.setClass(this, MediaButtonReceiver.class);
        PendingIntent mbrIntent = PendingIntent.getBroadcast(this, 0, mediaButtonIntent, PendingIntent.FLAG_IMMUTABLE);
        mediaSession.setMediaButtonReceiver(mbrIntent);
        
        mediaSession.setFlags(MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS | MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS);
        mediaSession.setActive(true);

        // Initialize Native MediaPlayer
        initMediaPlayer();

        // Register noisy receiver
        registerReceiver(becomingNoisyReceiver, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));

        // Start progress updates loop
        progressHandler.post(progressUpdater);
    }

    private void acquireWakeLock() {
        if (wakeLock != null && !wakeLock.isHeld()) {
            try {
                wakeLock.acquire(24 * 60 * 60 * 1000L);
            } catch (Exception e) {
                android.util.Log.w("AeroMusicService", "Failed to acquire wakeLock: " + e.getMessage());
            }
        }
    }

    private void releaseWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) {
            try {
                wakeLock.release();
            } catch (Exception e) {
                android.util.Log.w("AeroMusicService", "Failed to release wakeLock: " + e.getMessage());
            }
        }
    }

    private void handlePlayAction() {
        lastIsPlaying = true;
        acquireWakeLock();
        if (currentUrl != null && !currentUrl.isEmpty()) {
            requestAudioFocus();
        }
        playMediaPlayer();
        broadcastAction("play");
        updateMediaSession();
        showNotification(lastBitmap);
    }

    private void handlePauseAction() {
        lastIsPlaying = false;
        releaseWakeLock();
        pauseMediaPlayer();
        broadcastAction("pause");
        updateMediaSession();
        showNotification(lastBitmap);
        stopForeground(false);
    }

    private void broadcastSeek(double seconds) {
        Intent i = new Intent(BROADCAST_ACTION);
        i.setPackage(getPackageName());
        i.putExtra("action", "seek");
        i.putExtra("position", seconds);
        sendBroadcast(i);
    }

    private void initMediaPlayer() {
        if (mediaPlayer != null) {
            mediaPlayer.release();
        }
        mediaPlayer = new MediaPlayer();
        mediaPlayer.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
        mediaPlayer.setVolume(lastVolume, lastVolume);
        mediaPlayer.setOnPreparedListener(this);
        mediaPlayer.setOnCompletionListener(this);
        mediaPlayer.setOnErrorListener(this);
        mediaPlayer.setOnSeekCompleteListener(this);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            mediaPlayer.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build());
        } else {
            mediaPlayer.setAudioStreamType(AudioManager.STREAM_MUSIC);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        MediaButtonReceiver.handleIntent(mediaSession, intent);
        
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
                broadcastAction("next");
                return START_STICKY;
            case ACTION_PREV:
                broadcastAction("prev");
                return START_STICKY;
            case ACTION_STOP:
                lastIsPlaying = false;
                currentUrl = "";
                isPrepared = false;
                try {
                    if (mediaPlayer != null) mediaPlayer.reset();
                } catch (Exception ignored) {}
                releaseWakeLock();
                stopForeground(true);
                stopSelf();
                return START_NOT_STICKY;
            default: break; // ACTION_UPDATE
        }

        lastTitle     = intent.getStringExtra("title");   if (lastTitle   == null) lastTitle   = "AeroMusic";
        lastArtist    = intent.getStringExtra("artist");  if (lastArtist  == null) lastArtist  = "";
        lastArtwork   = intent.getStringExtra("artwork"); if (lastArtwork == null) lastArtwork = "";
        lastIsPlaying = intent.getBooleanExtra("isPlaying", false);

        long durationMs = intent.getLongExtra("durationMs", 0);
        long positionMs = intent.getLongExtra("positionMs", 0);
        if (durationMs > 0) lastDurationMs = durationMs;
        if (positionMs >= 0) lastPositionMs = positionMs;

        if (lastIsPlaying) {
            acquireWakeLock();
            // CRITICAL: Only request AudioFocus when this service's own native MediaPlayer
            // is actually playing a URL. When audio is played inside the Android WebView
            // (<audio> / YouTube IFrame / HLS), requesting AudioFocus here causes the
            // WebView's audio.play() to steal focus back immediately, triggering
            // AUDIOFOCUS_LOSS -> handlePauseAction() -> broadcastAction("pause") ->
            // App.tsx sets isPlaying=false and kills EVERY song and FM stream at 0:00!
            String pendingUrl = intent.getStringExtra("url");
            if ((pendingUrl != null && !pendingUrl.isEmpty()) || !currentUrl.isEmpty()) {
                requestAudioFocus();
            }
        } else {
            releaseWakeLock();
        }

        String url = intent.getStringExtra("url");
        String userAgent = intent.getStringExtra("userAgent");
        int seekToMs = intent.getIntExtra("seekTo", -1);
        float volume = intent.getFloatExtra("volume", -1f);
        if (volume >= 0f && volume <= 1f) {
            lastVolume = volume;
            if (mediaPlayer != null) {
                try { mediaPlayer.setVolume(lastVolume, lastVolume); } catch (Exception ignored) {}
            }
        }

        // Explicit handoff back to WebView (e.g., HLS Live FM or Music Video mode)
        if ("__WEBVIEW__".equals(url)) {
            currentUrl = "";
            isPrepared = false;
            try {
                if (mediaPlayer != null) mediaPlayer.reset();
            } catch (Exception ignored) {}
        } else if (url != null && !url.isEmpty() && !url.equals(currentUrl)) {
            currentUrl = url;
            isPrepared = false;
            startPositionMs = Math.max(seekToMs, 0);
            try {
                String dataSource = url;
                // Convert Capacitor virtual file URL back to real device path for native MediaPlayer
                int capIdx = url.indexOf("/_capacitor_file_/");
                if (capIdx >= 0) {
                    dataSource = android.net.Uri.decode(url.substring(capIdx + "/_capacitor_file_".length()));
                    if (!dataSource.startsWith("/")) dataSource = "/" + dataSource;
                }
                mediaPlayer.reset();
                mediaPlayer.setVolume(lastVolume, lastVolume);
                if (dataSource.startsWith("http://") || dataSource.startsWith("https://")) {
                    java.util.Map<String, String> headers = new java.util.HashMap<>();
                    headers.put("User-Agent", (userAgent != null && !userAgent.isEmpty())
                        ? userAgent
                        : "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36");
                    mediaPlayer.setDataSource(getApplicationContext(), android.net.Uri.parse(dataSource), headers);
                } else if (dataSource.startsWith("file://")) {
                    String rawPath = android.net.Uri.parse(dataSource).getPath();
                    if (rawPath != null && new java.io.File(rawPath).exists()) {
                        try (java.io.FileInputStream fis = new java.io.FileInputStream(rawPath)) {
                            mediaPlayer.setDataSource(fis.getFD());
                        }
                    } else {
                        mediaPlayer.setDataSource(getApplicationContext(), android.net.Uri.parse(dataSource));
                    }
                } else {
                    java.io.File localFile = new java.io.File(dataSource);
                    if (localFile.exists()) {
                        try (java.io.FileInputStream fis = new java.io.FileInputStream(localFile)) {
                            mediaPlayer.setDataSource(fis.getFD());
                        }
                    } else {
                        mediaPlayer.setDataSource(dataSource);
                    }
                }
                mediaPlayer.prepareAsync();
            } catch (Exception e) {
                android.util.Log.e("AeroMusicService", "Error setting data source: " + e.getMessage());
                currentUrl = "";
                isPrepared = false;
                broadcastAction("error");
            }
        } else {
            // Handle simple play/pause update
            if (isPrepared) {
                if (lastIsPlaying) {
                    playMediaPlayer();
                } else {
                    pauseMediaPlayer();
                }
            }

            // Handle seek request on currently playing track
            if (seekToMs >= 0 && isPrepared) {
                mediaPlayer.seekTo(seekToMs);
            }
        }

        updateMediaSession();
        showNotification(lastBitmap);

        // Load artwork asynchronously and redraw when ready
        if (!lastArtwork.isEmpty()) {
            new ArtworkLoader().execute(lastArtwork);
        }

        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // This ensures the service remains running even if the app is swiped away.
        // If the music is paused, we can stop the service to be polite.
        if (!lastIsPlaying) {
            stopSelf();
        }
        super.onTaskRemoved(rootIntent);
    }

    // MediaPlayer callbacks
    @Override
    public void onPrepared(MediaPlayer mp) {
        isPrepared = true;
        if (startPositionMs > 0) {
            mp.seekTo(startPositionMs);
            startPositionMs = 0;
        }
        mp.setVolume(lastVolume, lastVolume);
        if (lastIsPlaying) {
            acquireWakeLock();
            requestAudioFocus();
            playMediaPlayer();
        }
        broadcastAction("prepared");
        updateMediaSession();
        showNotification(lastBitmap);
    }

    @Override
    public void onCompletion(MediaPlayer mp) {
        lastIsPlaying = false;
        updateMediaSession();
        showNotification(lastBitmap);
        broadcastAction("ended");
        // Keep foreground status but allow dismissal if paused
        stopForeground(false);
    }

    @Override
    public boolean onError(MediaPlayer mp, int what, int extra) {
        android.util.Log.e("AeroMusicService", "MediaPlayer error: " + what + ", " + extra);
        // Reset player on severe errors and clear currentUrl so JS can fall back cleanly
        currentUrl = "";
        isPrepared = false;
        initMediaPlayer();
        broadcastAction("error");
        return true;
    }

    @Override
    public void onSeekComplete(MediaPlayer mp) {
        updateMediaSession();
    }

    private void playMediaPlayer() {
        if (mediaPlayer != null && isPrepared && !mediaPlayer.isPlaying()) {
            try {
                mediaPlayer.start();
                lastIsPlaying = true;
                acquireWakeLock();
                updateMediaSession();
                showNotification(lastBitmap);
            } catch (Exception e) {
                android.util.Log.e("AeroMusicService", "playMediaPlayer error: " + e.getMessage());
            }
        }
    }

    private void pauseMediaPlayer() {
        if (mediaPlayer != null && isPrepared && mediaPlayer.isPlaying()) {
            try {
                mediaPlayer.pause();
            } catch (Exception e) {
                android.util.Log.e("AeroMusicService", "pauseMediaPlayer error: " + e.getMessage());
            }
            lastIsPlaying = false;
            releaseWakeLock();
            updateMediaSession();
            showNotification(lastBitmap);
            // Allow notification dismissal when paused
            stopForeground(false);
        }
    }

    // -------------------------------------------------------------------------

    private void updateMediaSession() {
        MediaMetadataCompat.Builder metaBuilder = new MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE,  lastTitle)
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

        long currentPos = (mediaPlayer != null && isPrepared) ? mediaPlayer.getCurrentPosition() : lastPositionMs;

        PlaybackStateCompat state = new PlaybackStateCompat.Builder()
                .setActions(actions)
                .setState(
                        lastIsPlaying ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED,
                        currentPos, 1.0f)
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

        int ppIcon   = lastIsPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play;
        String ppAct = lastIsPlaying ? ACTION_PAUSE : ACTION_PLAY;
        NotificationCompat.Action playPauseAction = new NotificationCompat.Action(
                ppIcon, lastIsPlaying ? "Pause" : "Play",
                makeServicePendingIntent(ppAct, 1));

        NotificationCompat.Action nextAction = new NotificationCompat.Action(
                android.R.drawable.ic_media_next, "Next",
                makeServicePendingIntent(ACTION_NEXT, 2));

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
                .setStyle(new MediaStyle()
                        .setMediaSession(mediaSession.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2));

        if (artwork != null) {
            builder.setLargeIcon(artwork);
        }

        Notification notification = builder.build();
        if (lastIsPlaying) {
            acquireWakeLock();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } else {
            releaseWakeLock();
            // Android 8.0+ crashes with ForegroundServiceDidNotStartInTimeException if a service
            // started via startForegroundService() doesn't call startForeground().
            // We call startForeground() first to satisfy the contract, then stopForeground(false) so it can be dismissed.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            stopForeground(false);
            notificationManager.notify(NOTIFICATION_ID, notification);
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

    @Override
    public void onAudioFocusChange(int focusChange) {
        // Ignore audio focus changes when this service is only displaying notification
        // controls for WebView playback (the WebView owns AudioFocus itself).
        if (currentUrl == null || currentUrl.isEmpty()) {
            return;
        }
        switch (focusChange) {
            case AudioManager.AUDIOFOCUS_GAIN:
                if (mediaPlayer != null) {
                    mediaPlayer.setVolume(lastVolume, lastVolume);
                }
                if (resumeOnFocusGain) {
                    handlePlayAction();
                    showNotification(lastBitmap);
                    resumeOnFocusGain = false;
                }
                break;
            case AudioManager.AUDIOFOCUS_LOSS:
                handlePauseAction();
                showNotification(lastBitmap);
                resumeOnFocusGain = false;
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
                handlePauseAction();
                showNotification(lastBitmap);
                resumeOnFocusGain = true;
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                if (mediaPlayer != null && mediaPlayer.isPlaying()) {
                    mediaPlayer.setVolume(0.2f, 0.2f);
                }
                break;
        }
    }

    private void broadcastAction(String action) {
        Intent i = new Intent(BROADCAST_ACTION);
        i.setPackage(getPackageName());
        i.putExtra("action", action);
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

    // -------------------------------------------------------------------------

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onDestroy() {
        if (wakeLock != null && wakeLock.isHeld()) {
            try { wakeLock.release(); } catch (Exception ignored) {}
        }
        unregisterReceiver(becomingNoisyReceiver);
        progressHandler.removeCallbacks(progressUpdater);
        if (mediaPlayer != null) {
            mediaPlayer.release();
            mediaPlayer = null;
        }
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
        }
        super.onDestroy();
    }

    // -------------------------------------------------------------------------
    // Load album artwork from URL on a background thread

    @SuppressWarnings("deprecation")
    private class ArtworkLoader extends AsyncTask<String, Void, Bitmap> {
        @Override
        protected Bitmap doInBackground(String... urls) {
            try {
                URL url = new URL(urls[0]);
                HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(8000);
                conn.setDoInput(true);
                conn.connect();
                InputStream is = conn.getInputStream();
                Bitmap bmp = BitmapFactory.decodeStream(is);
                is.close();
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
