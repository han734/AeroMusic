// Shared utility for splitting multi-artist credit strings into individual artists
// while preserving real bands/duos/stylized names that contain "&" or ",".

const PROTECTED_ARTISTS = [
  "Simon & Garfunkel",
  "Hall & Oates",
  "Earth, Wind & Fire",
  "Tyler, The Creator",
  "Florence + The Machine",
  "Florence & The Machine",
  "Mumford & Sons",
  "Above & Beyond",
  "Chase & Status",
  "Brooks & Dunn",
  "Tegan & Sara",
  "Angus & Julia Stone",
  "Iron & Wine",
  "Crosby, Stills, Nash & Young",
  "Crosby, Stills & Nash",
  "Emerson, Lake & Palmer",
  "Peter, Paul and Mary",
  "Peter, Paul & Mary",
  "Blood, Sweat & Tears",
  "Kool & The Gang",
  "Sly & The Family Stone",
  "Huey Lewis & The News",
  "Tom Petty & The Heartbreakers",
  "Bob Marley & The Wailers",
  "Smokey Robinson & The Miracles",
  "Gladys Knight & The Pips",
  "Nick Cave & The Bad Seeds",
  "Marina and the Diamonds",
  "Of Monsters and Men",
  "Belle & Sebastian",
  "She & Him",
  "Cults",
  "Bananarama",
  "Nadeem-Shravan",
  "Laxmikant-Pyarelal",
  "Kalyanji-Anandji",
  "Vishal-Shekhar",
  "Shankar-Ehsaan-Loy",
  "Sachin-Jigar",
  "Salim-Sulaiman",
  "Ajay-Atul",
  "Jatin-Lalit",
  "Sajid-Wajid",
  "Vivek - Mervin",
  "Gopi Sundar",
  "Shaan Rahman",
  "Hesham Abdul Wahab",
  "Sushin Shyam",
];

/**
 * Splits a combined artist credit string such as:
 * "Anirudh Ravichander, Vijay Yesudas, Shweta Mohan & Dhanush"
 * into ["Anirudh Ravichander", "Vijay Yesudas", "Shweta Mohan", "Dhanush"].
 */
export function splitArtists(raw?: string | null): string[] {
  if (!raw || typeof raw !== "string") return [];
  let working = raw.trim();
  if (!working) return [];

  // Temporarily mask protected band/duo names so their internal "," or "&" is preserved
  const placeholders: Array<{ token: string; value: string }> = [];
  for (let i = 0; i < PROTECTED_ARTISTS.length; i++) {
    const name = PROTECTED_ARTISTS[i];
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rx = new RegExp(escaped, "gi");
    if (rx.test(working)) {
      const token = `__AERO_ARTIST_${i}__`;
      working = working.replace(rx, (match) => {
        placeholders.push({ token, value: match });
        return token;
      });
    }
  }

  // Split on standard collaboration separators
  const parts = working
    .split(/\s*(?:,|;|\s+&\s+|\s+feat\.?\s+|\s+ft\.?\s+|\s+featuring\s+|\s+with\s+|\s+x\s+)\s*/i)
    .map((part) => {
      let restored = part.trim();
      for (const { token, value } of placeholders) {
        if (restored.includes(token)) {
          restored = restored.split(token).join(value);
        }
      }
      // Trim stray surrounding punctuation
      return restored.replace(/^[\s,&;|•\-]+|[\s,&;|•\-]+$/g, "").trim();
    })
    .filter((p) => p.length > 0 && !/^(various artists|unknown artist)$/i.test(p));

  // Deduplicate case-insensitively while preserving order
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const artist of parts) {
    const key = artist.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(artist);
    }
  }

  return unique.length > 0 ? unique : [raw.trim()];
}

/**
 * Returns the primary (first credited) artist name from a credit string.
 */
export function getPrimaryArtist(raw?: string | null): string {
  const list = splitArtists(raw);
  return list[0] || (raw || "").trim();
}
