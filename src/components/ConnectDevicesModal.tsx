import React, { useState } from "react";
import { X, Monitor, Smartphone, Globe, Play, Pause, SkipBack, SkipForward, ArrowRightLeft, Radio, Pencil, Check } from "lucide-react";
import { Track } from "../types";

export interface ConnectedDeviceInfo {
  deviceId: string;
  deviceName: string;
  platform: string;
  track: Track | null;
  isPlaying: boolean;
  progressSeconds: number;
  durationSeconds: number;
  volume: number;
  lastSeen: number;
}

interface ConnectDevicesModalProps {
  isOpen: boolean;
  onClose: () => void;
  selfDeviceId: string;
  devices: ConnectedDeviceInfo[];
  isLoggedIn: boolean;
  currentTrack: Track | null;
  isPlaying: boolean;
  onSendCommand: (targetDeviceId: string, command: "play" | "pause" | "next" | "prev" | "volume", value?: number) => void;
  onTransferToHere: (sourceDevice: ConnectedDeviceInfo) => void;
  onTransferHereToDevice: (targetDeviceId: string) => void;
  onRenameDevice?: (newName: string) => void;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

function PlatformIcon({ platform, className }: { platform: string; className?: string }) {
  const p = (platform || "").toLowerCase();
  if (p.includes("android") || p.includes("ios") || p.includes("mobile")) {
    return <Smartphone className={className} />;
  }
  if (p.includes("windows") || p.includes("desktop") || p.includes("mac") || p.includes("electron")) {
    return <Monitor className={className} />;
  }
  return <Globe className={className} />;
}

export default function ConnectDevicesModal({
  isOpen,
  onClose,
  selfDeviceId,
  devices,
  isLoggedIn,
  currentTrack,
  isPlaying,
  onSendCommand,
  onTransferToHere,
  onTransferHereToDevice,
  onRenameDevice,
}: ConnectDevicesModalProps) {
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameInput, setRenameInput] = useState("");
  if (!isOpen) return null;

  const selfDevice = devices.find((d) => d.deviceId === selfDeviceId);
  const otherDevices = devices.filter((d) => d.deviceId !== selfDeviceId);

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl bg-zinc-950/95 border border-white/10 shadow-2xl overflow-hidden text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center">
              <Radio className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-sm font-semibold tracking-tight">AeroConnect</h2>
              <p className="text-[11px] text-white/50">
                {isLoggedIn ? `${devices.length} device${devices.length === 1 ? "" : "s"} online` : "Sign in to sync devices"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full hover:bg-white/10 text-white/60 hover:text-white transition cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto custom-scrollbar">
          {!isLoggedIn ? (
            <div className="text-center py-8 space-y-2">
              <p className="text-sm font-medium text-white/90">Sign in to use multi-device playback</p>
              <p className="text-xs text-white/50">
                Log in with the same account on Windows and Android to see what&apos;s playing and switch devices instantly.
              </p>
            </div>
          ) : (
            <>
              {/* Current Device */}
              <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shrink-0">
                      <PlatformIcon platform={selfDevice?.platform || "web"} className="w-5 h-5 text-emerald-400" />
                    </div>
                    <div className="min-w-0 flex-1">
                      {isRenaming ? (
                        <form
                          className="flex items-center gap-1.5"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const trimmed = renameInput.trim().slice(0, 32);
                            if (trimmed && onRenameDevice) onRenameDevice(trimmed);
                            setIsRenaming(false);
                          }}
                        >
                          <input
                            type="text"
                            autoFocus
                            maxLength={32}
                            value={renameInput}
                            onChange={(e) => setRenameInput(e.target.value)}
                            placeholder="Device name..."
                            className="bg-zinc-900 border border-emerald-400/40 rounded-lg px-2 py-1 text-xs text-white outline-none w-36 min-w-0"
                          />
                          <button
                            type="submit"
                            className="p-1 rounded-lg bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 cursor-pointer"
                            title="Save name"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsRenaming(false)}
                            className="p-1 rounded-lg bg-white/5 text-white/50 hover:text-white cursor-pointer"
                            title="Cancel"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </form>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold truncate">
                            {selfDevice?.deviceName || "This Device"}
                          </span>
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/20 shrink-0">
                            This device
                          </span>
                          {onRenameDevice && (
                            <button
                              type="button"
                              onClick={() => {
                                setRenameInput(selfDevice?.deviceName || "");
                                setIsRenaming(true);
                              }}
                              className="p-1 rounded-md text-white/40 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
                              title="Rename this device"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}
                      <p className="text-xs text-white/50 truncate mt-0.5">
                        {currentTrack
                          ? `${isPlaying ? "Playing" : "Paused"} · ${currentTrack.title}`
                          : "Ready to play"}
                      </p>
                    </div>
                  </div>
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0" />
                </div>
              </div>

              {/* Other Devices */}
              <div className="space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-white/40 px-1">
                  Other devices
                </p>

                {otherDevices.length === 0 ? (
                  <div className="rounded-2xl bg-white/[0.025] border border-white/[0.06] p-5 text-center space-y-1">
                    <p className="text-xs font-medium text-white/70">No other devices online</p>
                    <p className="text-[11px] text-white/40">
                      Open AeroMusic on your phone or PC with the same account to control and switch playback live.
                    </p>
                  </div>
                ) : (
                  otherDevices.map((dev) => (
                    <div
                      key={dev.deviceId}
                      className="rounded-2xl bg-white/[0.035] border border-white/[0.08] p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-white/[0.06] border border-white/10 flex items-center justify-center shrink-0">
                            <PlatformIcon platform={dev.platform} className="w-5 h-5 text-white/80" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">{dev.deviceName}</p>
                            <p className="text-[11px] text-white/50 capitalize">{dev.platform}</p>
                          </div>
                        </div>
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${dev.isPlaying ? "bg-emerald-400" : "bg-white/30"}`}
                        />
                      </div>

                      {dev.track ? (
                        <div className="flex items-center gap-3 rounded-xl bg-black/40 border border-white/[0.06] p-2.5">
                          {dev.track.thumbnail && (
                            <img
                              src={dev.track.thumbnail}
                              alt=""
                              className="w-10 h-10 rounded-lg object-cover shrink-0"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-white truncate">{dev.track.title}</p>
                            <p className="text-[11px] text-white/50 truncate">
                              {dev.track.artist} · {formatTime(dev.progressSeconds)}
                              {dev.durationSeconds > 0 ? ` / ${formatTime(dev.durationSeconds)}` : ""}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={() => onSendCommand(dev.deviceId, "prev")}
                              className="p-1.5 rounded-full hover:bg-white/10 text-white/70 hover:text-white transition cursor-pointer"
                              title="Previous"
                            >
                              <SkipBack className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => onSendCommand(dev.deviceId, dev.isPlaying ? "pause" : "play")}
                              className="p-1.5 rounded-full bg-white text-black hover:bg-white/90 transition cursor-pointer"
                              title={dev.isPlaying ? "Pause" : "Play"}
                            >
                              {dev.isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              onClick={() => onSendCommand(dev.deviceId, "next")}
                              className="p-1.5 rounded-full hover:bg-white/10 text-white/70 hover:text-white transition cursor-pointer"
                              title="Next"
                            >
                              <SkipForward className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-[11px] text-white/40 px-1">Nothing playing on this device</p>
                      )}

                      <div className="flex items-center gap-2 pt-0.5">
                        {dev.track && (
                          <button
                            onClick={() => onTransferToHere(dev)}
                            className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-full bg-white text-black text-xs font-semibold hover:bg-white/90 transition cursor-pointer active:scale-95"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                            Play here
                          </button>
                        )}
                        {currentTrack && (
                          <button
                            onClick={() => onTransferHereToDevice(dev.deviceId)}
                            className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 text-white text-xs font-medium transition cursor-pointer active:scale-95"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                            Send here
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
