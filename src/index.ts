import { DurableObject } from "cloudflare:workers";

// ---- Types ----
interface Env {
  SCAMCHECK_SESSION: DurableObjectNamespace<ScamCheckSession>;
  AI: Ai;
  ASSETS: Fetcher;
}

interface Message {
  role: "user" | "assistant";
  content: string;
  timestamp: number;
}

interface ScamResult {
  url: string;
  score: number;
  verdict: string;
  redFlags: string[];
  positives: string[];
  aiAnalysis: string;
  checkedAt: number;
}

interface SessionState {
  history: Message[];
  pastScans: ScamResult[];
}

// ---- Durable Object ----
export class ScamCheckSession extends DurableObject<Env> {
  private state: SessionState = { history: [], pastScans: [] };

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const stored = await ctx.storage.get<SessionState>("state");
      if (stored) this.state = stored;
    });
  }

  private async save() {
    await this.ctx.storage.put("state", this.state);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.headers.get("Upgrade") === "websocket") {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === "/history" && request.method === "GET") {
      return Response.json(this.state);
    }

    return new Response("Not found", { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, message: string) {
    const { userMessage } = JSON.parse(message) as { userMessage: string };

    // Store user message
    this.state.history.push({
      role: "user",
      content: userMessage,
      timestamp: Date.now(),
    });

    // Check if it's a URL
    const urlMatch = userMessage.match(/https?:\/\/[^\s]+/);

    let assistantReply = "";

    if (urlMatch) {
      const targetUrl = urlMatch[0];

      // Check if already scanned
      const existing = this.state.pastScans.find((s) => s.url === targetUrl);
      if (existing) {
        const ago = Math.round((Date.now() - existing.checkedAt) / 60000);
        ws.send(
          JSON.stringify({
            type: "status",
            text: `📋 I've scanned this before (${ago} min ago). Here's the cached result:`,
          })
        );
        ws.send(JSON.stringify({ type: "result", data: existing }));
        assistantReply = `Returned cached scan for ${targetUrl} (score: ${existing.score}/100)`;
      } else {
        // Run live scan
        ws.send(
          JSON.stringify({
            type: "status",
            text: "🔍 Fetching page info...",
          })
        );
        const pageInfo = await this.fetchPageInfo(targetUrl);

        ws.send(
          JSON.stringify({
            type: "status",
            text: "📡 Scanning Reddit for reviews...",
          })
        );
        const redditData = await this.scanReddit(targetUrl);

        ws.send(
          JSON.stringify({
            type: "status",
            text: "🤖 Running AI analysis with Llama 3.3...",
          })
        );
        const result = await this.analyzeWithAI(targetUrl, pageInfo, redditData);

        this.state.pastScans.push(result);
        await this.save();

        ws.send(JSON.stringify({ type: "result", data: result }));
        assistantReply = `Scanned ${targetUrl} — Trust Score: ${result.score}/100. ${result.verdict}`;
      }
    } else {
      // Regular chat — use AI to respond
      const aiResponse = await this.env.AI.run(
        "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        {
          messages: [
            {
              role: "system",
              content: `You are ScamCheck, an AI assistant that helps users identify scams and evaluate the trustworthiness of online courses, products, and services.
You can analyse URLs when users paste them. For general questions, give helpful, concise advice about spotting scams online.
Keep responses under 150 words. Be direct and friendly.`,
            },
            ...this.state.history.slice(-6).map((m) => ({
              role: m.role,
              content: m.content,
            })),
          ],
        }
      ) as { response: string };

      assistantReply = aiResponse.response;
      ws.send(JSON.stringify({ type: "chat", text: assistantReply }));
    }

    this.state.history.push({
      role: "assistant",
      content: assistantReply,
      timestamp: Date.now(),
    });
    await this.save();
  }

  async webSocketClose(ws: WebSocket) {
    ws.close();
  }

  private async fetchPageInfo(url: string): Promise<string> {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 ScamCheck-Bot/1.0" },
        signal: AbortSignal.timeout(5000),
      });
      const text = await res.text();
      const title = text.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] ?? "";
      const desc =
        text.match(
          /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)/i
        )?.[1] ?? "";
      const hasRefundPolicy = /refund|money.back|guarantee/i.test(text);
      const hasContactInfo = /contact|support@|help@/i.test(text);
      const hasVaguePrice = /only \$\d+|limited time|act now|hurry/i.test(text);
      return `Title: ${title}\nDescription: ${desc}\nHas refund policy: ${hasRefundPolicy}\nHas contact info: ${hasContactInfo}\nUrgency/vague pricing detected: ${hasVaguePrice}`;
    } catch {
      return "Could not fetch page (may be blocked or down)";
    }
  }

  private async scanReddit(url: string): Promise<string> {
    try {
      const domain = new URL(url).hostname.replace("www.", "");
      const searchUrl = `https://www.reddit.com/search.json?q=${encodeURIComponent(domain)}&limit=15&sort=relevance`;
      const res = await fetch(searchUrl, {
        headers: { "User-Agent": "ScamCheck-Bot/1.0" },
        signal: AbortSignal.timeout(6000),
      });
      const json = (await res.json()) as {
        data: { children: { data: { title: string; selftext: string } }[] };
      };
      const posts = json.data.children.slice(0, 8).map((p) => p.data);

      const scamKeywords = [
        "scam", "fraud", "fake", "refund denied",
        "waste of money", "avoid", "terrible", "rip off",
      ];
      const goodKeywords = [
        "legit", "recommend", "worth it", "great", "helpful", "love", "genuine",
      ];

      let redFlags = 0;
      let positives = 0;
      const snippets: string[] = [];

      for (const post of posts) {
        const text = (post.title + " " + post.selftext).toLowerCase();
        if (scamKeywords.some((k) => text.includes(k))) redFlags++;
        if (goodKeywords.some((k) => text.includes(k))) positives++;
        snippets.push(post.title.slice(0, 80));
      }

      return `Reddit posts found: ${posts.length}\nNegative signals: ${redFlags}\nPositive signals: ${positives}\nTitles: ${snippets.join(" | ")}`;
    } catch {
      return "Reddit scan unavailable";
    }
  }

  private async analyzeWithAI(
    url: string,
    pageInfo: string,
    redditData: string
  ): Promise<ScamResult> {
    const prompt = `You are a scam detection AI. Analyse this online product/course/service and return ONLY valid JSON.

URL: ${url}
Page Info: ${pageInfo}
Reddit Data: ${redditData}

Return this exact JSON structure (no markdown, no extra text):
{
  "score": <number 0-100, where 100 is fully trustworthy>,
  "verdict": "<one sentence verdict>",
  "redFlags": ["<flag1>", "<flag2>"],
  "positives": ["<positive1>", "<positive2>"],
  "aiAnalysis": "<2-3 sentence detailed analysis>"
}`;

    // ✅ Fixed: using llama-3.1-8b-instruct (free tier compatible)
    const aiResponse = (await this.env.AI.run(
      "@cf/mistral/mistral-7b-instruct-v0.1",
      {
        messages: [{ role: "user", content: prompt }],
      }
    )) as { response: string };

    try {
      const clean = aiResponse.response.replace(/```json|```/g, "").trim();
      const parsed = JSON.parse(clean);
      return {
        url,
        score: parsed.score ?? 50,
        verdict: parsed.verdict ?? "Unable to determine",
        redFlags: parsed.redFlags ?? [],
        positives: parsed.positives ?? [],
        aiAnalysis: parsed.aiAnalysis ?? "",
        checkedAt: Date.now(),
      };
    } catch {
      return {
        url,
        score: 50,
        verdict: "Analysis inconclusive — review manually",
        redFlags: ["Could not parse AI response"],
        positives: [],
        aiAnalysis: aiResponse.response.slice(0, 300),
        checkedAt: Date.now(),
      };
    }
  }
}

// ---- Worker Entry ----
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/ws" || url.pathname === "/history") {
      const sessionId = env.SCAMCHECK_SESSION.idFromName("default-session");
      const stub = env.SCAMCHECK_SESSION.get(sessionId);
      return stub.fetch(request);
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;