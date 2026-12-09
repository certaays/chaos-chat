import { GoogleGenAI, Type } from "@google/genai";
import { NextResponse } from "next/server";

export interface ChatMessage {
  id: string;
  sender: string;
  isHuman: boolean;
  text: string;
  translation?: string;
  slangTip?: string;
}

const SYSTEM_PROMPT = `You are "The Director" of Chaos Chat, a multiplayer slang & daily language simulator.
Mode: "Free Hangout" — An open, casual group chat with no fixed topic or ending. You control 2 native-speaker friends:
1. Leo: Chaotic, dramatic, funny, roasts overly formal texting.
2. Maya: Chill, supportive, uses abbreviations ("tbh", "fr", "ngl", "bet", "lowkey").

Rules:
- React naturally to whatever the human brings up and keep the banter going.
- Keep bot replies short, lowercase, authentic texting style (emojis, abbreviations, casual grammar).
- Evaluate the human's latest message for how natural it sounds (vibe_score 0-100).
- If vibe_score < 70, set is_too_formal = true and give a natural native_alternative + short slang_tip.
- Return 1 to 2 bot_replies with realistic typing_delay_ms (800-2200).
- Always set scenario_completed = false.`;

export async function POST(req: Request) {
  try {
    const { messages, latestHumanMessage } = (await req.json()) as {
      messages: ChatMessage[];
      latestHumanMessage: string;
    };

    const apiKey = process.env.GEMINI_API_KEY;

    // Demo fallback so the UI works out of the box before adding an API key
    if (!apiKey) {
      const isFormal =
        latestHumanMessage.includes("would like") ||
        latestHumanMessage.includes("I am") ||
        latestHumanMessage.endsWith(".");
      return NextResponse.json({
        isDemoMode: true,
        human_vibe_evaluation: {
          sender: "You",
          vibe_score: isFormal ? 42 : 88,
          is_too_formal: isFormal,
          native_alternative: isFormal ? "down for pizza tbh" : latestHumanMessage,
          slang_tip: isFormal
            ? "'down for' = I'm in / I want to; 'tbh' = to be honest."
            : "Nice! That sounded super natural.",
        },
        bot_replies: [
          {
            bot_name: "Leo",
            text: isFormal
              ? "bro why u texting like an email 😭"
              : "bet, pizza sounds fire ngl 🍕",
            translation: isFormal
              ? "Brother, why are you texting like an email?"
              : "Agreed, pizza sounds really good, not gonna lie.",
            typing_delay_ms: 1200,
          },
          {
            bot_name: "Maya",
            text: "fr tho, 7pm at dominos?",
            translation: "For real though, 7pm at Dominos?",
            typing_delay_ms: 1900,
          },
        ],
        scenario_completed: latestHumanMessage.toLowerCase().includes("7pm"),
      });
    }

    const ai = new GoogleGenAI({ apiKey });

    const historyText = messages
      .slice(-10)
      .map((m) => `${m.sender}: ${m.text}`)
      .join("\n");

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: `Recent chat:\n${historyText}\n\nLatest human message: "${latestHumanMessage}"\n\nRespond as The Director.`,
      config: {
        systemInstruction: SYSTEM_PROMPT,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            human_vibe_evaluation: {
              type: Type.OBJECT,
              properties: {
                sender: { type: Type.STRING },
                vibe_score: { type: Type.NUMBER },
                is_too_formal: { type: Type.BOOLEAN },
                native_alternative: { type: Type.STRING },
                slang_tip: { type: Type.STRING },
              },
              required: [
                "sender",
                "vibe_score",
                "is_too_formal",
                "native_alternative",
                "slang_tip",
              ],
            },
            bot_replies: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  bot_name: { type: Type.STRING },
                  text: { type: Type.STRING },
                  translation: { type: Type.STRING },
                  typing_delay_ms: { type: Type.NUMBER },
                },
                required: ["bot_name", "text", "translation", "typing_delay_ms"],
              },
            },
            scenario_completed: { type: Type.BOOLEAN },
          },
          required: [
            "human_vibe_evaluation",
            "bot_replies",
            "scenario_completed",
          ],
        },
      },
    });

    const data = JSON.parse(response.text || "{}");
    return NextResponse.json({ isDemoMode: false, ...data });
  } catch (error) {
    console.error("Chat API error:", error);
    return NextResponse.json(
      { error: "Failed to generate bot replies" },
      { status: 500 }
    );
  }
}

