import React from "react";
import { Track } from "../types";
import { isTrackExplicit } from "../lib/contentFilter";

export default function ExplicitBadge({ track, className = "" }: { track?: Partial<Track> | null; className?: string }) {
  if (!isTrackExplicit(track)) return null;
  return (
    <span
      className={`inline-flex items-center justify-center w-3.5 h-3.5 rounded-[3px] bg-zinc-600/90 text-white border border-white/15 text-[9px] font-black leading-none shrink-0 select-none ${className}`}
      title="Explicit"
      aria-label="Explicit"
    >
      E
    </span>
  );
}
