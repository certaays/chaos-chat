"use client";

import { useState, useRef, useEffect } from "react";
import { supabase } from "@/lib/supabase";

interface VibeEval {
  vibe_score: number;
  is_too_formal: boolean;
  native_alternative: string;
  slang_tip: string;
}

interface Message {
  id: string;
  room_code: string;
  sender: string;
  sender_id?: string;
  is_human: boolean;
  text: string;
  translation?: string;
  vibe?: VibeEval;
  created_at?: string;
}

interface Room {
  id?: string;
  code: string;
  name: string;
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
  const [authReady, setAuthReady] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  const [rooms, setRooms] = useState<Room[]>([]);
  const [activeRoom, setActiveRoom] = useState<Room | null>(null);
  const [newRoomName, setNewRoomName] = useState("");
  const [joinCode, setJoinCode] = useState("");

  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [typingBot, setTypingBot] = useState<string | null>(null);
  const [decodedIds, setDecodedIds] = useState<Record<string, boolean>>({});
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [showEmojis, setShowEmojis] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);

  // Check Supabase Auth session
  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        setPlayerId(session.user.id);
        setNickname(
          session.user.user_metadata?.nickname ||
            session.user.email?.split("@")[0] ||
            "Player"
        );
        setIsLoggedIn(true);
      }
      setAuthReady(true);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        setPlayerId(session.user.id);
        setNickname(
          session.user.user_metadata?.nickname ||
            session.user.email?.split("@")[0] ||
            "Player"
        );
        setIsLoggedIn(true);
      } else {
        setIsLoggedIn(false);
        setActiveRoom(null);
        setMessages([]);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  // Load rooms list from Supabase
  useEffect(() => {
    if (!isLoggedIn || !supabase) return;
    supabase
      .from("rooms")
      .select("id, code, name")
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        if (data) setRooms(data);
      });
  }, [isLoggedIn]);

  // Load messages + subscribe to Postgres Realtime for activeRoom
  useEffect(() => {
    if (!activeRoom || !supabase) return;

    supabase
      .from("messages")
      .select("*")
      .eq("room_code", activeRoom.code)
      .order("created_at", { ascending: true })
      .then(({ data }) => {
        if (data) setMessages(data as Message[]);
      });

    const channel = supabase
      .channel(`db-room-${activeRoom.code}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `room_code=eq.${activeRoom.code}`,
        },
        (payload) => {
          const incoming = payload.new as Message;
          setMessages((prev) =>
            prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
          );
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "messages",
          filter: `room_code=eq.${activeRoom.code}`,
        },
        (payload) => {
          const updated = payload.new as Message;
          setMessages((prev) =>
            prev.map((m) => (m.id === updated.id ? updated : m))
          );
        }
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [activeRoom]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, typingBot]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setAuthError("");
    setAuthLoading(true);

    try {
      if (isSignUp) {
        const { error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { nickname: nickname.trim() || "Player" } },
        });
        if (error) setAuthError(error.message);
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) setAuthError(error.message);
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await supabase?.auth.signOut();
  };

  const createRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newRoomName.trim() || "Chaos Hangout";
    const code = generateRoomCode();
    const room: Room = { code, name };

    if (supabase) {
      const { data } = await supabase
        .from("rooms")
        .insert({ code, name })
        .select()
        .single();
      if (data) {
        setRooms((prev) => [data, ...prev]);
        setActiveRoom(data);
        setNewRoomName("");
        return;
      }
    }
    setRooms((prev) => [room, ...prev]);
    setActiveRoom(room);
    setNewRoomName("");
  };

  const joinRoomByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (code.length < 4 || !supabase) return;

    const { data } = await supabase
      .from("rooms")
      .select("id, code, name")
      .eq("code", code)
      .single();

    if (data) {
      setRooms((prev) =>
        prev.some((r) => r.code === data.code) ? prev : [data, ...prev]
      );
      setActiveRoom(data);
      setJoinCode("");
    }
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

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isSending || !activeRoom) return;

    setInput("");
    setShowEmojis(false);
    setIsSending(true);

    let savedHumanId = `human-${Date.now()}`;
    const humanPayload = {
      room_code: activeRoom.code,
      sender: nickname.trim() || "You",
      sender_id: playerId,
      is_human: true,
      text: trimmed,
    };

    if (supabase) {
      const { data: inserted } = await supabase
        .from("messages")
        .insert(humanPayload)
        .select()
        .single();
      if (inserted) {
        savedHumanId = inserted.id;
        setMessages((prev) =>
          prev.some((m) => m.id === inserted.id) ? prev : [...prev, inserted]
        );
      }
    } else {
      setMessages((prev) => [...prev, { id: savedHumanId, ...humanPayload }]);
    }

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [...messages, { id: savedHumanId, ...humanPayload }],
          latestHumanMessage: `${humanPayload.sender}: ${trimmed}`,
        }),
      });

      const data = await res.json();
      if (data.isDemoMode) setIsDemoMode(true);

      if (data.human_vibe_evaluation) {
        if (supabase) {
          await supabase
            .from("messages")
            .update({ vibe: data.human_vibe_evaluation })
            .eq("id", savedHumanId);
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === savedHumanId ? { ...m, vibe: data.human_vibe_evaluation } : m
          )
        );
      }

      if (Array.isArray(data.bot_replies)) {
        for (const reply of data.bot_replies) {
          setTypingBot(reply.bot_name);
          await new Promise((r) =>
            setTimeout(r, Math.min(reply.typing_delay_ms || 1000, 2200))
          );
          setTypingBot(null);

          const botPayload = {
            room_code: activeRoom.code,
            sender: reply.bot_name,
            is_human: false,
            text: reply.text,
            translation: reply.translation,
          };

          if (supabase) {
            const { data: botInserted } = await supabase
              .from("messages")
              .insert(botPayload)
              .select()
              .single();
            if (botInserted) {
              setMessages((prev) =>
                prev.some((m) => m.id === botInserted.id)
                  ? prev
                  : [...prev, botInserted]
              );
            }
          } else {
            setMessages((prev) => [
              ...prev,
              { id: `bot-${Date.now()}-${Math.random()}`, ...botPayload },
            ]);
          }
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setTypingBot(null);
      setIsSending(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-400 flex items-center justify-center text-sm">
        Loading...
      </div>
    );
  }

  // 1. Auth Screen (Sign In / Sign Up)
  if (!isLoggedIn) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
        <form
          onSubmit={handleAuth}
          className="w-full max-w-sm bg-zinc-900 rounded-3xl border border-zinc-800 p-6 shadow-2xl space-y-4"
        >
          <div className="text-center space-y-1">
            <h1 className="text-2xl font-bold tracking-tight">💬 Chaos Chat</h1>
            <p className="text-xs text-zinc-400">
              {isSignUp ? "Create an account" : "Sign in to your chats"}
            </p>
          </div>

          {isSignUp && (
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="Nickname (e.g. Caca)"
              maxLength={16}
              required
              className="w-full bg-zinc-800 text-zinc-100 placeholder-zinc-500 text-sm px-4 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          )}

          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email"
            required
            className="w-full bg-zinc-800 text-zinc-100 placeholder-zinc-500 text-sm px-4 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />

          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password (min 6 chars)"
            minLength={6}
            required
            className="w-full bg-zinc-800 text-zinc-100 placeholder-zinc-500 text-sm px-4 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />

          {authError && (
            <p className="text-xs text-red-400 text-center">{authError}</p>
          )}

          <button
            type="submit"
            disabled={authLoading}
            className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-sm font-semibold transition cursor-pointer"
          >
            {authLoading ? "Please wait..." : isSignUp ? "Sign Up" : "Sign In"}
          </button>

          <button
            type="button"
            onClick={() => {
              setIsSignUp((prev) => !prev);
              setAuthError("");
            }}
            className="w-full text-xs text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
          >
            {isSignUp
              ? "Already have an account? Sign In"
              : "Don't have an account? Sign Up"}
          </button>
        </form>
      </div>
    );
  }

  // 2. Messenger-style Chat List
  if (!activeRoom) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-0 sm:p-4">
        <div className="w-full max-w-md h-screen sm:h-[820px] bg-zinc-900 sm:rounded-3xl border border-zinc-800 flex flex-col overflow-hidden shadow-2xl">
          <header className="px-4 py-3.5 bg-zinc-900/90 border-b border-zinc-800 flex items-center justify-between">
            <div>
              <h1 className="font-bold text-lg tracking-tight">💬 Chats</h1>
              <p className="text-xs text-zinc-400">
                Signed in as <span className="text-zinc-200 font-medium">{nickname}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="text-xs px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition cursor-pointer"
            >
              Sign Out
            </button>
          </header>

          <div className="p-4 space-y-3 border-b border-zinc-800">
            <form onSubmit={createRoom} className="flex gap-2">
              <input
                type="text"
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                placeholder="New group name (e.g. Weekend Hangout)"
                className="flex-1 bg-zinc-800 text-zinc-100 placeholder-zinc-500 text-sm px-3.5 py-2 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-sm font-semibold transition cursor-pointer shrink-0"
              >
                + New
              </button>
            </form>

            <form onSubmit={joinRoomByCode} className="flex gap-2">
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="Join with 4-letter code"
                maxLength={4}
                className="flex-1 bg-zinc-800 text-zinc-100 placeholder-zinc-500 text-sm px-3.5 py-2 rounded-xl uppercase font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="submit"
                disabled={joinCode.trim().length < 4}
                className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-sm font-semibold transition cursor-pointer shrink-0"
              >
                Join
              </button>
            </form>
          </div>

          <main className="flex-1 overflow-y-auto p-3 space-y-2">
            {rooms.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-zinc-500 px-6">
                <p className="text-sm font-medium text-zinc-300">No group chats yet</p>
                <p className="text-xs mt-1">
                  Create a new group above—Leo &amp; Maya will automatically join!
                </p>
              </div>
            ) : (
              rooms.map((room) => (
                <button
                  key={room.code}
                  type="button"
                  onClick={() => setActiveRoom(room)}
                  className="w-full text-left p-3.5 rounded-2xl bg-zinc-800/60 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-between transition cursor-pointer"
                >
                  <div>
                    <p className="font-semibold text-sm text-zinc-100">{room.name}</p>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Leo, Maya &amp; Friends
                    </p>
                  </div>
                  <span className="text-xs font-mono px-2.5 py-1 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                    {room.code}
                  </span>
                </button>
              ))
            )}
          </main>
        </div>
      </div>
    );
  }

  // 3. Active Group Chat
  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-md h-screen sm:h-[820px] bg-zinc-900 sm:rounded-3xl border border-zinc-800 flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <header className="px-4 py-3 bg-zinc-900/90 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setActiveRoom(null);
                setMessages([]);
              }}
              className="text-xs px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition cursor-pointer"
            >
              ←
            </button>
            <div>
              <h1 className="font-bold text-sm tracking-tight flex items-center gap-2">
                {activeRoom.name}
                <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  {activeRoom.code}
                </span>
              </h1>
              <p className="text-[11px] text-zinc-400">Leo, Maya &amp; Friends</p>
            </div>
          </div>
          {isDemoMode && (
            <span className="text-[10px] px-2 py-1 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30">
              Demo
            </span>
          )}
        </header>

        {/* Chat Feed */}
        <main className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.length === 0 && (
            <div className="h-full flex flex-col items-center justify-center text-center text-zinc-500 px-6">
              <p className="text-sm font-medium text-zinc-300">
                {activeRoom.name} is ready!
              </p>
              <p className="text-xs mt-1">
                Share code <span className="font-mono text-indigo-400">{activeRoom.code}</span> with friends, or say hi to Leo &amp; Maya.
              </p>
            </div>
          )}
          {messages.map((msg) => {
            const isMe = msg.is_human && msg.sender_id === playerId;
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
                    !msg.is_human && msg.translation && toggleDecode(msg.id)
                  }
                  className={`max-w-[82%] text-left px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed transition ${
                    isMe
                      ? "bg-indigo-600 text-white rounded-br-sm"
                      : msg.is_human
                      ? "bg-zinc-700 text-zinc-100 rounded-bl-sm"
                      : "bg-zinc-800 text-zinc-100 rounded-bl-sm hover:bg-zinc-750 cursor-pointer"
                  }`}
                >
                  <p>{msg.text}</p>
                  {!msg.is_human && decodedIds[msg.id] && msg.translation && (
                    <p className="mt-1.5 pt-1.5 border-t border-zinc-700 text-xs text-emerald-300">
                      📖 {msg.translation}
                    </p>
                  )}
                </button>

                {!msg.is_human && msg.translation && !decodedIds[msg.id] && (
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
