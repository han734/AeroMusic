export interface Track {
  id: string; // YouTube Video ID
  title: string;
  artist: string;
  album: string;
  thumbnail: string;
  duration: string;
  genre: string;
  offlineReady?: boolean;
  offlineFile?: string;
  isExplicit?: boolean;
}

export interface AlbumSearchResult {
  id: string;
  title: string;
  artist: string;
  thumbnail: string;
  year?: string;
  trackCount?: number;
  genre?: string;
}

export interface ArtistSearchResult {
  id: string;
  name: string;
  image: string;
  role?: string;
}

export interface TopSearchResult {
  type: "album" | "artist" | "track";
  id: string;
  title: string;
  subtitle: string;
  thumbnail: string;
  item: Track | AlbumSearchResult | ArtistSearchResult;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  tracks: Track[];
  coverUrl?: string;
  icon?: string;
}

export interface DJMessage {
  id: string;
  sender: 'user' | 'dj';
  text: string;
  timestamp: string;
  curatedTracks?: Track[];
}

export interface ListeningStats {
  totalDuration: number;
  statsResetAt?: number;
  songPlays: {
    [key: string]: {
      id: string;
      title: string;
      artist: string;
      album: string;
      thumbnail: string;
      genre: string;
      count: number;
    };
  };
  artistPlays: {
    [key: string]: number;
  };
  genrePlays: {
    [key: string]: number;
  };
}

export interface UserProfile {
  username: string;
  avatar: string;
  bio: string;
  tier: string;
  playlistsPublic: boolean;
  likedSongsPublic: boolean;
  playlists: Playlist[];
  likedTracks: Track[];
  listeningStats?: ListeningStats;
}

export interface ElectronAPI {
  getServerPort: () => Promise<number>;
  rendererReady: () => void;
  toggleDevTools: (open: boolean) => Promise<void>;
  fetchUrl: (url: string) => Promise<string | null>;
  isElectron: boolean;
  updateThumbarState?: (state: {
    isPlaying: boolean;
    hasTrack: boolean;
    title?: string;
    artist?: string;
    album?: string;
    thumbnail?: string;
    progress?: number;
    duration?: number;
    enabled?: boolean;
    clientId?: string;
  }) => void;
  onThumbarAction?: (callback: (action: string) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
    isElectron?: boolean;
  }
}

export interface SupportTicket {
  id: string;
  username: string;
  title: string;
  description: string;
  createdAt: number;
  status: "Open" | "Resolved";
  resolvedAt?: number;
  adminReply?: string;
  repliedAt?: number;
}

export interface SystemAnnouncement {
  id: string;
  title: string;
  message: string;
  type: "info" | "warning" | "update" | "alert";
  actionUrl?: string;
  actionLabel?: string;
  createdAt: number;
  active: boolean;
}

