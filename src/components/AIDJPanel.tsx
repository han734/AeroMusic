import React, { useState, useEffect, useRef } from "react";
import { 
  Send, Mic, MicOff, Volume2, VolumeX, Play, Music, Settings, 
  Sparkles, Trash2, Sliders, ChevronDown, RefreshCw, Smile 
} from "lucide-react";
import { Track, UserProfile } from "../types";
import { aeroFetch } from "../lib/api";

interface Message {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
  curatedTracks?: Track[];
}

interface AIDJPanelProps {
  currentUser: UserProfile | null;
  onTrackSelect: (track: Track, context: Track[]) => void;
  theme: "dark" | "light";
}

export default function AIDJPanel({ currentUser, onTrackSelect, theme }: AIDJPanelProps) {
  const [messages, setMessages] = useState<Message[]>(() => {
    const saved = localStorage.getItem("aero-sara-chat-history");
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.warn("Failed to load chat history:", e);
      }
    }
    return [
      {
        id: "welcome",
        role: "assistant",
        content: "Hi! I'm Sara, your personal music companion. 🎧 I can help you find songs, create vibes, or just chat about music. What are you in the mood for today?",
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }
    ];
  });

  const [inputText, setInputText] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [apiError, setApiError] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [saveChatHistory, setSaveChatHistory] = useState<boolean>(() => {
    return localStorage.getItem("aero-sara-save-history") !== "false";
  });

  // Speech Synthesis (TTS) State
  const [isMuted, setIsMuted] = useState(() => {
    return localStorage.getItem("aero-sara-muted") === "true";
  });
  const [speechRate, setSpeechRate] = useState(1.0);
  const [speechPitch, setSpeechPitch] = useState(1.0);
  const [selectedVoiceName, setSelectedVoiceName] = useState<string>(() => {
    return localStorage.getItem("aero-sara-voice-name") || "";
  });
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);

  // Speech Recognition (STT) State
  const [isListening, setIsListening] = useState(false);
  const [alwaysOnVoice, setAlwaysOnVoice] = useState(() => {
    return localStorage.getItem("aero-sara-always-on") === "true";
  });

  const recognitionRef = useRef<any>(null);
  const recognitionActiveRef = useRef(false);
  const alwaysOnVoiceRef = useRef(alwaysOnVoice);
  const isGeneratingRef = useRef(isGenerating);
  const voiceTimerRef = useRef<any>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);

  // Sync references to prevent closure stales
  useEffect(() => {
    alwaysOnVoiceRef.current = alwaysOnVoice;
    localStorage.setItem("aero-sara-always-on", String(alwaysOnVoice));
  }, [alwaysOnVoice]);

  useEffect(() => {
    isGeneratingRef.current = isGenerating;
  }, [isGenerating]);

  useEffect(() => {
    localStorage.setItem("aero-sara-muted", String(isMuted));
  }, [isMuted]);

  useEffect(() => {
    localStorage.setItem("aero-sara-save-history", String(saveChatHistory));
    if (!saveChatHistory) {
      localStorage.removeItem("aero-sara-chat-history");
    } else {
      localStorage.setItem("aero-sara-chat-history", JSON.stringify(messages));
    }
  }, [saveChatHistory]);

  useEffect(() => {
    if (saveChatHistory) {
      localStorage.setItem("aero-sara-chat-history", JSON.stringify(messages));
    }
    scrollToBottom();
  }, [messages, saveChatHistory]);

  // Load available speech voices
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    
    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      setAvailableVoices(voices);
      
      // Auto-select a nice English voice (preferably female)
      if (!selectedVoiceName && voices.length > 0) {
        const preferred = voices.find(v => 
          v.name.toLowerCase().includes("google") && v.name.toLowerCase().includes("female") ||
          v.name.toLowerCase().includes("zira") || 
          v.name.toLowerCase().includes("natural") || 
          v.name.toLowerCase().includes("female") || 
          v.lang.startsWith("en")
        );
        if (preferred) {
          setSelectedVoiceName(preferred.name);
          localStorage.setItem("aero-sara-voice-name", preferred.name);
        }
      }
    };

    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
  }, [selectedVoiceName]);

  // TTS Speaker function
  const speakText = (text: string, overrideMute = false) => {
    if (isMuted && !overrideMute) return;
    if (!("speechSynthesis" in window)) return;

    try {
      window.speechSynthesis.cancel(); // Stop any current speech
      
      // Clean text: strip emojis, brackets, markdown syntax, track listings
      let cleanText = text
        .replace(/[*`#_\[\]\(\)]/g, "") // Strip markdown chars
        .replace(/[\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF]/g, ""); // Strip emojis
      
      // If the message contains track recommendation lists, speak only the intro
      if (cleanText.includes(":") && cleanText.indexOf(":") < 200) {
        const splitIdx = cleanText.indexOf(":");
        cleanText = cleanText.substring(0, splitIdx + 1) + " Check out the tracks listed on your screen!";
      }

      const utterance = new SpeechSynthesisUtterance(cleanText);
      if (selectedVoiceName) {
        const foundVoice = availableVoices.find(v => v.name === selectedVoiceName);
        if (foundVoice) utterance.voice = foundVoice;
      }
      utterance.rate = speechRate;
      utterance.pitch = speechPitch;
      window.speechSynthesis.speak(utterance);
    } catch (e) {
      console.error("Speech Synthesis Error:", e);
    }
  };

  // Initialize Speech Recognition once
  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const rec = new SpeechRecognition();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = "en-US";

      rec.onstart = () => {
        setIsListening(true);
        recognitionActiveRef.current = true;
      };

      rec.onresult = (event: any) => {
        let finalTranscript = "";
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript;
          }
        }
        if (finalTranscript) {
          setInputText(prev => {
            const separator = prev.endsWith(" ") || prev.length === 0 ? "" : " ";
            return prev + separator + finalTranscript;
          });
        }
      };

      rec.onerror = (event: any) => {
        console.error("Speech recognition error", event.error);
        recognitionActiveRef.current = false;
        setIsListening(false);
        if (event.error === "not-allowed") {
          setAlwaysOnVoice(false);
        }
      };

      rec.onend = () => {
        setIsListening(false);
        recognitionActiveRef.current = false;
        // Auto-restart if alwaysOnVoice is enabled and we are not generating an AI response
        if (alwaysOnVoiceRef.current && !isGeneratingRef.current) {
          if (voiceTimerRef.current) clearTimeout(voiceTimerRef.current);
          voiceTimerRef.current = setTimeout(() => {
            if (alwaysOnVoiceRef.current && !isGeneratingRef.current && !recognitionActiveRef.current && recognitionRef.current) {
              try {
                recognitionActiveRef.current = true;
                recognitionRef.current.start();
              } catch (err: any) {
                console.log("Speech recognition auto-restart skipped:", err);
                recognitionActiveRef.current = false;
              }
            }
          }, 400);
        }
      };

      recognitionRef.current = rec;
    }

    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch (e) {}
      }
      if (voiceTimerRef.current) clearTimeout(voiceTimerRef.current);
    };
  }, []);

  // Stop/Start listening based on generation status
  useEffect(() => {
    if (isGenerating) {
      if (recognitionActiveRef.current && recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch (e) {}
      }
    } else {
      if (alwaysOnVoice && !recognitionActiveRef.current && recognitionRef.current) {
        try {
          recognitionActiveRef.current = true;
          recognitionRef.current.start();
        } catch (e) {}
      }
    }
  }, [isGenerating, alwaysOnVoice]);

  const toggleListening = () => {
    if (!recognitionRef.current) {
      alert("Voice-to-text (Speech Recognition) is not supported in this browser. Please try Google Chrome or Microsoft Edge.");
      return;
    }

    if (isListening) {
      setAlwaysOnVoice(false);
      try {
        recognitionRef.current.stop();
      } catch (e) {}
    } else {
      setAlwaysOnVoice(true);
      try {
        recognitionActiveRef.current = true;
        recognitionRef.current.start();
      } catch (err: any) {
        console.error("Speech recognition start error", err);
      }
    }
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  const handleSendPrompt = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputText.trim() || isGenerating) return;

    const userQuery = inputText.trim();
    setInputText("");
    setApiError("");
    setIsGenerating(true);

    // Create User Message object
    const userMsg: Message = {
      id: Math.random().toString(),
      role: "user",
      content: userQuery,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages(prev => [...prev, userMsg]);

    try {
      // Load user preferences/stats to pass to Sara
      let preferredGenres: string[] = [];
      let recentPlaysSummary = "";
      try {
        const historyJson = localStorage.getItem("aero-playback-genre-history");
        if (historyJson) preferredGenres = JSON.parse(historyJson);

        const statsKey = currentUser?.username ? `aero-listening-stats_${currentUser.username}` : "aero-listening-stats_guest";
        const statsJson = localStorage.getItem(statsKey) || localStorage.getItem("aero-listening-stats");
        if (statsJson) {
          const stats = JSON.parse(statsJson);
          if (stats.songPlays) {
            const topSongs = Object.values(stats.songPlays)
              .sort((a: any, b: any) => (b.count || 0) - (a.count || 0))
              .slice(0, 3)
              .map((s: any) => {
                const title = s.title || s.track?.title || "Unknown";
                const artist = s.artist || s.track?.artist || "Unknown";
                return `"${title}" by ${artist}`;
              })
              .join(", ");
            if (topSongs) recentPlaysSummary = `User's top songs: ${topSongs}.`;
          }
        }
      } catch (e) {}

      const response = await aeroFetch("/api/dj/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: userQuery,
          sessionId: currentUser?.username || "guest",
          preferredGenres,
          tasteContext: recentPlaysSummary
        })
      });

      if (!response.ok) {
        throw new Error(`Server returned error code ${response.status}`);
      }

      const data = await response.json();
      if (!data.success) {
        throw new Error(data.error || "Failed to generate response.");
      }

      const assistantMsg: Message = {
        id: Math.random().toString(),
        role: "assistant",
        content: data.text || "I'm not sure what to say, but I'm locked into your groove!",
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        curatedTracks: data.curatedTracks || []
      };

      setMessages(prev => [...prev, assistantMsg]);
      
      // Auto-narrate response
      setTimeout(() => {
        speakText(assistantMsg.content);
      }, 200);

    } catch (err: any) {
      console.error(err);
      setApiError(err.message || "Failed to connect to Sara. Try again.");
    } finally {
      setIsGenerating(false);
    }
  };

  const clearChatHistory = () => {
    if (window.confirm("Are you sure you want to clear your conversation with Sara?")) {
      setMessages([
        {
          id: "welcome",
          role: "assistant",
          content: "Chat cleared! 🎧 I'm ready for a fresh start. What are we vibing to?",
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden relative">
      {/* Mesh Glow Background */}
      <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] rounded-full bg-violet-600/10 blur-[100px] pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] rounded-full bg-fuchsia-600/10 blur-[100px] pointer-events-none" />

      {/* Main Console Header */}
      <header className={`px-6 py-4 flex items-center justify-between border-b backdrop-blur-md z-10 ${
        theme === "dark" ? "border-zinc-800/80 bg-zinc-950/40" : "border-zinc-200/80 bg-white/40"
      }`}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-violet-600 to-fuchsia-600 flex items-center justify-center shadow-lg shadow-violet-500/20 relative animate-pulse" style={{ animationDuration: '4s' }}>
            <span className="text-xl">👩‍🎤</span>
            <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-emerald-500 rounded-full border border-zinc-950 animate-pulse" />
          </div>
          <div>
            <h2 className="text-sm font-black tracking-tight bg-gradient-to-r from-white to-zinc-400 bg-clip-text text-transparent">Sara DJ</h2>
            <p className="text-[10px] text-zinc-500 font-medium">Your Personal Music Assistant & Curator</p>
          </div>
        </div>

        {/* Console Controls */}
        <div className="flex items-center gap-2">
          {/* Mute toggle */}
          <button
            onClick={() => setIsMuted(!isMuted)}
            className={`p-2 rounded-xl transition-all cursor-pointer ${
              isMuted 
                ? "bg-zinc-800/60 text-zinc-500 hover:text-zinc-450" 
                : "bg-violet-600/10 text-violet-400 hover:bg-violet-600/20"
            }`}
            title={isMuted ? "Unmute Sara's voice" : "Mute Sara's voice"}
          >
            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 animate-bounce" style={{ animationDuration: '3s' }} />}
          </button>

          {/* Settings panel toggle */}
          <button
            onClick={() => setShowSettings(!showSettings)}
            className={`p-2 rounded-xl transition-all cursor-pointer ${
              showSettings 
                ? "bg-zinc-800 text-white" 
                : "bg-zinc-900/60 text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-205"
            }`}
            title="Sara voice settings"
          >
            <Sliders className="w-4 h-4" />
          </button>

          {/* Clear history */}
          <button
            onClick={clearChatHistory}
            className="p-2 rounded-xl bg-zinc-900/60 text-zinc-400 hover:bg-red-950/20 hover:text-red-400 transition-all cursor-pointer"
            title="Clear Chat History"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Settings Dropdown Panel */}
      {showSettings && (
        <div className={`p-4 border-b backdrop-blur-xl z-20 flex flex-col md:flex-row gap-4 justify-between items-start md:items-center transition-all ${
          theme === "dark" ? "bg-zinc-950/80 border-zinc-800/80" : "bg-white/80 border-zinc-200/80"
        }`}>
          <div className="flex flex-col gap-2 w-full md:w-auto">
            <label className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">Companion Voice</label>
            <div className="relative">
              <select
                value={selectedVoiceName}
                onChange={(e) => {
                  setSelectedVoiceName(e.target.value);
                  localStorage.setItem("aero-sara-voice-name", e.target.value);
                }}
                className="w-full md:w-64 bg-zinc-900 border border-zinc-805 rounded-xl px-3 py-1.5 text-xs text-zinc-300 outline-none appearance-none pr-8 cursor-pointer"
              >
                {availableVoices.map(voice => (
                  <option key={voice.name} value={voice.name}>
                    {voice.name} ({voice.lang})
                  </option>
                ))}
                {availableVoices.length === 0 && <option value="">Default System Voice</option>}
              </select>
              <ChevronDown className="w-4 h-4 text-zinc-500 absolute right-2.5 top-2.5 pointer-events-none" />
            </div>
          </div>

          <div className="flex gap-4 w-full md:w-auto">
            <div className="flex flex-col gap-1 flex-1">
              <div className="flex justify-between">
                <label className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">Speed</label>
                <span className="text-[10px] text-zinc-400 font-mono">{speechRate}x</span>
              </div>
              <input 
                type="range" 
                min="0.5" 
                max="2" 
                step="0.1" 
                value={speechRate} 
                onChange={(e) => setSpeechRate(parseFloat(e.target.value))}
                className="w-full h-1 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-violet-500"
              />
            </div>
            <div className="flex flex-col gap-1 flex-1">
              <div className="flex justify-between">
                <label className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">Pitch</label>
                <span className="text-[10px] text-zinc-400 font-mono">{speechPitch}x</span>
              </div>
              <input 
                type="range" 
                min="0.5" 
                max="1.5" 
                step="0.1" 
                value={speechPitch} 
                onChange={(e) => setSpeechPitch(parseFloat(e.target.value))}
                className="w-full h-1 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-violet-500"
              />
            </div>
          </div>

          {/* History persistence controls */}
          <div className="flex flex-col gap-2 w-full md:w-auto">
            <label className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">Chat History</label>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={saveChatHistory}
                  onChange={(e) => setSaveChatHistory(e.target.checked)}
                  className="rounded border-zinc-800 bg-zinc-900 text-violet-500 focus:ring-violet-500/20 w-4 h-4 cursor-pointer"
                />
                <span>Save History</span>
              </label>
              <button
                type="button"
                onClick={clearChatHistory}
                className="px-2.5 py-1.5 rounded-lg bg-red-950/20 hover:bg-red-950/40 border border-red-900/30 hover:border-red-800/40 text-[10px] font-bold text-red-400 uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1.5"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear Chat</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Conversational Screen */}
      <div 
        ref={chatContainerRef}
        className="flex-1 overflow-y-auto p-6 select-text"
      >
        <div className="max-w-3xl mx-auto w-full space-y-4 flex flex-col">
          {messages.map(msg => (
            <div key={msg.id} className={`flex gap-3 max-w-full ${
              msg.role === "user" ? "ml-auto flex-row-reverse" : "mr-auto"
            }`}>
              {/* Avatar */}
              <div className={`w-8 h-8 rounded-xl shrink-0 flex items-center justify-center font-bold text-xs select-none ${
                msg.role === "user" 
                  ? "bg-zinc-800 text-zinc-300" 
                  : "bg-gradient-to-tr from-violet-600 to-fuchsia-600 text-white shadow-md shadow-violet-500/10"
              }`}>
                {msg.role === "user" ? (currentUser?.username?.[0]?.toUpperCase() || "U") : "👩‍🎤"}
              </div>

              {/* Bubble */}
              <div className="flex flex-col space-y-2 max-w-[85%]">
                <div className={`p-4 rounded-2xl border text-sm transition-all leading-relaxed ${
                  msg.role === "user"
                    ? "bg-violet-600/10 border-violet-500/20 text-white rounded-tr-none"
                    : "bg-zinc-900/60 border-zinc-800/80 text-zinc-205 rounded-tl-none backdrop-blur-md"
                }`}>
                  {msg.content}
                </div>

                {/* Curated Song Cards inside Chat */}
                {msg.curatedTracks && msg.curatedTracks.length > 0 && (
                  <div className="flex flex-col gap-2 pt-1">
                    <div className="flex items-center gap-1.5 text-zinc-500 text-[10px] uppercase font-bold tracking-wider select-none">
                      <Sparkles className="w-3 h-3 text-fuchsia-500" />
                      <span>Sara's Recommendation Picks:</span>
                    </div>
                    <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-none snap-x snap-mandatory max-w-full">
                      {msg.curatedTracks.map(track => (
                        <div 
                          key={track.id} 
                          onClick={() => onTrackSelect(track, msg.curatedTracks || [])}
                          className="snap-start shrink-0 w-60 p-3 bg-zinc-900/80 border border-zinc-800/80 rounded-2xl flex items-center gap-3 hover:border-violet-500/40 hover:bg-zinc-900 transition-all cursor-pointer group"
                        >
                          <div className="w-10 h-10 rounded-xl overflow-hidden bg-zinc-800 shrink-0 relative">
                            <img 
                              src={track.thumbnail || "/logo.png"} 
                              alt={track.title} 
                              className="w-full h-full object-cover" 
                            />
                            <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all">
                              <Play className="w-4 h-4 text-white fill-white" />
                            </div>
                          </div>
                          <div className="overflow-hidden flex-1">
                            <h4 className="text-xs font-bold text-white truncate">{track.title}</h4>
                            <p className="text-[10px] text-zinc-500 truncate">{track.artist}</p>
                          </div>
                          <div className="shrink-0 p-1.5 rounded-lg bg-zinc-800/50 group-hover:bg-violet-600/20 text-zinc-400 group-hover:text-violet-400 transition-all">
                            <Music className="w-3.5 h-3.5" />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* Thinking indicator */}
          {isGenerating && (
            <div className="flex gap-3 mr-auto max-w-full">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-violet-600 to-fuchsia-600 text-white shrink-0 flex items-center justify-center font-bold text-xs select-none animate-pulse">
                👩‍🎤
              </div>
              <div className="p-4 rounded-2xl rounded-tl-none border border-zinc-800/80 bg-zinc-900/40 text-sm text-zinc-400 flex items-center gap-3">
                <div className="flex gap-1">
                  <span className="w-2 h-2 bg-violet-500 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                  <span className="w-2 h-2 bg-violet-500 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                  <span className="w-2 h-2 bg-violet-500 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
                <span className="text-xs font-mono text-zinc-500">Sara is finding tracks...</span>
              </div>
            </div>
          )}
        </div>
        <div ref={messagesEndRef} />
      </div>

      {/* Input / Control Bar */}
      <footer className={`p-4 md:p-6 border-t backdrop-blur-md z-10 ${
        theme === "dark" ? "border-zinc-850 bg-zinc-950/60" : "border-zinc-200 bg-white/60"
      }`}>
        <div className="max-w-3xl mx-auto">
          {apiError && (
            <div className="mb-3 p-3 rounded-xl text-xs font-mono border bg-red-950/20 border-red-900/30 text-red-400 select-text">
              {apiError}
            </div>
          )}

          <form onSubmit={handleSendPrompt} className="relative group">
            {/* Soft pink/violet backglow */}
            <div className="absolute inset-0 blur-xl rounded-2xl bg-gradient-to-tr from-violet-600/10 to-fuchsia-600/10 opacity-60 group-focus-within:opacity-100 transition-all pointer-events-none" />

            <div className="relative border border-zinc-800/80 bg-zinc-900/90 rounded-2xl p-2.5 flex items-center gap-2 pr-4 focus-within:border-violet-500/40 transition-all shadow-xl">
              {/* Mic Dictation Trigger */}
              <button
                type="button"
                onClick={toggleListening}
                className={`p-2.5 rounded-xl transition-all cursor-pointer flex items-center justify-center shrink-0 ${
                  isListening 
                    ? "bg-rose-500/20 text-rose-400 border border-rose-500/30 shadow-[0_0_12px_rgba(244,63,94,0.15)] animate-pulse" 
                    : "hover:bg-zinc-800 text-zinc-500 hover:text-zinc-300"
                }`}
                title={alwaysOnVoice ? "Stop speech recognition" : "Speak to Sara"}
              >
                {isListening ? <Mic className="w-4 h-4 text-rose-400" /> : <Mic className="w-4 h-4" />}
              </button>

              {/* Text Input */}
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                disabled={isGenerating}
                placeholder={
                  isListening 
                    ? "Listening... Speak clearly to type." 
                    : "Ask Sara to curate music (e.g. 'Chill Tamil acoustic')..."
                }
                className="flex-1 bg-transparent text-sm text-zinc-100 placeholder-zinc-500 outline-none py-1.5"
              />

              {/* Speak indicators */}
              {isListening && (
                <div className="flex gap-0.5 items-center mr-2 select-none pointer-events-none">
                  <span className="w-0.5 h-3 bg-rose-500 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                  <span className="w-0.5 h-4 bg-rose-500 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                  <span className="w-0.5 h-3 bg-rose-500 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
              )}

              {/* Send trigger */}
              <button
                type="submit"
                disabled={!inputText.trim() || isGenerating}
                className={`p-2.5 rounded-xl transition-all cursor-pointer shrink-0 ${
                  inputText.trim() && !isGenerating
                    ? "bg-violet-600 text-white hover:bg-violet-700 shadow-md shadow-violet-600/20"
                    : "bg-zinc-800/80 text-zinc-600 cursor-not-allowed"
                }`}
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </form>

          {/* Always on Mic indicator */}
          <div className="flex items-center justify-between mt-2.5 px-1.5 select-none">
            <div className="flex items-center gap-1.5">
              <span className={`w-1.5 h-1.5 rounded-full ${alwaysOnVoice ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-700'}`} />
              <button
                type="button"
                onClick={() => setAlwaysOnVoice(!alwaysOnVoice)}
                className="text-[9px] font-mono text-zinc-500 hover:text-zinc-400 uppercase tracking-wider cursor-pointer"
              >
                Always-on mic: {alwaysOnVoice ? "Enabled" : "Disabled"}
              </button>
            </div>
            <span className="text-[9px] font-mono text-zinc-600 uppercase tracking-wider">
              Unlimited Compute
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
