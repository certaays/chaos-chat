"use client";

import { useState, useRef, useEffect } from "react";
import { supabase } from "@/lib/supabase";
import type { RealtimeChannel } from "@supabase/supabase-js";

interface VibeEval {
  vibe_score: number;
  is_too_formal: boolean;
  native_alternative: string;
  slang_tip: string;
}

interface Message {
  id: string;
  sender: string;
  senderId?: string;
  isHuman: boolean;
  text: string;
  translation?: string;
  vibe?: VibeEval;
}

const EMOJI_SHORTCODES: Record<string, string> = {
  ":sad:": "😢",
  ":cry:": "😭",
  ":skull:": "💀",
  ":fire:": "🔥",
  ":laugh:": "😂",
  ":eyes:": "👀",
  ":100:": "💯",
  ":pray:": "🙏",
  ":taco:": "🌮",
  ":smile:": "😊",
  ":heart:": "❤️",
  ":clown:": "🤡",
  ":sweat:": "😅",
  ":cap:": "🧢",
};

function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 4 }, () =>
    chars[Math.floor(Math.random() * chars.length)]
  ).join("");
}

export default function Home() {
  const [playerId, setPlayerId] = useState("");
  const [nickname, setNickname] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [joinInput, setJoinInput] = useState("");
  const [inRoom, setInRoom] = useState(false);

  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [typingBot, setTypingBot] = useState<string | null>(null);
  const [decodedIds, setDecodedIds] = useState<Record<string, boolean>>({});
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [showEmojis, setShowEmojis] = useState(false);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPlayerId(`p-${Math.random().toString(36).slice(2, 9)}`);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, typingBot]);

  // Subscribe to Supabase Realtime Broadcast channel when in a room
  useEffect(() => {
    if (!inRoom || !roomCode || !supabase) return;

    const channel = supabase.channel(`chaos-room-${roomCode}`, {
      config: { broadcast: { self: false } },
    });

    channel
      .on("broadcast", { event: "chat_message" }, ({ payload }) => {
        const incoming = payload as Message;
        setMessages((prev) =>
          prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
        );
      })
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        setTypingBot(payload.botName as string | null);
      })
      .subscribe();

    channelRef.current = channel;

    return () => {
      supabase?.removeChannel(channel);
      channelRef.current = null;
    };
  }, [inRoom, roomCode]);

  const enterRoom = (code: string) => {
    if (!nickname.trim()) return;
    setRoomCode(code.toUpperCase());
    setMessages([]);
    setInRoom(true);
  };

  const leaveRoom = () => {
    setInRoom(false);
    setRoomCode("");
    setMessages([]);
    setTypingBot(null);
  };

  const toggleDecode = (id: string) => {
    setDecodedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleInputChange = (val: string) => {
    let updated = val;
    for (const [code, emoji] of Object.entries(EMOJI_SHORTCODES)) {
      if (updated.includes(code)) {
        updated = updated.replaceAll(code, emoji);
      }
    }
    setInput(updated);
  };

  const shortcodeMatch = input.match(/:([a-z0-9_]+)$/i);
  const emojiSuggestions = shortcodeMatch
    ? Object.entries(EMOJI_SHORTCODES).filter(([code]) =>
        code.startsWith(`:${shortcodeMatch[1].toLowerCase()}`)
      )
    : [];

  const applySuggestion = (emoji: string) => {
    setInput((prev) => prev.replace(/:([a-z0-9_]+)$/i, emoji));
  };

  const broadcastMessage = (msg: Message) => {
    channelRef.current?.send({
      type: "broadcast",
      event: "chat_message",
      payload: msg,
    });
  };

  const broadcastTyping = (botName: string | null) => {
    channelRef.current?.send({
      type: "broadcast",
      event: "typing",
      payload: { botName },
    });
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isSending) return;

    const humanMsgId = `human-${Date.now()}-${playerId}`;
    const newHumanMsg: Message = {
      id: humanMsgId,
      sender: nickname.trim() || "You",
      senderId: playerId,
      isHuman: true,
      text: trimmed,
    };

    const updatedMessages = [...messages, newHumanMsg];
    setMessages(updatedMessages);
    broadcastMessage(newHumanMsg);
    setInput("");
    setShowEmojis(false);
    setIsSending(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: updatedMessages,
          latestHumanMessage: `${newHumanMsg.sender}: ${trimmed}`,
        }),
      });

      const data = await res.json();
      if (data.isDemoMode) setIsDemoMode(true);

      if (data.human_vibe_evaluation) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === humanMsgId ? { ...m, vibe: data.human_vibe_evaluation } : m
          )
        );
      }

      if (Array.isArray(data.bot_replies)) {
        for (const reply of data.bot_replies) {
          setTypingBot(reply.bot_name);
          broadcastTyping(reply.bot_name);
          await new Promise((r) =>
            setTimeout(r, Math.min(reply.typing_delay_ms || 1000, 2200))
          );
          setTypingBot(null);
          broadcastTyping(null);

          const botMsg: Message = {
            id: `bot-${Date.now()}-${Math.random()}`,
            sender: reply.bot_name,
            isHuman: false,
            text: reply.text,
            translation: reply.translation,
          };
          setMessages((prev) => [...prev, botMsg]);
          broadcastMessage(botMsg);
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setTypingBot(null);
      broadcastTyping(null);
      setIsSending(false);
    }
  };

  // Lobby Screen
  if (!inRoom) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-zinc-900 rounded-3xl border border-zinc-800 p-6 shadow-2xl space-y-5">
          <div className="text-center space-y-1">
            <h1 className="text-2xl font-bold tracking-tight">💬 Chaos Chat</h1>
            <p className="text-xs text-zinc-400">
              Multiplayer Slang &amp; Daily Language Simulator
            </p>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-zinc-400">
              Your Nickname
            </label>
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="e.g. Caca"
              maxLength={16}
              className="w-full bg-zinc-800 text-zinc-100 placeholder-zinc-500 text-sm px-4 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <button
            type="button"
            disabled={!nickname.trim()}
            onClick={() => enterRoom(generateRoomCode())}
            className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-sm font-semibold transition cursor-pointer"
          >
            Create New Room
          </button>

          <div className="flex items-center gap-2 text-xs text-zinc-500">
            <div className="flex-1 h-px bg-zinc-800" />
            <span>or join a friend</span>
            <div className="flex-1 h-px bg-zinc-800" />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (joinInput.trim().length === 4) enterRoom(joinInput.trim());
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={joinInput}
              onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
              placeholder="4-letter code"
              maxLength={4}
              className="flex-1 bg-zinc-800 text-zinc-100 placeholder-zinc-500 text-sm px-4 py-2.5 rounded-xl uppercase font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="submit"
              disabled={!nickname.trim() || joinInput.trim().length < 4}
              className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-sm font-semibold transition cursor-pointer"
            >
              Join
            </button>
          </form>

          {!supabase && (
            <p className="text-[11px] text-amber-400/90 text-center">
              Supabase keys not found in .env.local — running in solo mode.
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-md h-screen sm:h-[820px] bg-zinc-900 sm:rounded-3xl border border-zinc-800 flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <header className="px-4 py-3 bg-zinc-900/90 border-b border-zinc-800 flex items-center justify-between">
          <div>
            <h1 className="font-bold text-base tracking-tight flex items-center gap-2">
              💬 Chaos Chat
              <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                {roomCode}
              </span>
            </h1>
            <p className="text-xs text-zinc-400">
              Free Hangout • Leo, Maya &amp; Friends
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isDemoMode && (
              <span className="text-[10px] px-2 py-1 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30">
                Demo
              </span>
            )}
            <button
              type="button"
              onClick={leaveRoom}
              className="text-xs px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition cursor-pointer"
            >
              Leave
            </button>
          </div>
        </header>

        {/* Chat Feed */}
        <main className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.length === 0 && (
            <div className="h-full flex flex-col items-center justify-center text-center text-zinc-500 px-6">
              <p className="text-sm font-medium text-zinc-300">
                Room <span className="font-mono text-indigo-400">{roomCode}</span> is live!
              </p>
              <p className="text-xs mt-1">
                Share the code with friends, or say anything to start the vibe.
              </p>
            </div>
          )}
          {messages.map((msg) => {
            const isMe = msg.isHuman && msg.senderId === playerId;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMe ? "items-end" : "items-start"}`}
              >
                {!isMe && (
                  <span className="text-[11px] text-zinc-400 ml-1 mb-1">
                    {msg.sender}
                  </span>
                )}

                <button
                  type="button"
                  onClick={() =>
                    !msg.isHuman && msg.translation && toggleDecode(msg.id)
                  }
                  className={`max-w-[82%] text-left px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed transition ${
                    isMe
                      ? "bg-indigo-600 text-white rounded-br-sm"
                      : msg.isHuman
                      ? "bg-zinc-700 text-zinc-100 rounded-bl-sm"
                      : "bg-zinc-800 text-zinc-100 rounded-bl-sm hover:bg-zinc-750 cursor-pointer"
                  }`}
                >
                  <p>{msg.text}</p>
                  {!msg.isHuman && decodedIds[msg.id] && msg.translation && (
                    <p className="mt-1.5 pt-1.5 border-t border-zinc-700 text-xs text-emerald-300">
                      📖 {msg.translation}
                    </p>
                  )}
                </button>

                {!msg.isHuman && msg.translation && !decodedIds[msg.id] && (
                  <span className="text-[10px] text-zinc-500 ml-1 mt-0.5">
                    Tap to decode
                  </span>
                )}

                {/* Vibe Check Pill */}
                {isMe && msg.vibe && (
                  <div
                    className={`mt-1.5 max-w-[85%] text-xs px-3 py-2 rounded-xl border ${
                      msg.vibe.is_too_formal
                        ? "bg-amber-500/10 border-amber-500/30 text-amber-200"
                        : "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
                    }`}
                  >
                    <div className="font-semibold flex items-center justify-between gap-2">
                      <span>
                        {msg.vibe.is_too_formal
                          ? "💡 Too formal!"
                          : "🔥 Great vibe!"}
                      </span>
                      <span className="opacity-75">
                        Score: {msg.vibe.vibe_score}
                      </span>
                    </div>
                    {msg.vibe.is_too_formal && (
                      <p className="mt-1">
                        Native:{" "}
                        <span className="font-mono text-white">
                          &quot;{msg.vibe.native_alternative}&quot;
                        </span>
                      </p>
                    )}
                    <p className="mt-0.5 text-[11px] opacity-80">
                      {msg.vibe.slang_tip}
                    </p>
                  </div>
                )}
              </div>
            );
          })}

          {typingBot && (
            <div className="text-xs text-zinc-400 italic pl-1">
              {typingBot} is typing...
            </div>
          )}

          <div ref={bottomRef} />
        </main>

        {/* Input Bar */}
        <div className="relative bg-zinc-900 border-t border-zinc-800">
          {emojiSuggestions.length > 0 && (
            <div className="absolute bottom-full left-3 mb-2 p-1.5 rounded-xl bg-zinc-800 border border-zinc-700 shadow-xl flex gap-1 flex-wrap max-w-[90%]">
              {emojiSuggestions.map(([code, emoji]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => applySuggestion(emoji)}
                  className="px-2.5 py-1 rounded-lg hover:bg-zinc-700 text-xs flex items-center gap-1.5 transition cursor-pointer"
                >
                  <span className="text-base">{emoji}</span>
                  <span className="text-zinc-300 font-mono">{code}</span>
                </button>
              ))}
            </div>
          )}

          {showEmojis && (
            <div className="absolute bottom-full right-3 mb-2 p-2 rounded-2xl bg-zinc-800 border border-zinc-700 shadow-xl grid grid-cols-4 gap-1.5">
              {["😭", "💀", "🔥", "😂", "👀", "💯", "🙏", "🌮"].map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => setInput((prev) => prev + emoji)}
                  className="w-9 h-9 rounded-xl hover:bg-zinc-700 text-lg flex items-center justify-center transition cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleSend} className="p-3 flex items-center gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => handleInputChange(e.target.value)}
              onKeyDown={(e) => {
                if (
                  (e.key === "Enter" || e.key === "Tab") &&
                  emojiSuggestions.length > 0
                ) {
                  e.preventDefault();
                  applySuggestion(emojiSuggestions[0][1]);
                }
              }}
              placeholder="Type a message... (try :sad: or :fire:)"
              disabled={isSending}
              className="flex-1 bg-zinc-800 text-zinc-100 placeholder-zinc-500 text-sm px-4 py-2.5 rounded-full focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="button"
              onClick={() => setShowEmojis((prev) => !prev)}
              aria-label="Toggle emoji picker"
              className={`w-10 h-10 rounded-full flex items-center justify-center text-lg transition cursor-pointer ${
                showEmojis
                  ? "bg-zinc-700 text-white"
                  : "bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
              }`}
            >
              😊
            </button>
            <button
              type="submit"
              disabled={isSending || !input.trim()}
              className="px-4 py-2.5 rounded-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-sm font-medium transition cursor-pointer"
            >
              Send
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
