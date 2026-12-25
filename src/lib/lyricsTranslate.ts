// Client-side fallback for lyrics Romanization (Karaoke) and Translation.
// Used whenever the cloud server (e.g. Render) returns null because its datacenter IP
// is throttled by Google Translate — calling from the user's own device IP works seamlessly.

const LANG_MAP: Record<string, string> = {
  french: "fr",
  spanish: "es",
  hindi: "hi",
  japanese: "ja",
  german: "de",
  italian: "it",
  korean: "ko",
  tamil: "ta",
  telugu: "te",
  malayalam: "ml",
  english: "en",
  vietnamese: "vi",
  portuguese: "pt",
  arabic: "ar",
};

export async function translateLyricsClientFallback(
  lyrics: string,
  translateTo: string
): Promise<string | null> {
  if (!lyrics || !translateTo) return null;

  const lower = translateTo.toLowerCase();
  const isRomanize = ["romanized", "romanize", "karaoke", "transliterate"].includes(lower);
  const langCode = isRomanize ? "en" : LANG_MAP[lower] || translateTo;

  const rawLines = lyrics.split("\n");
  const parsed = rawLines.map((line) => {
    const trimmed = line.trim();
    const lrcMatch = trimmed.match(/^(\[\d{2,}:\d{2}(?:[.:]\d{2,3})?\])\s*(.*)$/);
    if (lrcMatch) {
      return { prefix: lrcMatch[1] + " ", text: lrcMatch[2].trim(), keepAsIs: false };
    }
    if (!trimmed || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
      return { prefix: "", text: trimmed, keepAsIs: true };
    }
    return { prefix: "", text: trimmed, keepAsIs: false };
  });

  const translatableIndices: number[] = [];
  parsed.forEach((p, idx) => {
    if (!p.keepAsIs && p.text.length > 0) translatableIndices.push(idx);
  });
  if (translatableIndices.length === 0) return null;

  const translatedLines = new Map<number, string>();
  const chunkSize = 20;
  for (let i = 0; i < translatableIndices.length; i += chunkSize) {
    const batchIdx = translatableIndices.slice(i, i + chunkSize);
    const batchText = batchIdx.map((idx) => parsed[idx].text).join("\n");
    try {
      const url = isRomanize
        ? `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=rm&q=${encodeURIComponent(batchText)}`
        : `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(langCode)}&dt=t&q=${encodeURIComponent(batchText)}`;
      const res = await fetch(url);
      if (!res.ok) continue;
      const data: any = await res.json();
      if (Array.isArray(data?.[0])) {
        const joined = data[0]
          .map((x: any) => (isRomanize ? x?.[3] || x?.[2] || x?.[0] || "" : x?.[0] || ""))
          .join("");
        const splitOut = joined.split("\n");
        batchIdx.forEach((origIdx, offset) => {
          translatedLines.set(origIdx, (splitOut[offset] || parsed[origIdx].text).trim());
        });
      }
    } catch {
      // Ignore single-batch network error and continue
    }
  }

  if (translatedLines.size === 0) return null;

  const rebuilt = parsed.map((p, idx) => {
    if (p.keepAsIs) return p.text;
    return `${p.prefix}${translatedLines.get(idx) ?? p.text}`;
  });

  const header = isRomanize ? "[Romanized (Karaoke)]" : `[Translated to ${translateTo}]`;
  return `${header}\n\n${rebuilt.join("\n")}`;
}
