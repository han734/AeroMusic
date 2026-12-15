import { useEffect, useState } from "react";
import { Track } from "../types";

const EXPLICIT_STORAGE_KEY = "setting-allow-explicit";
const EXPLICIT_EVENT = "aero-explicit-setting-changed";

export function isTrackExplicit(track?: Partial<Track> | null): boolean {
  if (!track) return false;
  if (track.isExplicit === true) return true;
  if (typeof track.title === "string" && /[\(\[]\s*explicit\s*[\)\]]/i.test(track.title)) {
    return true;
  }
  return false;
}

export function getAllowExplicitContent(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(EXPLICIT_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

export function setAllowExplicitContent(allow: boolean): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(EXPLICIT_STORAGE_KEY, String(allow));
    window.dispatchEvent(new CustomEvent(EXPLICIT_EVENT, { detail: allow }));
  } catch {}
}

export function filterExplicitTracks<T extends Partial<Track>>(tracks: T[], allowExplicit: boolean): T[] {
  if (allowExplicit) return tracks;
  return tracks.filter((t) => !isTrackExplicit(t));
}

export function useAllowExplicit(): boolean {
  const [allowExplicit, setAllowExplicit] = useState<boolean>(() => getAllowExplicitContent());

  useEffect(() => {
    const handleCustom = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      setAllowExplicit(typeof detail === "boolean" ? detail : getAllowExplicitContent());
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === EXPLICIT_STORAGE_KEY) {
        setAllowExplicit(getAllowExplicitContent());
      }
    };
    window.addEventListener(EXPLICIT_EVENT, handleCustom);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(EXPLICIT_EVENT, handleCustom);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  return allowExplicit;
}
