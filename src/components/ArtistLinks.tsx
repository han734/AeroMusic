import React from "react";
import { splitArtists } from "../lib/artistUtils";

interface ArtistLinksProps {
  artist: string;
  onArtistClick?: (artistName: string) => void;
  className?: string;
  linkClassName?: string;
}

/**
 * Renders a multi-artist credit line where every individual artist is clickable
 * (matching Spotify's artist-profile linking behavior).
 */
export default function ArtistLinks({
  artist,
  onArtistClick,
  className = "",
  linkClassName = "hover:underline cursor-pointer hover:text-zinc-200 transition",
}: ArtistLinksProps) {
  const artists = splitArtists(artist);

  if (artists.length === 0) {
    return <span className={className}>{artist}</span>;
  }

  return (
    <span className={className}>
      {artists.map((name, idx) => {
        const isLast = idx === artists.length - 1;
        const isSecondLast = idx === artists.length - 2;
        const sep = isLast ? "" : isSecondLast && artists.length > 2 ? ", " : ", ";
        return (
          <React.Fragment key={`${name}-${idx}`}>
            {onArtistClick ? (
              <span
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  onArtistClick(name);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    onArtistClick(name);
                  }
                }}
                className={linkClassName}
              >
                {name}
              </span>
            ) : (
              <span>{name}</span>
            )}
            {sep && <span>{sep}</span>}
          </React.Fragment>
        );
      })}
    </span>
  );
}
