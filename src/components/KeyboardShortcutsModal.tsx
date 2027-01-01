import React from "react";
import { Keyboard, X } from "lucide-react";

interface KeyboardShortcutsModalProps {
  onClose: () => void;
}

const SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ["Space"], label: "Play / Pause" },
  { keys: ["←", "→"], label: "Seek −5s / +5s" },
  { keys: ["Shift", "←/→"], label: "Previous / Next track" },
  { keys: ["↑", "↓"], label: "Volume up / down" },
  { keys: ["M"], label: "Mute / Unmute" },
  { keys: ["L"], label: "Like / Unlike current song" },
  { keys: ["Ctrl", "K"], label: "Focus Search (or press /)" },
  { keys: ["?"], label: "Show / Hide shortcuts" },
  { keys: ["Esc"], label: "Close player or modal" },
];

export default function KeyboardShortcutsModal({ onClose }: KeyboardShortcutsModalProps) {
  return (
    <div
      className="fixed inset-0 z-[135] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-zinc-900 border border-white/10 shadow-2xl p-5 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 mb-3 border-b border-white/10">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Keyboard size={17} className="text-violet-400" />
            <span>Keyboard Shortcuts</span>
          </div>
          <button
            type="button"
            aria-label="Close shortcuts"
            onClick={onClose}
            className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-1.5">
          {SHORTCUTS.map((item) => (
            <div
              key={item.label}
              className="flex items-center justify-between py-2 px-2 rounded-lg hover:bg-white/5 transition"
            >
              <span className="text-xs text-zinc-200">{item.label}</span>
              <div className="flex items-center gap-1 shrink-0">
                {item.keys.map((k) => (
                  <kbd
                    key={k}
                    className="px-2 py-0.5 text-[11px] font-mono font-semibold rounded-md bg-zinc-800 border border-white/15 text-zinc-100"
                  >
                    {k}
                  </kbd>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
