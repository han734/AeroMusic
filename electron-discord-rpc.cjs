'use strict';

const net = require('net');
const path = require('path');

// Default registered Discord Application ID for open-source music playback
// Users can also customize this in AeroMusic Settings -> Discord Rich Presence
const DEFAULT_CLIENT_ID = '1038970224050962582';

const OPCODES = {
  HANDSHAKE: 0,
  FRAME: 1,
  CLOSE: 2,
  PING: 3,
  PONG: 4
};

class DiscordRPC {
  constructor(clientId = DEFAULT_CLIENT_ID) {
    this.clientId = clientId;
    this.socket = null;
    this.isConnected = false;
    this.isHandshaking = false;
    this.currentActivity = null;
    this.reconnectTimer = null;
    this.pipeIndex = 0;
    this.readBuffer = Buffer.alloc(0);
    this.enabled = true;
  }

  getPipePath(index = 0) {
    if (process.platform === 'win32') {
      return `\\\\.\\pipe\\discord-ipc-${index}`;
    }
    const tempDir = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || process.env.TEMP || '/tmp';
    return path.join(tempDir, `discord-ipc-${index}`);
  }

  setClientId(newId) {
    if (!newId || newId === this.clientId) return;
    console.log(`[DiscordRPC] Updating Client ID to: ${newId}`);
    this.clientId = newId;
    this.destroy();
    if (this.enabled) {
      this.connect();
    }
  }

  setEnabled(enabled) {
    this.enabled = !!enabled;
    if (!this.enabled) {
      this.setActivity(null);
      this.destroy();
    } else if (!this.isConnected) {
      this.connect();
    }
  }

  connect() {
    if (!this.enabled) return;
    if (this.socket || this.isConnected || this.isHandshaking) return;

    this.isHandshaking = true;
    const pipePath = this.getPipePath(this.pipeIndex);

    let socket;
    try {
      socket = net.createConnection(pipePath);
    } catch (e) {
      this.isHandshaking = false;
      this.tryNextPipe();
      return;
    }

    socket.on('connect', () => {
      this.socket = socket;
      this.isHandshaking = false;
      this.sendHandshake();
    });

    socket.on('data', (data) => {
      this.handleIncomingBytes(data);
    });

    socket.on('error', (_err) => {
      this.cleanup();
      this.tryNextPipe();
    });

    socket.on('close', () => {
      this.cleanup();
      this.scheduleReconnect();
    });
  }

  tryNextPipe() {
    if (this.pipeIndex < 9) {
      this.pipeIndex++;
      setTimeout(() => this.connect(), 300);
    } else {
      this.pipeIndex = 0;
      this.scheduleReconnect();
    }
  }

  scheduleReconnect() {
    if (this.reconnectTimer || !this.enabled) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 10000);
  }

  cleanup() {
    this.isConnected = false;
    this.isHandshaking = false;
    this.readBuffer = Buffer.alloc(0);
    if (this.socket) {
      try {
        this.socket.destroy();
      } catch (_) {}
      this.socket = null;
    }
  }

  encode(op, data) {
    const payload = JSON.stringify(data);
    const len = Buffer.byteLength(payload);
    const buf = Buffer.alloc(8 + len);
    buf.writeInt32LE(op, 0);
    buf.writeInt32LE(len, 4);
    buf.write(payload, 8, len, 'utf8');
    return buf;
  }

  sendHandshake() {
    if (!this.socket) return;
    try {
      const packet = this.encode(OPCODES.HANDSHAKE, {
        v: 1,
        client_id: this.clientId
      });
      this.socket.write(packet);
    } catch (e) {
      console.warn('[DiscordRPC] Error sending handshake:', e.message);
    }
  }

  handleIncomingBytes(data) {
    this.readBuffer = Buffer.concat([this.readBuffer, data]);

    while (this.readBuffer.length >= 8) {
      const op = this.readBuffer.readInt32LE(0);
      const len = this.readBuffer.readInt32LE(4);

      if (this.readBuffer.length < 8 + len) {
        // Wait for more chunks
        break;
      }

      const jsonStr = this.readBuffer.toString('utf8', 8, 8 + len);
      this.readBuffer = this.readBuffer.subarray(8 + len);

      try {
        const parsed = JSON.parse(jsonStr);
        this.handleMessage(op, parsed);
      } catch (e) {
        console.warn('[DiscordRPC] Failed to parse message JSON:', e.message);
      }
    }
  }

  handleMessage(op, msg) {
    if (op === OPCODES.FRAME) {
      if (msg.cmd === 'DISPATCH' && msg.evt === 'READY') {
        this.isConnected = true;
        const user = msg.data?.user?.username || 'User';
        console.log(`[DiscordRPC] Successfully authenticated with Discord as "${user}"!`);
        if (this.currentActivity) {
          this.setActivity(this.currentActivity);
        }
      } else if (msg.evt === 'ERROR') {
        console.warn('[DiscordRPC] Discord returned error:', msg.data?.message || msg);
      } else if (msg.cmd === 'SET_ACTIVITY') {
        // Activity update acknowledged by Discord
      }
    } else if (op === OPCODES.PING) {
      if (this.socket) {
        this.socket.write(this.encode(OPCODES.PONG, msg));
      }
    } else if (op === OPCODES.CLOSE) {
      console.warn('[DiscordRPC] Discord closed connection:', msg);
      this.cleanup();
      this.scheduleReconnect();
    }
  }

  setActivity(activity) {
    this.currentActivity = activity;
    if (!this.enabled) return;

    if (!this.socket || !this.isConnected) {
      this.connect();
      return;
    }

    try {
      const args = {
        pid: process.pid,
        activity: activity || null
      };

      const packet = this.encode(OPCODES.FRAME, {
        cmd: 'SET_ACTIVITY',
        args,
        nonce: `${Date.now()}-${Math.random().toString(36).substring(2, 8)}`
      });

      this.socket.write(packet);
    } catch (e) {
      console.warn('[DiscordRPC] Failed to send activity to Discord:', e.message);
    }
  }

  updateTrackPlayback({ isPlaying, title, artist, album, thumbnail, progress = 0, duration = 0, enabled = true, clientId }) {
    if (clientId && clientId !== this.clientId) {
      this.setClientId(clientId);
    }
    if (typeof enabled === 'boolean' && enabled !== this.enabled) {
      this.setEnabled(enabled);
    }

    if (!this.enabled || !isPlaying || !title) {
      this.setActivity(null);
      return;
    }

    const cleanTitle = title.trim();
    const cleanArtist = (artist || 'Unknown Artist').trim();
    const cleanAlbum = (album && album !== title ? album.trim() : 'AeroMusic');

    // Build Discord Rich Presence Activity payload
    // Type 2 = Listening to
    const activity = {
      type: 2,
      details: cleanTitle.length > 128 ? cleanTitle.substring(0, 125) + '...' : cleanTitle,
      state: cleanArtist.length > 128 ? cleanArtist.substring(0, 125) + '...' : cleanArtist,
    };

    // Album art / Assets
    if (thumbnail && (thumbnail.startsWith('http://') || thumbnail.startsWith('https://'))) {
      activity.assets = {
        large_image: thumbnail,
        large_text: cleanAlbum.length > 128 ? cleanAlbum.substring(0, 125) + '...' : cleanAlbum
      };
    } else {
      activity.assets = {
        large_text: cleanAlbum.length > 128 ? cleanAlbum.substring(0, 125) + '...' : cleanAlbum
      };
    }

    // Timestamps MUST be integer unix timestamps in SECONDS
    if (isPlaying && duration > 0) {
      const nowSec = Math.floor(Date.now() / 1000);
      const currSec = Math.floor(progress || 0);
      const durSec = Math.floor(duration);

      const startTime = Math.max(0, nowSec - currSec);
      const endTime = startTime + durSec;

      activity.timestamps = {
        start: startTime,
        end: endTime
      };
    }

    this.setActivity(activity);
  }

  destroy() {
    this.setActivity(null);
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.cleanup();
  }
}

let instance = null;

function getDiscordRPC() {
  if (!instance) {
    instance = new DiscordRPC();
    instance.connect();
  }
  return instance;
}

module.exports = {
  getDiscordRPC,
  DiscordRPC,
  DEFAULT_CLIENT_ID
};
