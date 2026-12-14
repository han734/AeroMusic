import React, { useState, useRef, useEffect } from "react";
import { X, Share2, Download, Copy, Check, ExternalLink, Sparkles, Instagram, MessageCircle } from "lucide-react";
import { Track } from "../types";

interface ShareSongModalProps {
  isOpen: boolean;
  onClose: () => void;
  track: Track | null;
  roomId?: string | null;
}

export default function ShareSongModal({
  isOpen,
  onClose,
  track,
  roomId
}: ShareSongModalProps) {
  const [activeTab, setActiveTab] = useState<"instagram" | "whatsapp" | "link">("instagram");
  const [copied, setCopied] = useState(false);
  const [generatingCard, setGeneratingCard] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [cardDataUrl, setCardDataUrl] = useState<string>("");

  useEffect(() => {
    if (!isOpen || !track) {
      setCardDataUrl("");
      return;
    }

    // Generate high-resolution 1080x1920 Instagram Story Card on Canvas
    const generateStoryCard = async () => {
      setGeneratingCard(true);
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = 1920;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        setGeneratingCard(false);
        return;
      }

      // 1. Draw rich gradient background
      const bgGrad = ctx.createLinearGradient(0, 0, 0, 1920);
      bgGrad.addColorStop(0, "#0c0a1a");
      bgGrad.addColorStop(0.35, "#170f32");
      bgGrad.addColorStop(0.65, "#0d091e");
      bgGrad.addColorStop(1, "#05040a");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, 1080, 1920);

      // Subtle dynamic glow orbs
      const orbGrad = ctx.createRadialGradient(540, 800, 50, 540, 800, 600);
      orbGrad.addColorStop(0, "rgba(139, 92, 246, 0.28)");
      orbGrad.addColorStop(0.5, "rgba(99, 102, 241, 0.12)");
      orbGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = orbGrad;
      ctx.fillRect(0, 0, 1080, 1920);

      // Top Badge
      ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
      roundRect(ctx, 360, 160, 360, 64, 32);
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
      ctx.lineWidth = 2;
      roundRect(ctx, 360, 160, 360, 64, 32);
      ctx.stroke();

      ctx.font = "bold 24px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
      ctx.fillStyle = "#c4b5fd";
      ctx.textAlign = "center";
      ctx.fillText("NOW STREAMING", 540, 202);

      // 2. Draw Artwork with rounded corners and drop shadow
      const artSize = 720;
      const artX = (1080 - artSize) / 2;
      const artY = 320;

      // Draw shadow
      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
      ctx.shadowBlur = 60;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 30;
      ctx.fillStyle = "#1e1b4b";
      roundRect(ctx, artX, artY, artSize, artSize, 40);
      ctx.fill();
      ctx.restore();

      // Load Artwork Image
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.referrerPolicy = "no-referrer";
      img.src = track.thumbnail || "";

      await new Promise((resolve) => {
        img.onload = () => {
          ctx.save();
          roundRect(ctx, artX, artY, artSize, artSize, 40);
          ctx.clip();
          ctx.drawImage(img, artX, artY, artSize, artSize);
          ctx.restore();
          resolve(true);
        };
        img.onerror = () => {
          // Fallback colored card
          ctx.save();
          roundRect(ctx, artX, artY, artSize, artSize, 40);
          ctx.clip();
          const placeholderGrad = ctx.createLinearGradient(artX, artY, artX + artSize, artY + artSize);
          placeholderGrad.addColorStop(0, "#4c1d95");
          placeholderGrad.addColorStop(1, "#1e1b4b");
          ctx.fillStyle = placeholderGrad;
          ctx.fillRect(artX, artY, artSize, artSize);
          ctx.restore();
          resolve(true);
        };
      });

      // 3. Song Details
      // Song Title
      ctx.font = "bold 58px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      const title = track.title.length > 32 ? track.title.substring(0, 30) + "..." : track.title;
      ctx.fillText(title, 540, 1170);

      // Artist Name
      ctx.font = "600 36px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
      ctx.fillStyle = "#a78bfa";
      const artist = track.artist.length > 40 ? track.artist.substring(0, 38) + "..." : track.artist;
      ctx.fillText(artist, 540, 1235);

      // Album
      if (track.album && track.album !== track.title) {
        ctx.font = "400 28px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
        ctx.fillStyle = "#71717a";
        const album = track.album.length > 44 ? track.album.substring(0, 42) + "..." : track.album;
        ctx.fillText(album, 540, 1290);
      }

      // 4. Equalizer Waveform Graphic
      const barCount = 28;
      const barSpacing = 8;
      const totalWaveWidth = barCount * 8 + (barCount - 1) * barSpacing;
      let startWaveX = (1080 - totalWaveWidth) / 2;
      const waveY = 1380;

      const heights = [28, 44, 68, 52, 92, 110, 80, 56, 40, 68, 98, 120, 105, 84, 60, 44, 82, 112, 130, 94, 72, 48, 70, 96, 68, 50, 38, 24];

      for (let i = 0; i < barCount; i++) {
        const h = heights[i % heights.length];
        const barGrad = ctx.createLinearGradient(0, waveY - h / 2, 0, waveY + h / 2);
        barGrad.addColorStop(0, "#a855f7");
        barGrad.addColorStop(1, "#6366f1");
        ctx.fillStyle = barGrad;
        roundRect(ctx, startWaveX + i * (8 + barSpacing), waveY - h / 2, 8, h, 4);
        ctx.fill();
      }

      // 5. Co-Listening Notice (if active)
      if (roomId) {
        ctx.fillStyle = "rgba(168, 85, 247, 0.15)";
        roundRect(ctx, 240, 1530, 600, 68, 34);
        ctx.fill();
        ctx.strokeStyle = "rgba(168, 85, 247, 0.4)";
        ctx.lineWidth = 2;
        roundRect(ctx, 240, 1530, 600, 68, 34);
        ctx.stroke();

        ctx.font = "bold 26px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
        ctx.fillStyle = "#e9d5ff";
        ctx.textAlign = "center";
        ctx.fillText(`🎧 LIVE ROOM: ${roomId.toUpperCase()}`, 540, 1574);
      }

      // 6. Bottom Brand Watermark
      const footerY = 1750;
      // Brand pill
      ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
      roundRect(ctx, 350, footerY - 45, 380, 72, 36);
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
      ctx.lineWidth = 1.5;
      roundRect(ctx, 350, footerY - 45, 380, 72, 36);
      ctx.stroke();

      ctx.font = "bold 30px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.fillText("AeroMusic", 515, footerY + 3);

      ctx.font = "bold 20px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
      ctx.fillStyle = "#a855f7";
      ctx.fillText("PRO", 640, footerY + 1);

      try {
        const url = canvas.toDataURL("image/png");
        setCardDataUrl(url);
      } catch (e) {
        console.warn("Canvas toDataURL failed:", e);
      }
      setGeneratingCard(false);
    };

    generateStoryCard();
  }, [isOpen, track, roomId]);

  if (!isOpen || !track) return null;

  const getShareText = () => {
    let text = `🎶 Listening to *${track.title}* by *${track.artist}* on AeroMusic!`;
    if (track.album && track.album !== track.title) {
      text += `\n💿 Album: ${track.album}`;
    }
    if (roomId) {
      text += `\n🎧 Join my live Co-Listening session: https://aeromusic.app/room/${roomId}`;
    } else {
      text += `\n▶️ Stream now on AeroMusic: https://aeromusic.app`;
    }
    return text;
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(getShareText());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (_) {}
  };

  const handleShareWhatsApp = () => {
    const text = encodeURIComponent(getShareText());
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const url = isMobile
      ? `whatsapp://send?text=${text}`
      : `https://api.whatsapp.com/send?text=${text}`;
    window.open(url, "_blank");
  };

  const handleDownloadStoryCard = () => {
    if (!cardDataUrl) return;
    const cleanFilename = `${track.title.replace(/[^a-zA-Z0-9]/g, "_")}_AeroMusic_Story.png`;
    const a = document.createElement("a");
    a.href = cardDataUrl;
    a.download = cleanFilename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleNativeShare = async () => {
    if (!cardDataUrl) return;
    try {
      if (navigator.share) {
        // Convert dataURL to File for native share
        const res = await fetch(cardDataUrl);
        const blob = await res.blob();
        const file = new File([blob], `${track.title}_Story.png`, { type: "image/png" });

        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: `${track.title} - ${track.artist}`,
            text: getShareText()
          });
          return;
        }
      }
    } catch (e) {
      // Fallback to download
    }
    handleDownloadStoryCard();
  };

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in">
      <div 
        className="bg-zinc-950 border border-zinc-800/80 rounded-3xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl relative text-white"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="px-6 py-4 border-b border-zinc-800/60 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-violet-500/10 border border-violet-500/20 flex items-center justify-center text-violet-400">
              <Share2 size={16} />
            </div>
            <div>
              <h3 className="font-bold text-sm text-zinc-100">Share Track</h3>
              <p className="text-[11px] text-zinc-400 truncate max-w-[260px] sm:max-w-sm">
                {track.title} • {track.artist}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-zinc-900 text-zinc-400 hover:text-white transition"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-1 px-6 pt-3 shrink-0">
          <button
            onClick={() => setActiveTab("instagram")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
              activeTab === "instagram"
                ? "bg-gradient-to-r from-fuchsia-600/20 to-pink-600/20 text-pink-300 border border-pink-500/30"
                : "text-zinc-400 hover:text-white hover:bg-zinc-900"
            }`}
          >
            <Instagram size={14} className={activeTab === "instagram" ? "text-pink-400" : ""} />
            Instagram Story Card
          </button>
          <button
            onClick={() => setActiveTab("whatsapp")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
              activeTab === "whatsapp"
                ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                : "text-zinc-400 hover:text-white hover:bg-zinc-900"
            }`}
          >
            <MessageCircle size={14} className={activeTab === "whatsapp" ? "text-emerald-400" : ""} />
            WhatsApp
          </button>
          <button
            onClick={() => setActiveTab("link")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
              activeTab === "link"
                ? "bg-violet-500/15 text-violet-300 border border-violet-500/30"
                : "text-zinc-400 hover:text-white hover:bg-zinc-900"
            }`}
          >
            <Copy size={14} className={activeTab === "link" ? "text-violet-400" : ""} />
            Copy Link
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto custom-scrollbar flex-1 flex flex-col items-center">
          {activeTab === "instagram" && (
            <div className="w-full flex flex-col items-center gap-4">
              {/* 9:16 Story Card Mockup Preview */}
              <div className="relative w-[210px] h-[373px] sm:w-[240px] sm:h-[426px] rounded-2xl overflow-hidden border border-zinc-700/60 shadow-2xl bg-zinc-900 shrink-0">
                {cardDataUrl ? (
                  <img
                    src={cardDataUrl}
                    alt="Instagram Story Card"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-zinc-500">
                    <Sparkles size={24} className="animate-spin text-violet-400" />
                    <span className="text-[11px] font-mono">Rendering 9:16 Card...</span>
                  </div>
                )}
              </div>

              <p className="text-center text-xs text-zinc-400 max-w-sm">
                High-resolution 1080×1920 Story Card formatted for Instagram Stories, WhatsApp Status, and Snapchat.
              </p>

              {/* Action Buttons */}
              <div className="flex items-center gap-3 w-full max-w-sm">
                <button
                  onClick={handleNativeShare}
                  disabled={!cardDataUrl}
                  className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-pink-600 via-purple-600 to-indigo-600 hover:from-pink-500 hover:to-indigo-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-pink-600/20 active:scale-95 transition cursor-pointer disabled:opacity-50"
                >
                  <Instagram size={15} />
                  Share Story
                </button>
                <button
                  onClick={handleDownloadStoryCard}
                  disabled={!cardDataUrl}
                  className="py-3 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/60 text-zinc-200 font-semibold text-xs flex items-center gap-2 transition active:scale-95 cursor-pointer disabled:opacity-50"
                  title="Download Image"
                >
                  <Download size={15} />
                  Save
                </button>
              </div>
            </div>
          )}

          {activeTab === "whatsapp" && (
            <div className="w-full flex flex-col items-center gap-5">
              <div className="w-16 h-16 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
                <MessageCircle size={32} />
              </div>

              <div className="text-center space-y-1">
                <h4 className="font-bold text-base text-zinc-100">Send to WhatsApp</h4>
                <p className="text-xs text-zinc-400 max-w-sm">
                  Send this track with formatted bold title, artist, and live streaming link directly to your WhatsApp chats or Status.
                </p>
              </div>

              {/* Message Preview Box */}
              <div className="w-full max-w-md bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4 text-xs font-mono text-zinc-300 whitespace-pre-wrap leading-relaxed shadow-inner">
                {getShareText()}
              </div>

              <button
                onClick={handleShareWhatsApp}
                className="w-full max-w-md py-3.5 px-6 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 active:scale-95 transition cursor-pointer"
              >
                <MessageCircle size={17} />
                Open in WhatsApp
              </button>
            </div>
          )}

          {activeTab === "link" && (
            <div className="w-full flex flex-col items-center gap-5">
              <div className="w-16 h-16 rounded-2xl bg-violet-500/10 border border-violet-500/20 flex items-center justify-center text-violet-400">
                <Copy size={32} />
              </div>

              <div className="text-center space-y-1">
                <h4 className="font-bold text-base text-zinc-100">Copy Track Link</h4>
                <p className="text-xs text-zinc-400 max-w-sm">
                  Copy clean formatted details and direct playback URL to your clipboard.
                </p>
              </div>

              <div className="w-full max-w-md bg-zinc-900 border border-zinc-800 rounded-2xl p-4 flex items-center gap-3">
                <div className="min-w-0 flex-1 text-xs text-zinc-300 font-mono truncate">
                  https://aeromusic.app/track/{track.id}
                </div>
                <button
                  onClick={handleCopyText}
                  className={`py-2 px-3.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 shrink-0 ${
                    copied
                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                      : "bg-white text-black hover:bg-zinc-200"
                  }`}
                >
                  {copied ? (
                    <>
                      <Check size={14} />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy size={14} />
                      Copy
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Canvas helper for rounded rectangles
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  if (w < 2 * r) r = w / 2;
  if (h < 2 * r) r = h / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
