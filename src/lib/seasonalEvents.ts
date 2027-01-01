export interface OccasionPlaylist {
  id: string;
  title: string;
  subtitle: string;
  query: string;
  emoji: string;
  accentFrom: string;
  accentTo: string;
}

export interface ActiveOccasion {
  id: string;
  tier: 1 | 2 | 3;
  badge: string;
  title: string;
  subtitle: string;
  emoji: string;
  accentFrom: string;
  accentTo: string;
  playlists: OccasionPlaylist[];
}

interface FixedEventDef {
  id: string;
  tier: 1 | 2;
  /** Inclusive month/day window [startMonth (1-12), startDay, endMonth (1-12), endDay] */
  window: [number, number, number, number];
  badge: string;
  title: string;
  subtitle: string;
  emoji: string;
  accentFrom: string;
  accentTo: string;
  playlists: OccasionPlaylist[];
}

interface DatedEventDef {
  id: string;
  tier: 1 | 2;
  /** Exact YYYY-MM-DD dates for movable lunar/solar holidays (pre-warm & fade applied automatically) */
  dates: string[];
  daysBefore?: number;
  daysAfter?: number;
  badge: string;
  title: string;
  subtitle: string;
  emoji: string;
  accentFrom: string;
  accentTo: string;
  playlists: OccasionPlaylist[];
}

function makePlaylist(
  eventId: string,
  idx: number,
  title: string,
  subtitle: string,
  query: string,
  emoji: string,
  accentFrom: string,
  accentTo: string
): OccasionPlaylist {
  return {
    id: `occasion-${eventId}-${idx}`,
    title,
    subtitle,
    query,
    emoji,
    accentFrom,
    accentTo,
  };
}

// ── Tier 1 & 2 Fixed-Date Festivals & Cultural Days ──
const FIXED_EVENTS: FixedEventDef[] = [
  {
    id: "new-year",
    tier: 1,
    window: [12, 26, 1, 5],
    badge: "Festival Spotlight",
    title: "Happy New Year",
    subtitle: "Party anthems, year-end throwbacks, and fresh-start playlists.",
    emoji: "🎉",
    accentFrom: "#7c3aed",
    accentTo: "#f59e0b",
    playlists: [
      makePlaylist("ny", 1, "New Year Party Anthems", "Non-stop dance floor bangers", "New Year party songs dance hits", "🪩", "#7c3aed", "#ec4899"),
      makePlaylist("ny", 2, "Desi New Year Bash", "Bollywood, Punjabi & South hits", "Bollywood Punjabi New Year party songs", "🎆", "#f59e0b", "#ef4444"),
      makePlaylist("ny", 3, "Fresh Start Mornings", "Uplifting songs for day one", "uplifting feel good morning pop hits", "🌅", "#0ea5e9", "#8b5cf6"),
      makePlaylist("ny", 4, "Best Throwbacks", "Biggest chart-toppers to replay", "biggest pop hits best songs playlist", "🏆", "#10b981", "#f59e0b"),
    ],
  },
  {
    id: "sankranti-pongal",
    tier: 1,
    window: [1, 11, 1, 17],
    badge: "Harvest Festival",
    title: "Sankranti, Pongal & Lohri",
    subtitle: "Joyful harvest rhythms, folk beats, and festive family classics.",
    emoji: "🪁",
    accentFrom: "#f59e0b",
    accentTo: "#ea580c",
    playlists: [
      makePlaylist("sankranti", 1, "Telugu Sankranti Hits", "Festive Tollywood melodies", "Telugu Sankranti festive songs", "🌾", "#f59e0b", "#dc2626"),
      makePlaylist("sankranti", 2, "Tamil Pongal Beats", "Celebration hits & folk vibes", "Tamil Pongal celebration songs", "🍯", "#ea580c", "#16a34a"),
      makePlaylist("sankranti", 3, "Lohri Punjabi Bhangra", "Bonfire dhol & party tracks", "Lohri Punjabi bhangra party songs", "🔥", "#b91c1c", "#f59e0b"),
      makePlaylist("sankranti", 4, "Festive Classics", "Evergreen Indian harvest songs", "Indian festival celebration songs", "☀️", "#eab308", "#7c3aed"),
    ],
  },
  {
    id: "republic-day",
    tier: 1,
    window: [1, 24, 1, 27],
    badge: "National Day",
    title: "Republic Day India",
    subtitle: "Timeless patriotic anthems and inspiring orchestral scores.",
    emoji: "🇮🇳",
    accentFrom: "#f97316",
    accentTo: "#16a34a",
    playlists: [
      makePlaylist("rep", 1, "Patriotic Anthems", "Classic songs that unite India", "Hindi patriotic songs classics", "🎺", "#f97316", "#16a34a"),
      makePlaylist("rep", 2, "Desh Bhakti Reloaded", "Modern inspiring anthems", "modern Indian patriotic songs", "✨", "#2563eb", "#f97316"),
      makePlaylist("rep", 3, "Regional Pride", "Telugu, Tamil & Malayalam pride", "Telugu Tamil patriotic songs", "🎶", "#16a34a", "#eab308"),
      makePlaylist("rep", 4, "Acoustic Vande Mataram", "Soulful instrumental tributes", "Indian patriotic instrumental flute", "🪈", "#0ea5e9", "#22c55e"),
    ],
  },
  {
    id: "valentines",
    tier: 2,
    window: [2, 7, 2, 15],
    badge: "Special Occasion",
    title: "Valentine's Week",
    subtitle: "Love ballads, late-night slow jams, and timeless duets.",
    emoji: "❤️",
    accentFrom: "#e11d48",
    accentTo: "#a855f7",
    playlists: [
      makePlaylist("val", 1, "Timeless Love Songs", "Evergreen romantic hits", "best romantic love songs english", "💕", "#e11d48", "#db2777"),
      makePlaylist("val", 2, "Bollywood Romance", "Soulful Hindi love duets", "best Bollywood romantic songs", "🌹", "#be123c", "#f43f5e"),
      makePlaylist("val", 3, "South Love Melodies", "Telugu, Tamil & Malayalam love", "Telugu Tamil romantic melody songs", "💞", "#9333ea", "#ec4899"),
      makePlaylist("val", 4, "Late Night Slow Jams", "Warm R&B and cozy acoustics", "late night romantic R&B slow jams", "🌙", "#6d28d9", "#be185d"),
    ],
  },
  {
    id: "womens-day",
    tier: 2,
    window: [3, 6, 3, 9],
    badge: "Global Day",
    title: "International Women's Day",
    subtitle: "Celebrating trailblazing female voices and empowering anthems.",
    emoji: "💜",
    accentFrom: "#9333ea",
    accentTo: "#ec4899",
    playlists: [
      makePlaylist("wd", 1, "Women Who Lead", "Iconic female pop anthems", "female empowerment pop anthems", "👑", "#9333ea", "#ec4899"),
      makePlaylist("wd", 2, "Shreya, Sunidhi & More", "Queens of Indian playback", "Shreya Ghoshal Sunidhi Chauhan hits", "🎤", "#7c3aed", "#f43f5e"),
      makePlaylist("wd", 3, "Indie Women Voices", "Dreamy singer-songwriter gems", "indie female singer songwriter hits", "🎸", "#a855f7", "#06b6d4"),
      makePlaylist("wd", 4, "Bold & Unstoppable", "High-energy confidence hits", "empowering upbeat songs women", "⚡", "#ec4899", "#f59e0b"),
    ],
  },
  {
    id: "earth-day",
    tier: 2,
    window: [4, 20, 4, 23],
    badge: "Global Day",
    title: "Earth Day",
    subtitle: "Organic acoustics, nature soundscapes, and mindful melodies.",
    emoji: "🌍",
    accentFrom: "#15803d",
    accentTo: "#0284c7",
    playlists: [
      makePlaylist("earth", 1, "Organic Acoustic", "Stripped-back nature vibes", "calm acoustic indie folk songs", "🌿", "#15803d", "#10b981"),
      makePlaylist("earth", 2, "Ocean & Rain Chill", "Peaceful ambient instrumentals", "relaxing ambient nature piano music", "🌊", "#0284c7", "#06b6d4"),
      makePlaylist("earth", 3, "Songs for the Planet", "Thoughtful global anthems", "songs about nature earth peace", "🌎", "#16a34a", "#0ea5e9"),
      makePlaylist("earth", 4, "Mindful Mornings", "Gentle flutes and sunrise tunes", "calm morning instrumental music", "🌤️", "#059669", "#eab308"),
    ],
  },
  {
    id: "world-music-day",
    tier: 2,
    window: [6, 19, 6, 22],
    badge: "Global Celebration",
    title: "World Music & Yoga Day",
    subtitle: "Global grooves, peaceful mantras, and pure musical joy.",
    emoji: "🎵",
    accentFrom: "#6366f1",
    accentTo: "#14b8a6",
    playlists: [
      makePlaylist("wmd", 1, "Global Soundwaves", "Hits from every continent", "world music fusion global hits", "🌐", "#6366f1", "#14b8a6"),
      makePlaylist("wmd", 2, "Yoga & Calm Flow", "Peaceful flute & meditation", "relaxing yoga meditation flute music", "🧘", "#14b8a6", "#10b981"),
      makePlaylist("wmd", 3, "Iconic Live Sessions", "Magic on stage worldwide", "best live music performance acoustic", "🎸", "#8b5cf6", "#ec4899"),
      makePlaylist("wmd", 4, "Pure Instrumental", "Cinema & classical masterworks", "best orchestral instrumental music", "🎻", "#4f46e5", "#f59e0b"),
    ],
  },
  {
    id: "independence-day",
    tier: 1,
    window: [8, 12, 8, 17],
    badge: "National Day",
    title: "Independence Day India",
    subtitle: "Golden patriotic songs, freedom classics, and modern anthems.",
    emoji: "🇮🇳",
    accentFrom: "#f97316",
    accentTo: "#15803d",
    playlists: [
      makePlaylist("ind", 1, "Freedom Classics", "Evergreen Desh Bhakti hits", "Indian Independence Day patriotic songs", "🕊️", "#f97316", "#15803d"),
      makePlaylist("ind", 2, "AR Rahman Patriotism", "Soul-stirring masterpieces", "AR Rahman patriotic songs", "🎼", "#2563eb", "#16a34a"),
      makePlaylist("ind", 3, "Telugu & Tamil Pride", "Regional anthems of pride", "Telugu Tamil Desh Bhakti songs", "⭐", "#ea580c", "#10b981"),
      makePlaylist("ind", 4, "Rising India Mix", "Inspiring contemporary tracks", "inspiring Hindi motivational anthems", "🚀", "#0ea5e9", "#f97316"),
    ],
  },
  {
    id: "teachers-day",
    tier: 2,
    window: [9, 4, 9, 6],
    badge: "Special Day",
    title: "Teachers' Day",
    subtitle: "Warm nostalgia and inspiring songs for mentors and guides.",
    emoji: "📚",
    accentFrom: "#0284c7",
    accentTo: "#7c3aed",
    playlists: [
      makePlaylist("td", 1, "Inspiring Journeys", "Uplifting motivational tracks", "inspiring Hindi English songs", "✨", "#0284c7", "#7c3aed"),
      makePlaylist("td", 2, "School & College Days", "Sweet nostalgic memories", "Bollywood college nostalgia songs", "🎒", "#0ea5e9", "#f59e0b"),
      makePlaylist("td", 3, "Focus & Study Flow", "Soft lo-fi and piano", "lofi study focus instrumental beats", "🎧", "#4f46e5", "#06b6d4"),
      makePlaylist("td", 4, "Golden Classics", "Timeless melodies to treasure", "evergreen nostalgic classic songs", "🕰️", "#7c3aed", "#ec4899"),
    ],
  },
  {
    id: "halloween",
    tier: 1,
    window: [10, 27, 11, 2],
    badge: "Seasonal Festival",
    title: "Halloween Nights",
    subtitle: "Spooky bops, dark synthwave, and midnight party classics.",
    emoji: "🎃",
    accentFrom: "#ea580c",
    accentTo: "#581c87",
    playlists: [
      makePlaylist("hal", 1, "Halloween Party Hits", "Spooky classics & bangers", "Halloween party hits songs", "👻", "#ea580c", "#581c87"),
      makePlaylist("hal", 2, "Dark Synthwave", "Midnight neon thriller vibes", "dark synthwave retro horror vibes", "🦇", "#7c3aed", "#18181b"),
      makePlaylist("hal", 3, "Haunting Soundtracks", "Eerie cinematic film scores", "spooky movie soundtrack scores", "🕯️", "#9a3412", "#4c1d95"),
      makePlaylist("hal", 4, "Thriller Throwbacks", "Pop hits with a dark twist", "Thriller Halloween pop throwbacks", "🕸️", "#c2410c", "#be123c"),
    ],
  },
  {
    id: "christmas",
    tier: 1,
    window: [12, 18, 12, 26],
    badge: "Global Festival",
    title: "Merry Christmas",
    subtitle: "Cozy fireplace classics, pop carols, and winter warmth.",
    emoji: "🎄",
    accentFrom: "#dc2626",
    accentTo: "#15803d",
    playlists: [
      makePlaylist("xmas", 1, "Christmas Classics", "Evergreen holiday favorites", "classic Christmas holiday songs", "🎅", "#dc2626", "#15803d"),
      makePlaylist("xmas", 2, "Cozy Winter Acoustics", "Soft songs by the fire", "cozy acoustic Christmas winter songs", "☕", "#991b1b", "#d97706"),
      makePlaylist("xmas", 3, "Modern Holiday Pop", "Upbeat festive cheer", "modern pop Christmas hits", "🎁", "#16a34a", "#e11d48"),
      makePlaylist("xmas", 4, "Peaceful Carols", "Choir & piano serenity", "peaceful Christmas piano carols", "❄️", "#0284c7", "#dc2626"),
    ],
  },
];

// ── Tier 1 Movable Lunar / Solar Holidays (2026–2030) ──
const DATED_EVENTS: DatedEventDef[] = [
  {
    id: "maha-shivaratri",
    tier: 1,
    dates: ["2026-02-15", "2027-03-06", "2028-02-23", "2029-02-11", "2030-03-01"],
    daysBefore: 3,
    daysAfter: 1,
    badge: "Sacred Festival",
    title: "Maha Shivaratri",
    subtitle: "Powerful Shiva chants, serene stotrams, and devotional tracks.",
    emoji: "🔱",
    accentFrom: "#4338ca",
    accentTo: "#0ea5e9",
    playlists: [
      makePlaylist("shiva", 1, "Shiva Tandav & Chants", "Energizing sacred chants", "Shiva Tandav Stotram devotional songs", "🕉️", "#4338ca", "#0ea5e9"),
      makePlaylist("shiva", 2, "Peaceful Devotion", "Calm midnight meditation", "calm Lord Shiva bhajans chants", "🌙", "#312e81", "#6366f1"),
      makePlaylist("shiva", 3, "Telugu & Tamil Shiva", "Regional devotional classics", "Telugu Tamil Shiva devotional songs", "✨", "#0284c7", "#7c3aed"),
      makePlaylist("shiva", 4, "Sacred Instrumentals", "Deep bansuri & tanpura", "meditative flute Shiva instrumental", "🪈", "#0f766e", "#3b82f6"),
    ],
  },
  {
    id: "holi",
    tier: 1,
    dates: ["2026-03-04", "2027-03-22", "2028-03-11", "2029-03-01", "2030-03-20"],
    daysBefore: 4,
    daysAfter: 2,
    badge: "Festival of Colors",
    title: "Happy Holi",
    subtitle: "High-energy color anthems, dhol beats, and Bollywood classics.",
    emoji: "🎨",
    accentFrom: "#ec4899",
    accentTo: "#f59e0b",
    playlists: [
      makePlaylist("holi", 1, "Bollywood Holi Hits", "Iconic Balam Pichkari & more", "Bollywood Holi party songs hits", "🌈", "#ec4899", "#f59e0b"),
      makePlaylist("holi", 2, "Punjabi Color Beats", "Dance floor dhol energy", "Punjabi Holi dance party songs", "🥁", "#8b5cf6", "#06b6d4"),
      makePlaylist("holi", 3, "Evergreen Holi Classics", "Rang Barse & timeless jams", "classic old Holi Bollywood songs", "💛", "#f59e0b", "#ef4444"),
      makePlaylist("holi", 4, "Colorful Pop Party", "Bright global feel-good bops", "colorful upbeat party pop hits", "🎉", "#10b981", "#ec4899"),
    ],
  },
  {
    id: "eid",
    tier: 1,
    dates: [
      "2026-03-20", "2026-05-27",
      "2027-03-10", "2027-05-16",
      "2028-02-27", "2028-05-05",
      "2029-02-15", "2029-04-24",
      "2030-02-05", "2030-04-13",
    ],
    daysBefore: 3,
    daysAfter: 2,
    badge: "Festive Celebration",
    title: "Eid Mubarak",
    subtitle: "Soulful qawwalis, festive melodies, and warm celebration hits.",
    emoji: "🌙",
    accentFrom: "#059669",
    accentTo: "#eab308",
    playlists: [
      makePlaylist("eid", 1, "Eid Celebration Hits", "Joyful songs for family time", "Eid Mubarak celebration songs hits", "✨", "#059669", "#eab308"),
      makePlaylist("eid", 2, "Soulful Qawwalis", "Classic Sufi and timeless gems", "best Sufi qawwali songs", "🎶", "#0f766e", "#6366f1"),
      makePlaylist("eid", 3, "Festive Bollywood", "Warm celebratory favorites", "Bollywood Eid festive songs", "🌟", "#10b981", "#f59e0b"),
      makePlaylist("eid", 4, "Peaceful Reflections", "Calm oud & acoustic melodies", "peaceful oud acoustic instrumental", "🕌", "#047857", "#0ea5e9"),
    ],
  },
  {
    id: "ugadi-gudi-padwa",
    tier: 1,
    dates: ["2026-03-19", "2027-04-07", "2028-03-26", "2029-04-14", "2030-04-03"],
    daysBefore: 3,
    daysAfter: 1,
    badge: "New Year Festival",
    title: "Ugadi & Gudi Padwa",
    subtitle: "Fresh beginnings with Telugu, Kannada & Marathi festive music.",
    emoji: "🌿",
    accentFrom: "#16a34a",
    accentTo: "#f59e0b",
    playlists: [
      makePlaylist("ugadi", 1, "Telugu Ugadi Melodies", "Traditional & festive hits", "Telugu Ugadi festive songs", "🌸", "#16a34a", "#f59e0b"),
      makePlaylist("ugadi", 2, "Kannada Ugadi Vibes", "Joyful new-year classics", "Kannada Ugadi festive songs", "🌼", "#eab308", "#ea580c"),
      makePlaylist("ugadi", 3, "Marathi Gudi Padwa", "Vibrant dhol & festive tracks", "Marathi Gudi Padwa festive songs", "🎊", "#f97316", "#be123c"),
      makePlaylist("ugadi", 4, "Morning Classical", "Auspicious Carnatic & flute", "Carnatic morning auspicious flute", "🪈", "#059669", "#0284c7"),
    ],
  },
  {
    id: "ganesh-chaturthi",
    tier: 1,
    dates: ["2026-09-14", "2027-09-04", "2028-08-23", "2029-09-11", "2030-09-01"],
    daysBefore: 3,
    daysAfter: 4,
    badge: "Grand Festival",
    title: "Ganesh Chaturthi",
    subtitle: "Uplifting Bappa anthems, dhol-tasha energy, and devotional gems.",
    emoji: "🙏",
    accentFrom: "#ea580c",
    accentTo: "#dc2626",
    playlists: [
      makePlaylist("gan", 1, "Ganpati Bappa Anthems", "Deva Shree Ganesha & more", "Ganesh Chaturthi Bollywood songs", "🥁", "#ea580c", "#dc2626"),
      makePlaylist("gan", 2, "Marathi Dhol Tasha", "High-energy procession beats", "Marathi Ganpati dhol tasha songs", "🔥", "#c2410c", "#eab308"),
      makePlaylist("gan", 3, "Telugu & Tamil Vinayaka", "South devotional classics", "Telugu Tamil Vinayaka Chavithi songs", "🌺", "#be123c", "#f97316"),
      makePlaylist("gan", 4, "Evening Aarti & Peace", "Serene devotional chants", "Ganesh aarti peaceful bhajans", "🪔", "#b45309", "#7c3aed"),
    ],
  },
  {
    id: "navratri-dussehra",
    tier: 1,
    dates: ["2026-10-19", "2027-10-09", "2028-09-27", "2029-10-16", "2030-10-05"],
    daysBefore: 7,
    daysAfter: 2,
    badge: "9 Nights Festival",
    title: "Navratri & Dussehra",
    subtitle: "Non-stop Garba, Dandiya, Devi chants, and festive celebrations.",
    emoji: "💃",
    accentFrom: "#db2777",
    accentTo: "#f59e0b",
    playlists: [
      makePlaylist("nav", 1, "Non-Stop Garba & Dandiya", "Dance through all 9 nights", "Navratri Garba Dandiya non stop songs", "🥢", "#db2777", "#f59e0b"),
      makePlaylist("nav", 2, "Bollywood Dandiya Hits", "Modern festive bangers", "Bollywood Navratri Dandiya hits", "✨", "#9333ea", "#ec4899"),
      makePlaylist("nav", 3, "Devi Maa Aarti & Chants", "Powerful devotional scores", "Navratri Devi aarti bhajan songs", "🪔", "#ea580c", "#dc2626"),
      makePlaylist("nav", 4, "Dussehra Celebration", "Triumphant festive classics", "Dussehra festive songs India", "🏹", "#f59e0b", "#16a34a"),
    ],
  },
  {
    id: "diwali",
    tier: 1,
    dates: ["2026-11-08", "2027-10-29", "2028-10-17", "2029-11-05", "2030-10-26"],
    daysBefore: 6,
    daysAfter: 3,
    badge: "Festival of Lights",
    title: "Happy Diwali",
    subtitle: "Sparkling party anthems, golden classics, and cozy festive vibes.",
    emoji: "🪔",
    accentFrom: "#f59e0b",
    accentTo: "#7c3aed",
    playlists: [
      makePlaylist("diwali", 1, "Diwali Party Bangers", "Bollywood & Punjabi dance hits", "Diwali party Bollywood Punjabi hits", "🎆", "#f59e0b", "#ec4899"),
      makePlaylist("diwali", 2, "South Diwali Hits", "Telugu, Tamil & Kannada festive", "Telugu Tamil Diwali festive songs", "✨", "#ea580c", "#eab308"),
      makePlaylist("diwali", 3, "Golden Diwali Classics", "Timeless family celebration jams", "classic Diwali celebration songs", "🪔", "#b45309", "#dc2626"),
      makePlaylist("diwali", 4, "Evening Lights Chill", "Soft acoustics & festive glow", "peaceful evening Indian acoustic music", "🕯️", "#7c3aed", "#f59e0b"),
    ],
  },
];

function isInFixedWindow(month: number, day: number, [sm, sd, em, ed]: [number, number, number, number]): boolean {
  const cur = month * 100 + day;
  const start = sm * 100 + sd;
  const end = em * 100 + ed;
  if (start <= end) {
    return cur >= start && cur <= end;
  }
  // Wraps across year boundary (e.g., Dec 26 – Jan 5)
  return cur >= start || cur <= end;
}

function isNearDatedEvent(todayMs: number, dateStr: string, before: number, after: number): boolean {
  const target = new Date(`${dateStr}T00:00:00`).getTime();
  if (Number.isNaN(target)) return false;
  const diffDays = (todayMs - target) / (1000 * 60 * 60 * 24);
  return diffDays >= -before && diffDays <= after;
}

function getSeasonMeta(month: number): { name: string; emoji: string; from: string; to: string; query: string } {
  if (month >= 6 && month <= 9) {
    return { name: "Monsoon Melodies", emoji: "🌧️", from: "#0284c7", to: "#475569", query: "monsoon rain romantic melody songs" };
  }
  if (month >= 3 && month <= 5) {
    return { name: "Summer Roadtrip", emoji: "☀️", from: "#f59e0b", to: "#0ea5e9", query: "summer upbeat roadtrip hits" };
  }
  if (month === 10 || month === 11) {
    return { name: "Autumn Chill", emoji: "🍂", from: "#c2410c", to: "#7c3aed", query: "cozy autumn indie chill songs" };
  }
  return { name: "Winter Nights", emoji: "❄️", from: "#4f46e5", to: "#0ea5e9", query: "cozy winter night chill acoustic songs" };
}

function getDailyMoment(date: Date): ActiveOccasion {
  const dow = date.getDay(); // 0=Sun .. 6=Sat
  const season = getSeasonMeta(date.getMonth() + 1);
  const dailyMap: Record<number, { title: string; subtitle: string; emoji: string; from: string; to: string; q1: string; q2: string; q3: string }> = {
    0: {
      title: "Sunday Slow & Cozy",
      subtitle: "Warm coffee acoustics, golden classics, and unhurried vibes.",
      emoji: "☕",
      from: "#b45309",
      to: "#6d28d9",
      q1: "Sunday morning acoustic chill songs",
      q2: "relaxing soulful Hindi English melodies",
      q3: "soft piano cafe jazz instrumental",
    },
    1: {
      title: "Monday Motivation",
      subtitle: "Fresh focus beats and energy boosts to kick off the week.",
      emoji: "⚡",
      from: "#2563eb",
      to: "#7c3aed",
      q1: "Monday motivation upbeat hits",
      q2: "deep focus instrumental study beats",
      q3: "energetic workout gym songs",
    },
    2: {
      title: "Acoustic Tuesday",
      subtitle: "Stripped-back vocals, unplugged sessions, and indie gems.",
      emoji: "🎸",
      from: "#0d9488",
      to: "#4f46e5",
      q1: "best unplugged acoustic cover songs",
      q2: "indie singer songwriter chill hits",
      q3: "soft romantic acoustic melodies",
    },
    3: {
      title: "Midweek Energy",
      subtitle: "Power through Wednesday with crisp grooves and feel-good hits.",
      emoji: "🚀",
      from: "#7c3aed",
      to: "#ec4899",
      q1: "feel good upbeat pop hits",
      q2: "high energy Punjabi Bollywood hits",
      q3: "electronic dance groove workout",
    },
    4: {
      title: "Throwback Thursday",
      subtitle: "Rewind to 90s, 2000s, and 2010s anthems you still know by heart.",
      emoji: "📼",
      from: "#db2777",
      to: "#f59e0b",
      q1: "best 2000s pop throwback hits",
      q2: "90s Bollywood evergreen hits",
      q3: "2000s Telugu Tamil classic hits",
    },
    5: {
      title: "New Music Friday",
      subtitle: "Brand-new drops, fresh remixes, and weekend warm-up tracks.",
      emoji: "🔥",
      from: "#e11d48",
      to: "#7c3aed",
      q1: "new music Friday latest hits",
      q2: "latest Indian new release songs",
      q3: "Friday night weekend party hits",
    },
    6: {
      title: "Saturday Night Party",
      subtitle: "Club anthems, long-drive singalongs, and electric late-night vibes.",
      emoji: "🪩",
      from: "#9333ea",
      to: "#f59e0b",
      q1: "Saturday night party dance hits",
      q2: "Bollywood Punjabi club party songs",
      q3: "late night highway drive songs",
    },
  };

  const d = dailyMap[dow] || dailyMap[0];
  return {
    id: `daily-${dow}`,
    tier: 3,
    badge: "Today's Moment",
    title: d.title,
    subtitle: d.subtitle,
    emoji: d.emoji,
    accentFrom: d.from,
    accentTo: d.to,
    playlists: [
      makePlaylist(`d${dow}`, 1, d.title, "Handpicked for right now", d.q1, d.emoji, d.from, d.to),
      makePlaylist(`d${dow}`, 2, "Desi Mood Mix", "Hindi, Telugu, Tamil & more", d.q2, "🎵", "#7c3aed", "#ec4899"),
      makePlaylist(`d${dow}`, 3, "Vibe Switch", "Alternate mood for today", d.q3, "✨", "#0ea5e9", "#6366f1"),
      makePlaylist(`d${dow}`, 4, season.name, "Curated for this season", season.query, season.emoji, season.from, season.to),
    ],
  };
}

export function getActiveOccasion(date: Date = new Date()): ActiveOccasion {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const todayMidnight = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const year = date.getFullYear();

  // Priority 1: Tier 1 movable lunar/solar holidays
  for (const ev of DATED_EVENTS) {
    if (ev.tier === 1 && ev.dates.some((ds) => isNearDatedEvent(todayMidnight, ds, ev.daysBefore ?? 4, ev.daysAfter ?? 2))) {
      return {
        id: ev.id,
        tier: ev.tier,
        badge: ev.badge,
        title: ev.title,
        subtitle: ev.subtitle,
        emoji: ev.emoji,
        accentFrom: ev.accentFrom,
        accentTo: ev.accentTo,
        playlists: ev.playlists,
      };
    }
  }

  // Priority 2: Tier 1 fixed-date holidays (append year for New Year)
  for (const ev of FIXED_EVENTS) {
    if (ev.tier === 1 && isInFixedWindow(month, day, ev.window)) {
      const displayTitle = ev.id === "new-year" ? `${ev.title} ${month === 1 ? year : year + 1}` : ev.title;
      return {
        id: ev.id,
        tier: ev.tier,
        badge: ev.badge,
        title: displayTitle,
        subtitle: ev.subtitle,
        emoji: ev.emoji,
        accentFrom: ev.accentFrom,
        accentTo: ev.accentTo,
        playlists: ev.playlists,
      };
    }
  }

  // Priority 3: Tier 2 global & cultural observance days
  for (const ev of FIXED_EVENTS) {
    if (ev.tier === 2 && isInFixedWindow(month, day, ev.window)) {
      return {
        id: ev.id,
        tier: ev.tier,
        badge: ev.badge,
        title: ev.title,
        subtitle: ev.subtitle,
        emoji: ev.emoji,
        accentFrom: ev.accentFrom,
        accentTo: ev.accentTo,
        playlists: ev.playlists,
      };
    }
  }

  // Priority 4: Guaranteed everyday moment + season fallback (365 days/year!)
  return getDailyMoment(date);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function generateOccasionCoverSvg(pl: OccasionPlaylist): string {
  const safeTitle = escapeXml(pl.title.length > 26 ? `${pl.title.slice(0, 25)}…` : pl.title);
  const safeSub = escapeXml(pl.subtitle.length > 34 ? `${pl.subtitle.slice(0, 33)}…` : pl.subtitle);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <defs>
      <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${pl.accentFrom}"/>
        <stop offset="100%" stop-color="${pl.accentTo}"/>
      </linearGradient>
      <radialGradient id="r" cx="82%" cy="18%" r="55%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.30"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="512" height="512" fill="url(#g)"/>
    <rect width="512" height="512" fill="url(#r)"/>
    <circle cx="420" cy="96" r="140" fill="#ffffff" fill-opacity="0.08"/>
    <circle cx="80" cy="440" r="170" fill="#000000" fill-opacity="0.16"/>
    <text x="42" y="138" font-size="88">${escapeXml(pl.emoji)}</text>
    <text x="42" y="392" font-family="Inter,Segoe UI,Arial,sans-serif" font-weight="900" font-size="38" fill="#ffffff">${safeTitle}</text>
    <text x="42" y="438" font-family="Inter,Segoe UI,Arial,sans-serif" font-weight="600" font-size="22" fill="rgba(255,255,255,0.85)">${safeSub}</text>
    <text x="42" y="480" font-family="Inter,Segoe UI,Arial,sans-serif" font-weight="800" font-size="14" letter-spacing="3" fill="rgba(255,255,255,0.65)">AEROMUSIC MOMENTS</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
