import React, { useState, useRef } from "react";
import { Music, Loader2, Play, Plus, Heart, Check, Info, Download, Upload } from "lucide-react";
import { Track, Playlist } from "../types";
import { aeroFetch } from "../lib/api";
import ArtistLinks from "./ArtistLinks";

type ParsedTrack = {
  title: string;
  artist: string;
  album?: string;
  duration?: string;
  thumbnail?: string;
  isExplicit?: boolean;
  genre?: string;
  spotifyId?: string;
  isrc?: string;
};

function formatDurationValue(raw: unknown): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    // Values >= 1000 are treated as milliseconds; smaller values as seconds
    const totalSecs = raw >= 1000 ? Math.floor(raw / 1000) : Math.floor(raw);
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${mins}:${String(secs).padStart(2, "0")}`;
  }
  const str = String(raw).trim();
  if (!str) return undefined;
  if (/^\d+:\d{1,2}(:\d{1,2})?$/.test(str)) {
    return str;
  }
  if (/^\d+$/.test(str)) {
    const num = parseInt(str, 10);
    const totalSecs = num >= 1000 ? Math.floor(num / 1000) : num;
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${mins}:${String(secs).padStart(2, "0")}`;
  }
  return undefined;
}

function parseCSVRows(text: string, delimiter = ","): string[][] {
  const cleanText = text.replace(/^\uFEFF/, ""); // Strip UTF-8 BOM
  const rows: string[][] = [];
  let row: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const char = cleanText[i];
    const next = cleanText[i + 1];

    if (char === '"') {
      if (inQuotes && next === '"') {
        current += '"';
        i++; // Skip escaped quote
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      row.push(current.trim());
      current = "";
    } else if ((char === "\r" || char === "\n") && !inQuotes) {
      if (char === "\r" && next === "\n") i++;
      row.push(current.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      current = "";
    } else {
      current += char;
    }
  }

  row.push(current.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }
  return rows;
}

function normalizeHeader(h: string): string {
  return h.replace(/^\uFEFF/, "").toLowerCase().trim().replace(/\s+/g, " ");
}

function findHeaderIndex(headers: string[], aliases: string[]): number {
  const normalized = headers.map(normalizeHeader);
  for (const alias of aliases) {
    const idx = normalized.indexOf(alias);
    if (idx !== -1) return idx;
  }
  return -1;
}

function parseCSV(text: string): ParsedTrack[] {
  const firstLine = text.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] || "";
  const delimiter =
    (firstLine.match(/;/g)?.length || 0) > (firstLine.match(/,/g)?.length || 0)
      ? ";"
      : (firstLine.match(/\t/g)?.length || 0) > (firstLine.match(/,/g)?.length || 0)
      ? "\t"
      : ",";

  const rows = parseCSVRows(text, delimiter);
  if (rows.length < 2) return [];

  const headers = rows[0];

  const titleAliases = ["track name", "title", "name", "trackname", "track_name", "song", "song name"];
  const artistAliases = ["artist name(s)", "artist(s)", "artist name", "artists", "artist", "artistname", "artist_name"];
  const albumAliases = ["album name", "album", "collection", "albumname", "album_name"];
  const durationAliases = ["duration (ms)", "track duration (ms)", "duration_ms", "durationms", "duration", "time", "length"];
  const coverAliases = ["album image url", "track image url", "image url", "cover url", "image", "cover", "thumbnail", "art", "artwork", "imageurl", "coverurl"];
  const genreAliases = ["genres", "genre", "artist genres"];
  const explicitAliases = ["explicit", "is explicit", "explicit content"];
  const uriAliases = ["track uri", "spotify uri", "uri", "track id", "spotify id"];
  const isrcAliases = ["isrc", "isrc code"];

  const titleIdx = findHeaderIndex(headers, titleAliases);
  const artistIdx = findHeaderIndex(headers, artistAliases);
  const albumIdx = findHeaderIndex(headers, albumAliases);
  const durationIdx = findHeaderIndex(headers, durationAliases);
  const coverIdx = findHeaderIndex(headers, coverAliases);
  const genreIdx = findHeaderIndex(headers, genreAliases);
  const explicitIdx = findHeaderIndex(headers, explicitAliases);
  const uriIdx = findHeaderIndex(headers, uriAliases);
  const isrcIdx = findHeaderIndex(headers, isrcAliases);

  if (titleIdx === -1 || artistIdx === -1) {
    throw new Error("Could not find Title or Artist columns in CSV file.");
  }

  const tracks: ParsedTrack[] = [];
  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    const title = (cols[titleIdx] || "").trim();
    // Exportify separates multiple artists with semicolons or commas; normalize cleanly
    const rawArtist = (cols[artistIdx] || "").trim();
    const artist = rawArtist.includes(";")
      ? rawArtist.split(";").map((a) => a.trim()).filter(Boolean).join(", ")
      : rawArtist;

    if (title && artist) {
      const album = albumIdx !== -1 && cols[albumIdx] ? cols[albumIdx].trim() : undefined;
      const duration = durationIdx !== -1 ? formatDurationValue(cols[durationIdx]) : undefined;
      const rawThumb = coverIdx !== -1 && cols[coverIdx] ? cols[coverIdx].trim() : undefined;
      const thumbnail = rawThumb && rawThumb.startsWith("http") ? rawThumb : undefined;
      const rawGenre = genreIdx !== -1 && cols[genreIdx] ? cols[genreIdx].split(",")[0]?.trim() : undefined;
      const genre = rawGenre || undefined;
      const rawExplicit = explicitIdx !== -1 && cols[explicitIdx] ? cols[explicitIdx].trim().toLowerCase() : "";
      const isExplicit = rawExplicit === "true" || rawExplicit === "1" || rawExplicit === "yes" ? true : rawExplicit === "false" || rawExplicit === "0" || rawExplicit === "no" ? false : undefined;
      const rawUri = uriIdx !== -1 && cols[uriIdx] ? cols[uriIdx].trim() : "";
      const spotifyIdMatch = rawUri.match(/([A-Za-z0-9]{22})$/);
      const spotifyId = spotifyIdMatch ? spotifyIdMatch[1] : undefined;
      const rawIsrc = isrcIdx !== -1 && cols[isrcIdx] ? cols[isrcIdx].trim().toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
      const isrc = rawIsrc.length >= 10 ? rawIsrc : undefined;

      tracks.push({ title, artist, album, duration, thumbnail, genre, isExplicit, spotifyId, isrc });
    }
  }
  return tracks;
}

function parseJSON(text: string): ParsedTrack[] {
  const cleanText = text.replace(/^\uFEFF/, "");
  const data = JSON.parse(cleanText);

  let items: any[] = [];
  if (Array.isArray(data)) {
    items = data;
  } else if (Array.isArray(data.tracks)) {
    items = data.tracks;
  } else if (Array.isArray(data.items)) {
    items = data.items;
  } else if (Array.isArray(data.playlists) && data.playlists.length > 0) {
    // Spotify GDPR export (Playlist1.json) structure
    items = data.playlists.flatMap((pl: any) => pl.items || pl.tracks || []);
  } else {
    throw new Error("Invalid JSON structure: expected an array of tracks.");
  }

  return items
    .map((item: any): ParsedTrack | null => {
      if (!item || typeof item !== "object") return null;
      const trackObj = item.track || item;
      const title =
        trackObj.title ||
        trackObj.name ||
        trackObj.trackName ||
        trackObj.track_name ||
        item.trackName;

      let artist =
        trackObj.artist ||
        trackObj.artists ||
        trackObj.artistName ||
        trackObj.artist_name ||
        item.artistName;

      if (Array.isArray(artist)) {
        artist = artist
          .map((a: any) => (typeof a === "string" ? a : a?.name || a?.display_name))
          .filter(Boolean)
          .join(", ");
      } else if (typeof artist === "object" && artist !== null) {
        artist = artist.name || artist.display_name;
      }

      const album =
        trackObj.album?.name ||
        trackObj.albumName ||
        trackObj.album_name ||
        (typeof trackObj.album === "string" ? trackObj.album : undefined) ||
        (typeof trackObj.collectionName === "string" ? trackObj.collectionName : undefined);

      const duration = formatDurationValue(
        trackObj.duration ??
          trackObj.duration_ms ??
          trackObj.durationms ??
          trackObj.time ??
          trackObj.length
      );

      let thumbnail =
        trackObj.thumbnail ||
        trackObj.image ||
        trackObj.imageUrl ||
        trackObj.coverUrl ||
        trackObj.cover_url ||
        trackObj.artworkUrl100;
      if (!thumbnail && Array.isArray(trackObj.album?.images) && trackObj.album.images.length > 0) {
        thumbnail = trackObj.album.images[0]?.url || trackObj.album.images[0]?.uri;
      }

      const genre =
        typeof trackObj.genre === "string"
          ? trackObj.genre
          : Array.isArray(trackObj.genres) && trackObj.genres[0]
          ? String(trackObj.genres[0])
          : undefined;

      const rawJsonUri = String(trackObj.uri || trackObj.trackUri || trackObj.spotifyId || trackObj.id || "").trim();
      const spMatch = rawJsonUri.match(/([A-Za-z0-9]{22})$/);
      const spotifyId = spMatch ? spMatch[1] : undefined;
      const rawJsonIsrc = String(trackObj.isrc || trackObj.external_ids?.isrc || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
      const isrc = rawJsonIsrc.length >= 10 ? rawJsonIsrc : undefined;

      if (typeof title !== "string" || !title.trim()) return null;

      return {
        title: title.trim(),
        artist: typeof artist === "string" && artist.trim() ? artist.trim() : "Unknown Artist",
        album: typeof album === "string" && album.trim() ? album.trim() : undefined,
        duration,
        thumbnail: typeof thumbnail === "string" && thumbnail.startsWith("http") ? thumbnail : undefined,
        genre,
        spotifyId,
        isrc,
      };
    })
    .filter((t): t is ParsedTrack => t !== null);
}

interface SpotifyImporterProps {
  onAddPlaylist: (playlist: Playlist) => void;
  onTrackSelect: (track: Track, context: Track[]) => void;
  likedTracks: Track[];
  onToggleLike: (track: Track) => void;
  downloadedTracks: Track[];
  onDownloadTrack: (track: Track) => void;
  onArtistClick?: (artistName: string) => void;
  onAlbumClick?: (albumName: string, artistName: string, thumbnail?: string) => void;
  currentTrack?: Track | null;
}

export default function SpotifyImporter({
  onAddPlaylist,
  onTrackSelect,
  likedTracks,
  onToggleLike,
  downloadedTracks,
  onDownloadTrack,
  onArtistClick,
  onAlbumClick,
  currentTrack,
}: SpotifyImporterProps) {
  const [loading, setLoading] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number; matched: number } | null>(null);
  const cancelRef = useRef(false);
  const [importedPlaylist, setImportedPlaylist] = useState<Playlist | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const [importNote, setImportNote] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [fileError, setFileError] = useState("");

  const processFile = (file: File) => {
    setFileError("");
    setLoading(true);
    cancelRef.current = false;
    setProgress(null);
    setImportedPlaylist(null);
    setIsSaved(false);
    setImportNote("");

    const reader = new FileReader();
    reader.onload = async (e) => {
      const text = e.target?.result as string;
      if (!text) {
        setFileError("Could not read file content.");
        setLoading(false);
        return;
      }

      try {
        let parsedTracks: ParsedTrack[] = [];
        const fileName = file.name.toLowerCase();

        if (fileName.endsWith(".csv")) {
          parsedTracks = parseCSV(text);
        } else if (fileName.endsWith(".json")) {
          parsedTracks = parseJSON(text);
        } else {
          throw new Error("Unsupported file format. Please upload a .csv or .json file.");
        }

        if (parsedTracks.length === 0) {
          throw new Error("No tracks found in the uploaded file.");
        }

        setStatusText(`Resolving ${parsedTracks.length} tracks using AeroAI...`);

        const playlistName = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, " ");
        const CHUNK_SIZE = 16;
        const stamp = Date.now();
        const combinedTracks: Track[] = [];
        let fallbackCount = 0;
        let artCount = 0;

        setProgress({ done: 0, total: parsedTracks.length, matched: 0 });
        setStatusText(`Resolving 0 / ${parsedTracks.length} tracks using AeroAI...`);

        let stoppedEarly = false;
        for (let i = 0; i < parsedTracks.length; i += CHUNK_SIZE) {
          if (cancelRef.current) {
            stoppedEarly = true;
            break;
          }
          const chunk = parsedTracks.slice(i, i + CHUNK_SIZE);
          const doneBefore = i;
          setStatusText(
            `Resolving ${doneBefore + 1}–${Math.min(doneBefore + chunk.length, parsedTracks.length)} of ${parsedTracks.length} tracks using AeroAI...`
          );

          try {
            const response = await aeroFetch("/api/import-tracks", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ playlistName, tracks: chunk, metadataOnly: true }),
              timeout: 30000,
            });
            const data = await response.json();
            if (response.ok && data?.success && Array.isArray(data.tracks) && data.tracks.length > 0) {
              for (const t of data.tracks) {
                if (String(t?.id || "").startsWith("spotify-imp-")) fallbackCount++;
                if (t?.thumbnail) artCount++;
                combinedTracks.push(t);
              }
            } else {
              throw new Error(data?.error || `HTTP ${response.status}`);
            }
          } catch {
            // Preserve unmatched chunk using locally parsed metadata so the playlist import never aborts
            chunk.forEach((t, idx) => {
              fallbackCount++;
              if (t.thumbnail) artCount++;
              combinedTracks.push({
                id: `spotify-imp-${stamp}-${doneBefore + idx}`,
                title: t.title,
                artist: t.artist,
                album: t.album || t.title,
                thumbnail: t.thumbnail || "",
                duration: t.duration || "3:30",
                genre: t.genre || "Music",
                isExplicit: t.isExplicit,
              });
            });
          }

          const doneNow = Math.min(i + chunk.length, parsedTracks.length);
          setProgress({ done: doneNow, total: parsedTracks.length, matched: Math.max(combinedTracks.length - fallbackCount, artCount) });
        }

        // If stopped early, keep remaining tracks as lazy-resolve placeholders so nothing is lost
        if (stoppedEarly && combinedTracks.length < parsedTracks.length) {
          for (let j = combinedTracks.length; j < parsedTracks.length; j++) {
            const t = parsedTracks[j];
            fallbackCount++;
            combinedTracks.push({
              id: `spotify-imp-${stamp}-${j}`,
              title: t.title,
              artist: t.artist,
              album: t.album || t.title,
              thumbnail: t.thumbnail || "",
              duration: t.duration || "3:30",
              genre: t.genre || "Music",
              isExplicit: t.isExplicit,
            });
          }
        }

        const coverUrl = combinedTracks.find((t) => t.thumbnail)?.thumbnail || "";
        const matchedCount = combinedTracks.length - fallbackCount;
        const newPlaylist: Playlist = {
          id: `spotify-file-${stamp}`,
          name: playlistName || "Imported Playlist",
          description: `Imported from ${file.name} containing ${combinedTracks.length} tracks (${matchedCount} direct matches, ${artCount} with cover art).`,
          tracks: combinedTracks,
          coverUrl,
        };
        setImportedPlaylist(newPlaylist);
        if (stoppedEarly) {
          setImportNote(
            `Stopped early — ${artCount} cover arts loaded so far. Remaining tracks will load their audio automatically when played.`
          );
        } else if (fallbackCount > 0) {
          setImportNote(
            `Imported ${combinedTracks.length} tracks (${artCount} of ${combinedTracks.length} cover arts loaded${matchedCount > 0 ? `, ${matchedCount} pre-matched from shared cache` : ""}). Audio streams resolve automatically when played.`
          );
        }
      } catch (err: any) {
        let errorMsg = err?.message || "An error occurred while parsing the file.";
        if (errorMsg.toLowerCase().includes("aborted") || errorMsg.toLowerCase().includes("timeout")) {
          errorMsg = "Import request timed out. Please check your network connection and try again.";
        }
        setFileError(errorMsg);
      } finally {
        setLoading(false);
      }
    };
    reader.onerror = () => {
      setFileError("Failed to read file.");
      setLoading(false);
    };
    reader.readAsText(file);
  };

  const handleFileDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const handleSaveToLibrary = () => {
    if (!importedPlaylist) return;
    onAddPlaylist(importedPlaylist);
    setIsSaved(true);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-zinc-900 text-zinc-100 p-6 md:p-10 custom-scrollbar font-sans relative">
      
      {/* Immersive Dynamic Backdrop Glow (Apple Music Style) */}
      {currentTrack && (
        <div className="absolute top-0 left-0 right-0 h-[450px] overflow-hidden pointer-events-none opacity-[0.18] filter blur-[110px] transition-all duration-1000 z-0">
          <img 
            src={currentTrack.thumbnail} 
            className="w-full h-full object-cover scale-150" 
            alt="" 
            referrerPolicy="no-referrer"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#121212]/50 to-[#121212]" />
        </div>
      )}

      <div className="max-w-4xl mx-auto space-y-8 animate-fade-in relative z-10">
        
        {/* Header */}
        <div className="border-b border-zinc-900 pb-6">
          <div className="flex items-center gap-3 mb-2">
            <div className="bg-violet-500/10 text-violet-400 p-2.5 rounded-2xl border border-violet-500/20">
              <Upload size={24} className="stroke-[2.5]" />
            </div>
            <h1 className="text-2xl md:text-3xl font-black tracking-tight text-white">Spotify Playlist Importer</h1>
          </div>
          <p className="text-zinc-400 text-sm leading-relaxed">
            Upload your Spotify playlist CSV or JSON files to dynamically resolve track details and add them directly to your playable AeroMusic Library. This allows you to import playlists of any size (even up to 10,000 tracks) without Spotify API limits.
          </p>
        </div>

        {/* File Importer */}
        <section className="bg-zinc-900/40 border border-zinc-800/60 rounded-2xl p-6">
          <div className="mb-4">
            <h3 className="text-sm font-bold text-white mb-1 flex items-center gap-2">
              <Upload size={16} className="text-violet-400" />
              Import via CSV / JSON File
            </h3>
            <p className="text-xs text-zinc-400">
              Exported a playlist with over 100 tracks? Drop your playlist CSV (e.g. from <strong><a href="https://exportify.net" target="_blank" rel="noreferrer" className="text-violet-400 hover:underline">Exportify</a></strong>) or JSON file here to resolve all tracks instantly.
            </p>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleFileDrop}
            className={`border-2 border-dashed rounded-xl p-8 text-center transition cursor-pointer flex flex-col items-center justify-center gap-3 ${
              isDragging
                ? "border-violet-500 bg-violet-500/5 text-violet-300"
                : "border-zinc-800 hover:border-zinc-700 bg-zinc-950/40 text-zinc-400"
            }`}
            onClick={() => document.getElementById("playlist-file-input")?.click()}
          >
            <input
              type="file"
              id="playlist-file-input"
              accept=".csv,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) processFile(file);
                e.target.value = "";
              }}
            />
            <div className="bg-zinc-900 p-3 rounded-2xl border border-zinc-800 text-zinc-300">
              <Upload size={24} className="stroke-[2]" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-zinc-200">
                Click to upload or drag & drop playlist file
              </p>
              <p className="text-[10px] text-zinc-500 font-mono">
                Supports CSV (Exportify, Soundiiz) and JSON formats
              </p>
            </div>
          </div>
          
          {loading && (
            <div className="bg-violet-500/5 border border-violet-500/10 rounded-xl p-4 mt-3 space-y-2.5">
              <div className="flex items-center gap-3">
                <Loader2 size={18} className="animate-spin text-violet-400 shrink-0" />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="text-xs font-semibold text-violet-400 font-mono uppercase tracking-wider">AeroAI Stream Mapping Active</p>
                  <p className="text-xs text-zinc-400 truncate">{statusText}</p>
                </div>
                {progress && progress.total > 0 && (
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-mono text-zinc-400 hidden sm:inline">
                      {progress.matched} matched
                    </span>
                    <span className="text-[11px] font-mono font-bold text-violet-300">
                      {Math.round((progress.done / progress.total) * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        cancelRef.current = true;
                        setStatusText("Stopping after current batch & keeping results...");
                      }}
                      className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 cursor-pointer transition"
                    >
                      Stop &amp; Keep
                    </button>
                  </div>
                )}
              </div>
              {progress && progress.total > 0 && (
                <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-violet-500 transition-all duration-300 rounded-full"
                    style={{ width: `${Math.min(100, Math.round((progress.done / progress.total) * 100))}%` }}
                  />
                </div>
              )}
            </div>
          )}
          
          {fileError && (
            <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-3 mt-3 text-xs text-red-400 flex items-center gap-2">
              <span className="font-extrabold">✕</span>
              <span>{fileError}</span>
            </div>
          )}
        </section>

        {/* Imported Results Panel */}
        {importedPlaylist && (
          <div className="bg-zinc-900/30 border border-zinc-800/80 rounded-2xl overflow-hidden shadow-2xl animate-scale-up">
            
            {/* Playlist Hero Header */}
            <div className="p-6 md:p-8 bg-gradient-to-b from-violet-500/10 to-transparent border-b border-zinc-900 flex flex-col sm:flex-row gap-6 items-center sm:items-end">
              <div className="w-36 h-36 md:w-44 md:h-44 bg-zinc-800 rounded-2xl overflow-hidden shadow-2xl border border-zinc-700/30 shrink-0 flex items-center justify-center">
                {importedPlaylist.coverUrl ? (
                  <img
                    src={importedPlaylist.coverUrl}
                    alt={importedPlaylist.name}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                    onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                  />
                ) : (
                  <Music size={48} className="text-zinc-600" />
                )}
              </div>
              <div className="space-y-2 text-center sm:text-left">
                <span className="text-[10px] font-mono font-bold text-violet-400 bg-violet-500/10 border border-violet-500/20 px-2 py-0.5 rounded-full uppercase tracking-wider">
                  Spotify Web Grounded Convert Successful
                </span>
                <h2 className="text-2xl md:text-3xl font-black text-white leading-tight">
                  {importedPlaylist.name}
                </h2>
                <p className="text-xs text-zinc-400 leading-relaxed max-w-lg">
                  {importedPlaylist.description}
                </p>
                <div className="flex items-center gap-4 justify-center sm:justify-start pt-2">
                  <button
                    onClick={() => onTrackSelect(importedPlaylist.tracks[0], importedPlaylist.tracks)}
                    className="bg-white hover:bg-zinc-100 text-black font-bold px-6 py-2.5 rounded-full transition shadow flex items-center gap-1.5 text-sm cursor-pointer"
                  >
                    <Play size={16} fill="black" />
                    Play Playlist
                  </button>
                  <button
                    onClick={handleSaveToLibrary}
                    disabled={isSaved}
                    className={`font-semibold px-6 py-2.5 rounded-full transition text-sm flex items-center gap-1.5 cursor-pointer ${
                      isSaved
                        ? "bg-zinc-800 border border-zinc-700 text-violet-400 cursor-default"
                        : "bg-violet-500 hover:bg-violet-400 text-black"
                    }`}
                  >
                    {isSaved ? (
                      <>
                        <Check size={16} />
                        Saved to Sidebar
                      </>
                    ) : (
                      <>
                        <Plus size={16} />
                        Add to Sidebar Playlists
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {importNote && (
              <div className="mx-6 mt-6 bg-violet-500/5 border border-violet-500/10 rounded-xl p-3.5 text-xs text-violet-400/90 leading-relaxed">
                <span className="font-extrabold block mb-0.5 font-mono uppercase tracking-wider text-[10px] text-violet-400">Notice</span>
                {importNote}
              </div>
            )}

            {/* Track List Table */}
            <div className="p-4 md:p-6">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm text-zinc-400">
                  <thead>
                    <tr className="border-b border-zinc-800 text-[11px] font-mono font-bold tracking-wider uppercase text-zinc-500">
                      <th className="py-3 px-3 w-12 text-center">#</th>
                      <th className="py-3 px-3">Title</th>
                      <th className="py-3 px-3 hidden md:table-cell">Album</th>
                      <th className="py-3 px-3 hidden sm:table-cell">Duration</th>
                      <th className="py-3 px-3 w-20 text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importedPlaylist.tracks.map((track, idx) => {
                      const isLiked = likedTracks.some((t) => t.id === track.id);
                      return (
                        <tr
                          key={track.id}
                          className="border-b border-zinc-900/50 hover:bg-zinc-900/40 group transition-colors"
                        >
                          {/* Number / Play Button */}
                          <td className="py-3.5 px-3 text-center font-mono text-zinc-500 font-semibold group-hover:text-violet-400 transition-colors">
                            <span className="group-hover:hidden">{idx + 1}</span>
                            <button
                              onClick={() => onTrackSelect(track, importedPlaylist.tracks)}
                              className="hidden group-hover:inline-block text-violet-400 cursor-pointer hover:scale-110 transition"
                            >
                              <Play size={12} fill="currentColor" />
                            </button>
                          </td>

                          {/* Cover, Title & Artist */}
                          <td className="py-3.5 px-3">
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 bg-zinc-800 rounded overflow-hidden shrink-0 border border-zinc-800 flex items-center justify-center">
                                {track.thumbnail ? (
                                  <img
                                    src={track.thumbnail}
                                    alt={track.title}
                                    className="w-full h-full object-cover"
                                    referrerPolicy="no-referrer"
                                    onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                                  />
                                ) : null}
                                {!track.thumbnail && <Music size={14} className="text-zinc-600" />}
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold text-zinc-100 truncate group-hover:text-violet-400 transition-colors">
                                  {track.title}
                                </p>
                                <p className="text-xs text-zinc-500 truncate">
                                  <ArtistLinks artist={track.artist} onArtistClick={onArtistClick} linkClassName="hover:underline cursor-pointer hover:text-zinc-300 transition" />
                                </p>
                              </div>
                            </div>
                          </td>

                          {/* Album name */}
                          <td className="py-3.5 px-3 hidden md:table-cell text-zinc-500 truncate max-w-[150px]">
                            <span 
                              onClick={() => onAlbumClick && onAlbumClick(track.album || "Single", track.artist, track.thumbnail)}
                              className="hover:underline cursor-pointer hover:text-zinc-300 transition"
                            >
                              {track.album}
                            </span>
                          </td>

                          {/* Duration */}
                          <td className="py-3.5 px-3 hidden sm:table-cell font-mono text-xs text-zinc-500">
                            {track.duration}
                          </td>

                          {/* Favorite / Action buttons */}
                          <td className="py-3.5 px-3">
                            <div className="flex items-center justify-center gap-2">
                              <button
                                onClick={() => onToggleLike(track)}
                                className={`transition p-1.5 rounded hover:bg-zinc-800 cursor-pointer ${
                                  isLiked ? "text-violet-400" : "text-zinc-500 hover:text-zinc-300"
                                }`}
                                title={isLiked ? "Unlike Song" : "Like Song"}
                              >
                                <Heart size={14} fill={isLiked ? "currentColor" : "none"} />
                              </button>
                              <button
                                onClick={() => onDownloadTrack(track)}
                                className={`transition p-1.5 rounded hover:bg-zinc-800 cursor-pointer ${
                                  downloadedTracks.some((t) => t.id === track.id)
                                    ? "text-violet-400"
                                    : "text-zinc-500 hover:text-zinc-300"
                                }`}
                                title={downloadedTracks.some((t) => t.id === track.id) ? "Downloaded" : "Download MP3"}
                              >
                                {downloadedTracks.some((t) => t.id === track.id) ? (
                                  <Check size={14} className="stroke-[3]" />
                                ) : (
                                  <Download size={14} />
                                )}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

          </div>
        )}

        {/* Informative Footer */}
        <div className="bg-zinc-900/20 rounded-xl p-4 border border-zinc-900/60 flex gap-3 text-xs text-zinc-500 leading-relaxed">
          <Info size={16} className="text-violet-500 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-zinc-400">Continuous Sync Architecture</p>
            <p>
              When playing songs imported via Spotify, AeroMusic dynamically converts stream definitions server-side. Playback is optimized for both desktop web views and high-performance standalone Android builds.
            </p>
          </div>
        </div>

      </div>
    </div>
  );
}
