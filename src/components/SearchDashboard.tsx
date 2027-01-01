import React, { useState, useEffect } from "react";
import { 
  Search, Music, Disc, User, Sparkles, AlertCircle, 
  Play, Pause, Heart, Loader2, Download, Check, ChevronRight, Layers, X 
} from "lucide-react";
import { Track, AlbumSearchResult, ArtistSearchResult, TopSearchResult } from "../types";
import { aeroFetch, getPlaceholderUrl } from "../lib/api";
import { ytMusicSearch } from "../lib/ytMusicService";
import { useAllowExplicit, filterExplicitTracks, isTrackExplicit } from "../lib/contentFilter";
import ExplicitBadge from "./ExplicitBadge";
import { CardGridSkeleton, TrackRowSkeleton } from "./Skeleton";
import ArtistLinks from "./ArtistLinks";

type SearchCategory = "all" | "tracks" | "albums" | "artists" | "profiles";

interface SearchDashboardProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  onTrackSelect: (track: Track, tracksContext: Track[]) => void;
  onPlayPauseToggle: () => void;
  likedTracks: Track[];
  onToggleLike: (track: Track) => void;
  downloadedTracks: Track[];
  onDownloadTrack: (track: Track) => void;
  onArtistClick?: (artistName: string) => void;
  onAlbumClick?: (albumName: string, artistName: string, thumbnail?: string) => void;
  onUserProfileClick?: (username: string) => void;
  globalSearchQuery: string;
  setGlobalSearchQuery: (query: string) => void;
}

export default function SearchDashboard({
  currentTrack,
  isPlaying,
  onTrackSelect,
  onPlayPauseToggle,
  likedTracks,
  onToggleLike,
  downloadedTracks,
  onDownloadTrack,
  onArtistClick,
  onAlbumClick,
  onUserProfileClick,
  globalSearchQuery,
  setGlobalSearchQuery,
}: SearchDashboardProps) {
  const searchQuery = globalSearchQuery;
  const setSearchQuery = setGlobalSearchQuery;

  const [activeCategory, setActiveCategory] = useState<SearchCategory>("all");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<Track[]>([]);
  const [albumResults, setAlbumResults] = useState<AlbumSearchResult[]>([]);
  const [artistResults, setArtistResults] = useState<ArtistSearchResult[]>([]);
  const [topResult, setTopResult] = useState<TopSearchResult | null>(null);
  const [userResults, setUserResults] = useState<any[]>([]);
  const [searched, setSearched] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const allowExplicit = useAllowExplicit();
  const [browseCovers, setBrowseCovers] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem("aero-ytm-browse-covers") || "{}");
    } catch {
      return {};
    }
  });

  useEffect(() => {
    const items = [
      { id: "Pop Hits", query: "Pop Hits" },
      { id: "Hip Hop", query: "Hip Hop" },
      { id: "Bollywood Hits", query: "Bollywood Hits" },
      { id: "Tamil Hits", query: "Tamil Hits" },
      { id: "Telugu Hits", query: "Telugu Hits" },
      { id: "Rock Classics", query: "Rock Classics" },
      { id: "Lofi Study Beats", query: "Lofi Study Beats" },
      { id: "EDM Festival Hits", query: "EDM Festival Hits" },
      { id: "K-Pop Essentials", query: "K-Pop Essentials" },
      { id: "Workout Motivation EDM", query: "Workout Motivation EDM" },
      { id: "Soft Acoustic", query: "Soft Acoustic" },
      { id: "Malayalam Hits", query: "Malayalam Hits" },
    ];
    aeroFetch("/api/playlist-covers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
      timeout: 35000,
    })
      .then((r) => r.json())
      .then((data) => {
        if (data?.success && data?.covers && Object.keys(data.covers).length > 0) {
          setBrowseCovers((prev) => {
            const next = { ...prev, ...data.covers };
            try { localStorage.setItem("aero-ytm-browse-covers", JSON.stringify(next)); } catch {}
            return next;
          });
        }
      })
      .catch(() => {});
  }, []);

  const handleSearch = async (queryToSearch: string) => {
    const q = queryToSearch || searchQuery;
    if (!q || q.trim() === "") return;

    setLoading(true);
    setErrorMsg("");
    setSearched(true);

    // Run music search and user search in parallel
    const trackSearchPromise = (async () => {
      try {
        let preferredGenres: string[] = [];
        try {
          const historyJson = localStorage.getItem("aero-playback-genre-history");
          if (historyJson) {
            preferredGenres = JSON.parse(historyJson);
          }
        } catch (e) {
          console.warn("Failed to read genre history:", e);
        }

        let tracks: Track[] = [];
        let albums: AlbumSearchResult[] = [];
        let artists: ArtistSearchResult[] = [];
        let topRes: TopSearchResult | null = null;
        let fetchSuccess = false;

        try {
          const response = await aeroFetch("/api/search", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ 
              query: q.trim(),
              preferredGenres
            }),
          });
          const data = await response.json();
          if (data.success && ((data.tracks && data.tracks.length > 0) || (data.albums && data.albums.length > 0))) {
            tracks = data.tracks || [];
            albums = data.albums || [];
            artists = data.artists || [];
            topRes = data.topResult || null;
            fetchSuccess = true;
          }
        } catch (e) {
          console.warn("Backend /api/search failed, using client fallback:", e);
        }

        // Direct client fallback to YouTube Music if backend was unreachable or returned 0 tracks
        if (tracks.length === 0 && albums.length === 0) {
          try {
            const ytDirect = await ytMusicSearch(q.trim());
            if (ytDirect.allTracks.length > 0 || ytDirect.allAlbums.length > 0) {
              tracks = ytDirect.allTracks;
              albums = ytDirect.allAlbums;
              artists = ytDirect.allArtists;
              topRes = ytDirect.topResult ? {
                type: "track",
                id: ytDirect.topResult.id,
                title: ytDirect.topResult.title,
                subtitle: `${ytDirect.topResult.artist} • ${ytDirect.topResult.album}`,
                thumbnail: ytDirect.topResult.thumbnail,
                item: ytDirect.topResult
              } : null;
              fetchSuccess = true;
            }
          } catch (e) {
            console.warn("Direct YouTube Music client search failed:", e);
          }
        }

        // Extract albums from tracks if none returned
        if (albums.length === 0 && tracks.length > 0) {
          const seenAlb = new Set<string>();
          tracks.forEach((t) => {
            if (t.album && t.album.toLowerCase() !== "single" && t.album.toLowerCase() !== "unknown") {
              const albKey = `${t.album.toLowerCase()}-${t.artist.toLowerCase()}`;
              if (!seenAlb.has(albKey)) {
                seenAlb.add(albKey);
                albums.push({
                  id: `track-album-${t.id}`,
                  title: t.album,
                  artist: t.artist,
                  thumbnail: t.thumbnail,
                  genre: t.genre
                });
              }
            }
          });
        }

        // Extract artists from tracks if none returned
        if (artists.length === 0 && tracks.length > 0) {
          const seenArt = new Set<string>();
          tracks.forEach((t) => {
            if (t.artist && t.artist.toLowerCase() !== "unknown artist") {
              const artKey = t.artist.toLowerCase();
              if (!seenArt.has(artKey)) {
                seenArt.add(artKey);
                artists.push({
                  id: `track-artist-${t.id}`,
                  name: t.artist,
                  image: t.thumbnail,
                  role: t.genre ? `${t.genre} Artist` : "Artist"
                });
              }
            }
          });
        }

        // Determine / verify Top Result
        if (!topRes) {
          const qLower = q.trim().toLowerCase();
          const exactAlb = albums.find((a) => {
            const clean = a.title.toLowerCase().replace(/ - (ep|single|soundtrack)/gi, "").trim();
            return clean === qLower || a.title.toLowerCase() === qLower;
          });
          const exactArt = artists.find((a) => a.name.toLowerCase() === qLower);
          const exactTr = tracks.find((t) => t.title.toLowerCase() === qLower);

          if (exactAlb) {
            topRes = {
              type: "album",
              id: exactAlb.id,
              title: exactAlb.title,
              subtitle: `${exactAlb.artist}${exactAlb.year ? ` • ${exactAlb.year}` : ""}`,
              thumbnail: exactAlb.thumbnail,
              item: exactAlb
            };
          } else if (exactArt) {
            topRes = {
              type: "artist",
              id: exactArt.id,
              title: exactArt.name,
              subtitle: exactArt.role || "Artist",
              thumbnail: exactArt.image,
              item: exactArt
            };
          } else if (exactTr) {
            topRes = {
              type: "track",
              id: exactTr.id,
              title: exactTr.title,
              subtitle: `${exactTr.artist} • ${exactTr.album}`,
              thumbnail: exactTr.thumbnail,
              item: exactTr
            };
          } else if (albums.length > 0 && (albums[0].title.toLowerCase().includes(qLower) || qLower.includes(albums[0].title.toLowerCase()))) {
            topRes = {
              type: "album",
              id: albums[0].id,
              title: albums[0].title,
              subtitle: `${albums[0].artist}${albums[0].year ? ` • ${albums[0].year}` : ""}`,
              thumbnail: albums[0].thumbnail,
              item: albums[0]
            };
          } else if (tracks.length > 0) {
            topRes = {
              type: "track",
              id: tracks[0].id,
              title: tracks[0].title,
              subtitle: `${tracks[0].artist} • ${tracks[0].album}`,
              thumbnail: tracks[0].thumbnail,
              item: tracks[0]
            };
          }
        }

        if (fetchSuccess || tracks.length > 0 || albums.length > 0) {
          setResults(tracks);
          setAlbumResults(albums);
          setArtistResults(artists);
          setTopResult(topRes);
        } else {
          setErrorMsg("Search failed to find results. Check your network connection.");
        }
      } catch (e: any) {
        console.error("Search fetch error:", e);
        setErrorMsg("Failed to connect to search service.");
      }
    })();

    const userSearchPromise = (async () => {
      try {
        const response = await aeroFetch(`/api/users/search?q=${encodeURIComponent(q.trim())}`);
        const data = await response.json();
        if (data.success && data.users) {
          setUserResults(data.users);
        }
      } catch (e) {
        console.error("User search error:", e);
      }
    })();

    await Promise.all([trackSearchPromise, userSearchPromise]);
    setLoading(false);
  };

  useEffect(() => {
    if (!globalSearchQuery || globalSearchQuery.trim() === "") {
      setResults([]);
      setAlbumResults([]);
      setArtistResults([]);
      setTopResult(null);
      setUserResults([]);
      setSearched(false);
      setActiveCategory("all");
      return;
    }

    const delayDebounceFn = setTimeout(() => {
      handleSearch(globalSearchQuery);
      saveRecentSearch(globalSearchQuery);
    }, 260);

    return () => clearTimeout(delayDebounceFn);
  }, [globalSearchQuery]);

  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem("aero_recent_searches") || "[]");
      return Array.isArray(raw) ? raw.filter((s: unknown) => typeof s === "string").slice(0, 8) : [];
    } catch {
      return [];
    }
  });

  const saveRecentSearch = (term: string) => {
    const cleaned = term.trim();
    if (cleaned.length < 2) return;
    setRecentSearches((prev) => {
      const next = [cleaned, ...prev.filter((x) => x.toLowerCase() !== cleaned.toLowerCase())].slice(0, 8);
      try { localStorage.setItem("aero_recent_searches", JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const removeRecentSearch = (term: string) => {
    setRecentSearches((prev) => {
      const next = prev.filter((x) => x !== term);
      try { localStorage.setItem("aero_recent_searches", JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const clearRecentSearches = () => {
    setRecentSearches([]);
    try { localStorage.removeItem("aero_recent_searches"); } catch {}
  };

  const isTrackLiked = (track: Track) => {
    return likedTracks.some((t) => t.id === track.id);
  };

  const handleClear = () => {
    setSearched(false);
    setSearchQuery("");
    setResults([]);
    setAlbumResults([]);
    setArtistResults([]);
    setTopResult(null);
    setUserResults([]);
    setActiveCategory("all");
  };

  const visibleResults = filterExplicitTracks(results, allowExplicit);
  const visibleTopResult = topResult && (!allowExplicit && topResult.type === "track" && isTrackExplicit(topResult.item as Track))
    ? null
    : topResult;
  const hasAnyResults = visibleResults.length > 0 || albumResults.length > 0 || artistResults.length > 0 || userResults.length > 0;

  return (
    <div id="search-dashboard" className="flex-1 overflow-y-auto p-6 text-white bg-black select-none relative custom-scrollbar">
      
      {/* Dynamic Ambient Backdrop Glow (fast radial gradient on mobile, full blur on desktop) */}
      {currentTrack && (
        <>
          <div className="md:hidden absolute top-0 left-0 right-0 h-[320px] pointer-events-none z-0 bg-[radial-gradient(ellipse_at_top,rgba(139,92,246,0.18),transparent_70%)]" />
          <div className="hidden md:block absolute top-0 left-0 right-0 h-[450px] overflow-hidden pointer-events-none opacity-[0.18] filter blur-[110px] transition-all duration-1000 z-0">
            <img 
              src={currentTrack.thumbnail} 
              className="w-full h-full object-cover scale-150" 
              alt="" 
              referrerPolicy="no-referrer"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#121212]/50 to-[#121212]" />
          </div>
        </>
      )}

      {/* Header Search Info */}
      <div className="max-w-2xl mb-6 relative z-10">
        <h3 className="text-2xl font-extrabold tracking-tight">Search</h3>
        {!searchQuery && (
          <p className="text-xs text-zinc-400 mt-1.5 leading-normal">
            Search for albums, songs, and artists in real time. (e.g. "Suraa", "After Hours", "Mani Sharma")
          </p>
        )}
        {!searchQuery && recentSearches.length > 0 && (
          <div className="mt-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">Recent searches</span>
              <button
                type="button"
                onClick={clearRecentSearches}
                className="text-[11px] text-zinc-500 hover:text-zinc-200 transition cursor-pointer"
              >
                Clear all
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {recentSearches.map((term) => (
                <div
                  key={term}
                  className="flex items-center gap-1 rounded-full bg-zinc-900 border border-zinc-800 hover:border-violet-500/50 pl-3 pr-1.5 py-1 text-xs text-zinc-200 transition"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery(term);
                      if (setGlobalSearchQuery) setGlobalSearchQuery(term);
                    }}
                    className="hover:text-white cursor-pointer"
                  >
                    {term}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${term} from recent searches`}
                    onClick={() => removeRecentSearch(term)}
                    className="p-0.5 rounded-full text-zinc-500 hover:text-white hover:bg-white/10 transition cursor-pointer"
                  >
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Category Filter Chips (Spotify-Style) */}
      {searched && !loading && hasAnyResults && (
        <div className="flex items-center gap-2 overflow-x-auto custom-scrollbar pb-1 mb-6 relative z-10">
          <button
            onClick={() => setActiveCategory("all")}
            className={`px-4 py-1.5 rounded-full text-xs font-bold transition whitespace-nowrap cursor-pointer ${
              activeCategory === "all"
                ? "bg-white text-black shadow-md shadow-white/10"
                : "bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700/80 hover:text-white"
            }`}
          >
            All
          </button>
          {visibleResults.length > 0 && (
            <button
              onClick={() => setActiveCategory("tracks")}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                activeCategory === "tracks"
                  ? "bg-white text-black shadow-md shadow-white/10"
                  : "bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700/80 hover:text-white"
              }`}
            >
              Songs ({visibleResults.length})
            </button>
          )}
          {albumResults.length > 0 && (
            <button
              onClick={() => setActiveCategory("albums")}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                activeCategory === "albums"
                  ? "bg-white text-black shadow-md shadow-white/10"
                  : "bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700/80 hover:text-white"
              }`}
            >
              Albums ({albumResults.length})
            </button>
          )}
          {artistResults.length > 0 && (
            <button
              onClick={() => setActiveCategory("artists")}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                activeCategory === "artists"
                  ? "bg-white text-black shadow-md shadow-white/10"
                  : "bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700/80 hover:text-white"
              }`}
            >
              Artists ({artistResults.length})
            </button>
          )}
          {userResults.length > 0 && (
            <button
              onClick={() => setActiveCategory("profiles")}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                activeCategory === "profiles"
                  ? "bg-white text-black shadow-md shadow-white/10"
                  : "bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700/80 hover:text-white"
              }`}
            >
              Profiles ({userResults.length})
            </button>
          )}
        </div>
      )}

      {/* Loading state — shimmer skeletons matching final layout */}
      {loading && (
        <div className="space-y-8 relative z-10 py-2">
          <CardGridSkeleton count={6} />
          <TrackRowSkeleton count={6} />
        </div>
      )}

      {/* Error notification */}
      {errorMsg && (
        <div className="flex items-center gap-2 text-amber-400/90 bg-amber-500/5 border border-amber-500/10 p-3 rounded-lg mb-4 text-xs font-medium relative z-10">
          <AlertCircle size={15} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Search results */}
      {searched && !loading && (
        <div className="space-y-8 relative z-10">

          {!hasAnyResults ? (
            <div className="text-center py-20 text-zinc-500">
              <Music size={44} className="mx-auto mb-3 opacity-30 animate-pulse" />
              <p className="text-base font-semibold text-zinc-300">No results found for "{searchQuery}"</p>
              <p className="text-xs text-zinc-500 mt-1.5">Try checking your spelling, or searching with artist or album name.</p>
            </div>
          ) : (
            <>
              {/* ========================================================= */}
              {/* VIEW: "ALL" (Default Spotify Categorized View)           */}
              {/* ========================================================= */}
              {activeCategory === "all" && (
                <div className="space-y-8">
                  {/* Top Result + Songs Side-by-Side */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    
                    {/* Top Result Card */}
                    {visibleTopResult && (
                      <div className="lg:col-span-5 flex flex-col h-full">
                        <div className="flex items-center justify-between mb-3">
                          <h4 className="text-lg font-extrabold text-white">Top Result</h4>
                        </div>
                        <div
                          onClick={() => {
                            if (visibleTopResult.type === "album") {
                              const alb = visibleTopResult.item as AlbumSearchResult;
                              onAlbumClick?.(alb.title, alb.artist, alb.thumbnail);
                            } else if (visibleTopResult.type === "artist") {
                              const art = visibleTopResult.item as ArtistSearchResult;
                              onArtistClick?.(art.name);
                            } else {
                              const tr = visibleTopResult.item as Track;
                              onTrackSelect(tr, visibleResults);
                            }
                          }}
                          className="bg-white/[0.04] hover:bg-white/[0.08] backdrop-blur-md border border-white/[0.08] hover:border-white/[0.16] p-6 rounded-2xl flex flex-col justify-between flex-1 relative group cursor-pointer transition duration-300 shadow-2xl"
                        >
                          <div className="flex flex-col gap-4">
                            <div className={`w-28 h-28 overflow-hidden shadow-2xl shrink-0 bg-zinc-800 border border-zinc-700/30 ${
                              visibleTopResult.type === "artist" ? "rounded-full" : "rounded-xl"
                            }`}>
                              <img
                                src={getPlaceholderUrl(visibleTopResult.thumbnail || "")}
                                alt={visibleTopResult.title}
                                className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                                referrerPolicy="no-referrer"
                              />
                            </div>
                            <div>
                              <h3 className="text-2xl font-black text-white tracking-tight line-clamp-2 group-hover:text-violet-400 transition flex items-center gap-2">
                                <span>{visibleTopResult.title}</span>
                                {visibleTopResult.type === "track" && <ExplicitBadge track={visibleTopResult.item as Track} />}
                              </h3>
                              <p className="text-zinc-400 text-sm mt-1.5 font-medium truncate">
                                {visibleTopResult.subtitle}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center justify-between mt-6">
                            <span className="text-[10px] font-mono font-extrabold uppercase tracking-widest px-3 py-1 rounded-full bg-zinc-950/80 text-zinc-300 border border-zinc-800">
                              {visibleTopResult.type}
                            </span>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                if (visibleTopResult.type === "album") {
                                  const alb = visibleTopResult.item as AlbumSearchResult;
                                  onAlbumClick?.(alb.title, alb.artist, alb.thumbnail);
                                } else if (visibleTopResult.type === "artist") {
                                  const art = visibleTopResult.item as ArtistSearchResult;
                                  onArtistClick?.(art.name);
                                } else {
                                  const tr = visibleTopResult.item as Track;
                                  if (currentTrack?.id === tr.id) {
                                    onPlayPauseToggle();
                                  } else {
                                    onTrackSelect(tr, visibleResults);
                                  }
                                }
                              }}
                              className="w-12 h-12 rounded-full bg-violet-600 hover:bg-violet-500 shadow-2xl shadow-violet-900/40 flex items-center justify-center text-white transform transition duration-200 hover:scale-105 active:scale-95 cursor-pointer"
                              title={visibleTopResult.type === "track" && currentTrack?.id === visibleTopResult.id && isPlaying ? "Pause" : "Play"}
                            >
                              {visibleTopResult.type === "track" && currentTrack?.id === visibleTopResult.id && isPlaying ? (
                                <Pause size={20} fill="white" />
                              ) : (
                                <Play size={20} fill="white" className="ml-0.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Songs Section (Top 4 tracks) */}
                    {visibleResults.length > 0 && (
                      <div className={`${visibleTopResult ? "lg:col-span-7" : "lg:col-span-12"} flex flex-col`}>
                        <div className="flex items-center justify-between mb-3">
                          <h4 className="text-lg font-extrabold text-white">Songs</h4>
                          {visibleResults.length > 4 && (
                            <button
                              onClick={() => setActiveCategory("tracks")}
                              className="text-xs font-semibold text-zinc-400 hover:text-white transition flex items-center gap-1 cursor-pointer"
                            >
                              <span>See all</span>
                              <ChevronRight size={14} />
                            </button>
                          )}
                        </div>
                        <div className="bg-white/[0.03] backdrop-blur-md border border-white/[0.07] rounded-2xl p-2.5 flex flex-col gap-1">
                          {visibleResults.slice(0, 4).map((track, idx) => (
                            <TrackRow
                              key={track.id + "-" + idx}
                              track={track}
                              isSelected={currentTrack?.id === track.id}
                              isPlaying={isPlaying}
                              liked={isTrackLiked(track)}
                              isDownloaded={downloadedTracks.some((t) => t.id === track.id)}
                              onSelect={() => onTrackSelect(track, visibleResults)}
                              onPlayPause={onPlayPauseToggle}
                              onToggleLike={() => onToggleLike(track)}
                              onDownload={() => onDownloadTrack(track)}
                              onArtistClick={onArtistClick}
                              onAlbumClick={onAlbumClick}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Albums Section (Cards Carousel/Grid) */}
                  {albumResults.length > 0 && (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Disc size={20} className="text-violet-400" />
                          <h4 className="text-xl font-extrabold text-white tracking-tight">Albums</h4>
                        </div>
                        {albumResults.length > 5 && (
                          <button
                            onClick={() => setActiveCategory("albums")}
                            className="text-xs font-semibold text-zinc-400 hover:text-white transition flex items-center gap-1 cursor-pointer"
                          >
                            <span>See all ({albumResults.length})</span>
                            <ChevronRight size={14} />
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                        {albumResults.slice(0, 5).map((album) => (
                          <AlbumCard
                            key={album.id}
                            album={album}
                            onClick={() => onAlbumClick?.(album.title, album.artist, album.thumbnail)}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Artists Section (Circular Cards) */}
                  {artistResults.length > 0 && (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <User size={20} className="text-violet-400" />
                          <h4 className="text-xl font-extrabold text-white tracking-tight">Artists</h4>
                        </div>
                        {artistResults.length > 5 && (
                          <button
                            onClick={() => setActiveCategory("artists")}
                            className="text-xs font-semibold text-zinc-400 hover:text-white transition flex items-center gap-1 cursor-pointer"
                          >
                            <span>See all ({artistResults.length})</span>
                            <ChevronRight size={14} />
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                        {artistResults.slice(0, 5).map((artist) => (
                          <ArtistCard
                            key={artist.id}
                            artist={artist}
                            onClick={() => onArtistClick?.(artist.name)}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Profiles Section */}
                  {userResults.length > 0 && (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xl font-extrabold text-white tracking-tight">Profiles</h4>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                        {userResults.slice(0, 5).map((user) => (
                          <UserProfileCard
                            key={user.username}
                            user={user}
                            onClick={() => onUserProfileClick?.(user.username)}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ========================================================= */}
              {/* VIEW: "TRACKS" (Full Songs View)                         */}
              {/* ========================================================= */}
              {activeCategory === "tracks" && (
                <div className="bg-white/[0.03] backdrop-blur-md border border-white/[0.07] rounded-2xl p-5 shadow">
                  <div className="flex items-center justify-between mb-4">
                    <h4 className="text-xl font-extrabold text-white">All Songs ({visibleResults.length})</h4>
                    <button
                      onClick={handleClear}
                      className="text-xs text-zinc-500 hover:text-white transition font-semibold"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="flex flex-col gap-1">
                    {visibleResults.map((track, idx) => (
                      <TrackRow
                        key={track.id + "-" + idx}
                        track={track}
                        isSelected={currentTrack?.id === track.id}
                        isPlaying={isPlaying}
                        liked={isTrackLiked(track)}
                        isDownloaded={downloadedTracks.some((t) => t.id === track.id)}
                        onSelect={() => onTrackSelect(track, visibleResults)}
                        onPlayPause={onPlayPauseToggle}
                        onToggleLike={() => onToggleLike(track)}
                        onDownload={() => onDownloadTrack(track)}
                        onArtistClick={onArtistClick}
                        onAlbumClick={onAlbumClick}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* ========================================================= */}
              {/* VIEW: "ALBUMS" (Full Albums View)                        */}
              {/* ========================================================= */}
              {activeCategory === "albums" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xl font-extrabold text-white">All Albums ({albumResults.length})</h4>
                    <button
                      onClick={handleClear}
                      className="text-xs text-zinc-500 hover:text-white transition font-semibold"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                    {albumResults.map((album) => (
                      <AlbumCard
                        key={album.id}
                        album={album}
                        onClick={() => onAlbumClick?.(album.title, album.artist, album.thumbnail)}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* ========================================================= */}
              {/* VIEW: "ARTISTS" (Full Artists View)                      */}
              {/* ========================================================= */}
              {activeCategory === "artists" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xl font-extrabold text-white">All Artists ({artistResults.length})</h4>
                    <button
                      onClick={handleClear}
                      className="text-xs text-zinc-500 hover:text-white transition font-semibold"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                    {artistResults.map((artist) => (
                      <ArtistCard
                        key={artist.id}
                        artist={artist}
                        onClick={() => onArtistClick?.(artist.name)}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* ========================================================= */}
              {/* VIEW: "PROFILES" (Full User Profiles View)                */}
              {/* ========================================================= */}
              {activeCategory === "profiles" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xl font-extrabold text-white">All Profiles ({userResults.length})</h4>
                    <button
                      onClick={handleClear}
                      className="text-xs text-zinc-500 hover:text-white transition font-semibold"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                    {userResults.map((user) => (
                      <UserProfileCard
                        key={user.username}
                        user={user}
                        onClick={() => onUserProfileClick?.(user.username)}
                      />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

        </div>
      )}

      {/* Spotify Signature "Browse All" Category Tiles (Shown when not searched) */}
      {!searched && !loading && (
        <div className="space-y-6 relative z-10 anim-fade-in mt-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xl font-extrabold text-white tracking-tight">Browse All</h4>
            <span className="text-xs text-zinc-500 font-medium">Explore genres & moods</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5 sm:gap-4">
            {[
              {
                name: "Pop Hits",
                query: "Pop Hits",
                gradient: "from-pink-600 to-rose-700",
              },
              {
                name: "Hip-Hop & Rap",
                query: "Hip Hop",
                gradient: "from-amber-600 to-orange-800",
              },
              {
                name: "Bollywood",
                query: "Bollywood Hits",
                gradient: "from-red-600 to-orange-600",
              },
              {
                name: "Tamil Kollywood",
                query: "Tamil Hits",
                gradient: "from-indigo-600 to-blue-800",
              },
              {
                name: "Telugu Cinema",
                query: "Telugu Hits",
                gradient: "from-emerald-600 to-teal-800",
              },
              {
                name: "Rock Classics",
                query: "Rock Classics",
                gradient: "from-stone-700 to-zinc-900",
              },
              {
                name: "Midnight Lo-Fi",
                query: "Lofi Study Beats",
                gradient: "from-purple-800 to-indigo-900",
              },
              {
                name: "EDM & Dance",
                query: "EDM Festival Hits",
                gradient: "from-cyan-600 to-blue-700",
              },
              {
                name: "K-Pop",
                query: "K-Pop Essentials",
                gradient: "from-violet-600 to-fuchsia-700",
              },
              {
                name: "Workout & Gym",
                query: "Workout Motivation EDM",
                gradient: "from-red-700 to-rose-900",
              },
              {
                name: "Acoustic & Chill",
                query: "Soft Acoustic",
                gradient: "from-teal-700 to-green-900",
              },
              {
                name: "Malayalam Hits",
                query: "Malayalam Hits",
                gradient: "from-yellow-700 to-amber-900",
              }
            ].map((tile) => (
              <div
                key={tile.name}
                onClick={() => {
                  setSearchQuery(tile.query);
                  handleSearch(tile.query);
                }}
                className={`relative h-28 sm:h-32 rounded-xl p-3.5 bg-gradient-to-br ${tile.gradient} overflow-hidden cursor-pointer select-none transition-all duration-300 hover:scale-[1.03] active:scale-[0.98] shadow-lg group border border-white/10`}
              >
                <h5 className="font-extrabold text-base sm:text-lg text-white max-w-[70%] leading-tight tracking-tight drop-shadow-sm">
                  {tile.name}
                </h5>
                <div className="absolute -right-3 -bottom-3 w-16 h-16 sm:w-20 sm:h-20 rounded-md overflow-hidden shadow-2xl transform rotate-[25deg] group-hover:rotate-[20deg] group-hover:scale-110 transition-transform duration-300 pointer-events-none">
                  <img
                    src={getPlaceholderUrl(browseCovers[tile.query] || "")}
                    alt={tile.name}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helper Sub-Components
// ---------------------------------------------------------------------------

function TrackRow({
  track,
  isSelected,
  isPlaying,
  liked,
  isDownloaded,
  onSelect,
  onPlayPause,
  onToggleLike,
  onDownload,
  onArtistClick,
  onAlbumClick,
}: {
  track: Track;
  isSelected: boolean;
  isPlaying: boolean;
  liked: boolean;
  isDownloaded: boolean;
  onSelect: () => void;
  onPlayPause: () => void;
  onToggleLike: () => void;
  onDownload: () => void;
  onArtistClick?: (artist: string) => void;
  onAlbumClick?: (album: string, artist: string, thumb?: string) => void;
}) {
  return (
    <div
      className={`flex items-center gap-3 sm:gap-4 p-2.5 rounded-xl hover:bg-white/[0.06] transition border-b border-white/[0.04] last:border-0 group ${
        isSelected ? "bg-zinc-800/30 text-violet-400" : ""
      }`}
    >
      {/* Thumbnail & Play Overlay */}
      <div className="w-11 h-11 bg-zinc-800 rounded-lg overflow-hidden shrink-0 border border-zinc-700/20 relative group-hover:scale-105 transition shadow">
        <img
          src={track.thumbnail}
          alt={track.title}
          className="w-full h-full object-cover"
          referrerPolicy="no-referrer"
        />
        <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
          <button
            onClick={() => {
              if (isSelected) {
                onPlayPause();
              } else {
                onSelect();
              }
            }}
            className="bg-white text-black p-1.5 rounded-full hover:scale-110 active:scale-95 transition cursor-pointer"
          >
            {isSelected && isPlaying ? (
              <Pause size={13} fill="black" />
            ) : (
              <Play size={13} fill="black" />
            )}
          </button>
        </div>
      </div>

      {/* Metadata */}
      <div className="flex-1 min-w-0 pr-1">
        <p
          className={`font-semibold cursor-pointer hover:underline text-sm line-clamp-2 leading-snug break-words flex items-center gap-1.5 ${
            isSelected ? "text-violet-400" : "text-white"
          }`}
          onClick={onSelect}
        >
          <span className="min-w-0">{track.title}</span>
          <ExplicitBadge track={track} />
        </p>
        <p className="text-zinc-500 text-xs truncate mt-0.5">
          <ArtistLinks artist={track.artist} onArtistClick={onArtistClick} linkClassName="hover:underline cursor-pointer hover:text-zinc-300 transition" />
          {track.album && (
            <>
              {" "}•{" "}
              <span 
                onClick={() => onAlbumClick && onAlbumClick(track.album || "Single", track.artist, track.thumbnail)}
                className="text-zinc-500 hover:underline cursor-pointer hover:text-zinc-300 transition"
              >
                {track.album}
              </span>
            </>
          )}
        </p>
      </div>

      {/* Stream Verified pill */}
      <div className="hidden sm:flex items-center gap-1 text-[10px] font-mono text-zinc-500 bg-zinc-800/40 border border-zinc-800 px-2 py-0.5 rounded">
        <Sparkles size={10} className="text-violet-400" />
        <span>Audio</span>
      </div>

      {/* Duration */}
      <div className="font-mono text-xs text-zinc-500 w-11 text-right">
        {track.duration}
      </div>

      {/* Like & Download quick buttons */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          onClick={onToggleLike}
          className={`transition cursor-pointer p-1.5 rounded-full hover:bg-zinc-800/60 ${
            liked ? "text-violet-500 scale-110" : "text-zinc-600 hover:text-zinc-300"
          }`}
          title={liked ? "Unlike Song" : "Like Song"}
        >
          <Heart size={15} fill={liked ? "currentColor" : "none"} />
        </button>
        <button
          onClick={onDownload}
          className={`transition cursor-pointer p-1.5 rounded-full hover:bg-zinc-800/60 ${
            isDownloaded
              ? "text-violet-400"
              : "text-zinc-600 hover:text-zinc-300"
          }`}
          title={isDownloaded ? "Downloaded for Offline Playback" : "Download MP3 / Offline"}
        >
          {isDownloaded ? (
            <Check size={15} className="stroke-[3]" />
          ) : (
            <Download size={15} />
          )}
        </button>
      </div>
    </div>
  );
}

function AlbumCard({
  album,
  onClick,
}: {
  album: AlbumSearchResult;
  onClick: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-md border border-white/[0.07] hover:border-white/[0.16] p-3.5 rounded-2xl flex flex-col gap-3 transition duration-300 cursor-pointer select-none group shadow-lg"
    >
      <div className="w-full aspect-square rounded-xl overflow-hidden bg-zinc-800 shadow-md relative group-hover:shadow-violet-950/30">
        <img
          src={getPlaceholderUrl(album.thumbnail || "")}
          alt={album.title}
          className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
          referrerPolicy="no-referrer"
        />
        {/* Floating Play Overlay on hover */}
        <div className="absolute right-2.5 bottom-2.5 opacity-0 group-hover:opacity-100 transform translate-y-2 group-hover:translate-y-0 transition duration-200">
          <div className="w-10 h-10 rounded-full bg-violet-600 hover:bg-violet-500 shadow-xl flex items-center justify-center text-white">
            <Play size={16} fill="white" className="ml-0.5" />
          </div>
        </div>
      </div>
      <div className="min-w-0">
        <p className="font-bold text-white text-sm truncate group-hover:text-violet-400 transition leading-snug">
          {album.title}
        </p>
        <p className="text-zinc-400 text-xs truncate mt-0.5">
          {album.artist}
        </p>
        <div className="flex items-center gap-2 mt-2">
          <span className="text-[9px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-700/40">
            Album
          </span>
          {album.year && (
            <span className="text-[10px] text-zinc-500 font-mono">
              {album.year}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function ArtistCard({
  artist,
  onClick,
}: {
  artist: ArtistSearchResult;
  onClick: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-md border border-white/[0.07] hover:border-white/[0.16] p-4 rounded-2xl flex flex-col items-center text-center gap-3 transition duration-300 cursor-pointer select-none group shadow-lg"
    >
      <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden bg-zinc-800 shadow-md border-2 border-zinc-700/40 group-hover:border-violet-500/60 transition duration-300 shrink-0">
        {artist.image ? (
          <img
            src={artist.image}
            alt={artist.name}
            className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-zinc-500">
            <User size={36} />
          </div>
        )}
      </div>
      <div className="min-w-0 w-full">
        <p className="font-bold text-white text-sm truncate group-hover:text-violet-400 transition">
          {artist.name}
        </p>
        <span className="text-[10px] font-mono text-zinc-400 mt-1 inline-block">
          {artist.role || "Artist"}
        </span>
      </div>
    </div>
  );
}

function UserProfileCard({
  user,
  onClick,
}: {
  user: any;
  onClick: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className="bg-white/[0.035] hover:bg-white/[0.08] backdrop-blur-md border border-white/[0.07] hover:border-white/[0.16] p-4 rounded-2xl flex flex-col items-center text-center gap-3 transition cursor-pointer select-none group hover:scale-[1.02] duration-200 shadow-lg"
    >
      <div className="w-16 h-16 rounded-full overflow-hidden border border-zinc-800 bg-zinc-900 flex items-center justify-center shrink-0 text-2xl relative shadow-md">
        {user.avatar && user.avatar.startsWith("data:image") ? (
          <img src={user.avatar} className="w-full h-full object-cover" alt="" />
        ) : (
          user.avatar || <User size={24} />
        )}
      </div>
      <div className="min-w-0 w-full">
        <p className="font-bold text-zinc-200 text-sm truncate group-hover:text-violet-400 transition leading-none">
          {user.username}
        </p>
        <span className={`text-[8px] font-mono font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border mt-2 inline-block leading-none ${
          user.tier === "VIP" 
            ? "bg-amber-500/10 text-amber-400 border-amber-500/25" 
            : (user.tier === "Aero+" || user.tier === "Premium")
              ? "bg-violet-500/10 text-violet-400 border-violet-500/25" 
              : "bg-zinc-800 text-zinc-500 border-zinc-800"
        }`}>
          {user.tier === "Free" ? "Standard" : (user.tier === "Premium" ? "Aero+" : user.tier)}
        </span>
      </div>
    </div>
  );
}
