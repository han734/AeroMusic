const colorCache = new Map<string, string>();

/**
 * Lightweight dominant RGB extractor for album artwork ambience (Apple Music style).
 * Returns an "r, g, b" string suitable for rgba(...) gradients, or null if CORS blocks canvas read.
 */
export function extractDominantColor(imageUrl?: string | null): Promise<string | null> {
  if (!imageUrl) return Promise.resolve(null);
  const cached = colorCache.get(imageUrl);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.referrerPolicy = "no-referrer";
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = 24;
          canvas.height = 24;
          const ctx = canvas.getContext("2d");
          if (!ctx) return resolve(null);
          ctx.drawImage(img, 0, 0, 24, 24);
          const data = ctx.getImageData(0, 0, 24, 24).data;
          let r = 0, g = 0, b = 0, count = 0;
          for (let i = 0; i < data.length; i += 4) {
            const pr = data[i], pg = data[i + 1], pb = data[i + 2], pa = data[i + 3];
            if (pa < 128) continue;
            // Skip near-black and near-white pixels for richer ambient tint
            const luma = 0.299 * pr + 0.587 * pg + 0.114 * pb;
            if (luma < 22 || luma > 235) continue;
            r += pr;
            g += pg;
            b += pb;
            count++;
          }
          if (count === 0) return resolve(null);
          const rgb = `${Math.round(r / count)}, ${Math.round(g / count)}, ${Math.round(b / count)}`;
          if (colorCache.size > 80) colorCache.clear();
          colorCache.set(imageUrl, rgb);
          resolve(rgb);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = imageUrl;
    } catch {
      resolve(null);
    }
  });
}
