# cf_ai_scamcheck_agent

### Because "it looked legit" is not a fraud prevention strategy.

---

## The honest origin story

I built a project called ScamScan a while back. It scraped Reddit, ran sentiment analysis using TextBlob, flagged keywords like "refund denied" and "waste of money", and gave courses and products a trust score. It lived in Streamlit. It was scrappy. It worked.

But it was a script, not an agent. You ran it, it ran, it gave you a number, done. No memory of what you checked before. No conversation. No follow-up. Just a score sitting there, judging you for almost buying that $997 "passive income masterclass."

ScamCheck Agent is what happens when you take that idea and make it actually intelligent. It remembers what you checked. It explains its reasoning. You can ask it follow-up questions. You can compare two URLs side by side. It runs on Cloudflare's edge infrastructure with a real LLM — not a regex and vibes.

---

## Why scams specifically

Because they are everywhere and most people cannot tell. Fake online courses, fraudulent coaching programmes, products with manufactured reviews, platforms that quietly move the goalposts on refunds. The internet has made it trivially easy to look credible while being completely hollow.

I wanted a tool that treats trust verification the way a sceptical friend would — not just a binary "scam or not" but a breakdown of signals, a score you can interrogate, and a conversation you can have about it.

---

## What it actually does

You paste a URL into the chat. The agent runs three things in parallel:

**Page analysis** — it fetches the page and looks for refund policies, contact information, urgency language ("act now", "limited time"), vague pricing, and other signals that tend to correlate with low-trust sites.

**Reddit scan** — it searches Reddit's public JSON API across relevant communities for posts mentioning the domain. It counts negative signals (scam, fraud, refund denied, avoid) against positive ones (legit, recommend, worth it) and pulls post titles for the LLM to read.

**Llama AI verdict** — all of that data goes into a structured prompt to Llama 3.1 running on Cloudflare Workers AI. The model returns a trust score from 0 to 100, a one-sentence verdict, a list of red flags, positives, and a 2-3 sentence analysis. All as JSON. All parsed and rendered into the UI.

The result is a score card with animated breakdown bars showing how each signal source contributed. Every scan is remembered in the session. You can compare two sites side by side. You can copy the full result. You can ask the agent follow-up questions and it will remember the context.

---

## The model situation (or: my brief relationship with Llama 3.3)

The original plan was to use `@cf/meta/llama-3.3-70b-instruct-fp8-fast` — the biggest, fastest model on Workers AI. And for about ten minutes, that plan was great in theory.

In practice, on a free tier account doing local development, it threw error code 1031 every single time. Then 9000 (model temporarily unavailable). Then 1031 again. The model exists, it just has no interest in talking to you unless you are paying.

Switched to `@cf/meta/llama-3.1-8b-instruct`. Smaller, free tier compatible, still genuinely good at structured JSON output and nuanced analysis. For a trust-scoring task where you are asking the model to reason about signals rather than write poetry, 8B parameters is more than enough.

Once deployed to Cloudflare's actual infrastructure (rather than local dev with a remote AI proxy), everything worked on the first try. The lesson: Workers AI in local dev mode is a liar. Deploy first, debug second.

---

## Powerful alternatives to Llama on Workers AI

If you want to take this further or swap the model out, here are the real options worth knowing about:

**Cloudflare Workers AI models (free tier)**
- `@cf/mistral/mistral-7b-instruct-v0.1` — fast, reliable, good at following instructions
- `@cf/meta/llama-3.1-8b-instruct` — what this project uses, solid reasoning
- `@cf/google/gemma-7b-it` — Google's instruction-tuned model, decent alternative

**External via AI Gateway (paid, but serious)**
- OpenAI GPT-4o — structured output support is excellent, ideal for JSON extraction
- Anthropic Claude — genuinely better at nuanced reasoning and long analysis, handles edge cases well
- Google Gemini 1.5 Pro — long context window, good for reading full page content

**Self-hosted via Ollama (free, local only)**
- Ollama lets you run Llama, Mistral, Gemma locally. No API costs, full control.
- The catch: it only works locally. You cannot deploy an Ollama-backed agent to Cloudflare Workers because Workers run on edge infrastructure, not your machine.
- If you want a self-hosted production setup, you would need to run Ollama on a VPS and call it as an external API — which works, but adds latency and infrastructure cost.

For this project, Cloudflare Workers AI was the right call because it runs serverlessly on the same infrastructure as the Worker itself. No cold starts, no separate API key management for the LLM.

---

## The UI/UX — why it looks the way it looks

Most tools in this space look like security dashboards. Dark mode, red alerts, warning icons everywhere. Anxiety as a design language.

That felt wrong for something people use when they are already uncertain. If you are trying to figure out whether something is trying to steal your money, the last thing you need is an interface that makes you more stressed.

The design is warm. Cream and parchment backgrounds. Butter yellow accents. Soft sky blue for interactive states. No neon. No stark white. No purple gradients.

More importantly: the entire interface is built around **Atkinson Hyperlegible**, a typeface designed by the Braille Institute specifically for people with low vision and dyslexia. It has exaggerated letterform distinctions, generous spacing, and characters that are deliberately hard to confuse with each other (l, 1, I are all distinct; 0 and O are clearly different). It is one of the few fonts with accessibility as its primary design goal rather than an afterthought.

Paired with Lora (a warm, readable serif) for headings. Line height sits at 1.75-1.8 throughout. Font sizes never drop below 0.72rem for meaningful content. The result is something that works for dyslexic users, low-vision users, and frankly anyone who has ever squinted at a dashboard at 11pm trying to work out if the course they just found is legitimate.

Scroll-triggered animations use IntersectionObserver — elements slide in as they enter the viewport rather than all at once. User messages come from the right, responses from the left. Score cards scale up gently. None of it is distracting. It is just alive enough to feel responsive.

---

## Architecture (the Cloudflare stack)

```
Browser (WebSocket)
    |
Cloudflare Worker (entry point)
    |
Durable Object — ScamCheckSession
    |-- Stores full conversation history
    |-- Stores past scan results (cached by URL)
    |-- Accepts WebSocket connections
    |-- Runs the 3-step analysis pipeline
         |
         |-- fetch() — page metadata
         |-- Reddit JSON API — community signals  
         |-- Workers AI (Llama 3.1 8B) — verdict + score
```

**Why Durable Objects for memory:** Durable Objects give you a single, consistent instance that persists across requests. The session state — conversation history, past scans — lives in SQLite storage attached to the DO. This means if you check a URL and then ask a follow-up question, the agent knows what you were talking about. If you paste the same URL again, it returns the cached result instantly instead of re-running the full pipeline.

**Why WebSockets:** The analysis pipeline takes a few seconds. Without WebSockets, you would be staring at a loading spinner with no feedback. With WebSockets, the agent sends incremental status updates ("Fetching page info...", "Scanning Reddit...", "Running AI analysis...") as each step completes. The experience feels like watching something think rather than waiting for something to finish.

---

## Running it locally

```bash
git clone https://github.com/kalpanajoycedovari/cf_ai_scamcheck_agent
cd cf_ai_scamcheck_agent
npm install
wrangler login
npm run dev
```

Open `http://localhost:8787`

Note: Workers AI always runs remotely even in local dev mode. You will need a Cloudflare account and a registered workers.dev subdomain for the AI binding to work. If you hit error 1031, the model is rate-limiting your free tier — either wait a moment and retry, or deploy directly with `npm run deploy`.

---

## Deploying

```bash
npm run deploy
```

That is it. Wrangler handles the rest.

Your live URL will be `https://cf-ai-scamcheck-agent.<your-subdomain>.workers.dev`

---

## The live deployment

https://cf-ai-scamcheck-agent.dovarikalpanajoyce.workers.dev

---

## Built with

Cloudflare Workers, Durable Objects, Workers AI (Llama 3.1 8B), WebSockets, Cloudflare Pages/Assets, Reddit public JSON API, Atkinson Hyperlegible, Lora, TypeScript, and a healthy scepticism about anything that promises passive income in 30 days.

---

## Prior work

ScamScan — the project that started this. Built with Python, Streamlit, TextBlob sentiment analysis, SQLite, and the Reddit JSON API. Scraped 6,000+ posts across 20 subreddits to build a trust scoring system for online courses and products. That project established the signal detection logic that this agent now runs through an LLM.

The Reddit scraping approach, the keyword detection, the sentiment weighting — all of that thinking came from ScamScan. ScamCheck Agent is what it grows into when you add memory, conversation, and a model that can reason about context rather than just count keywords.

---

*Built as part of the Cloudflare AI application assignment. All work original. AI-assisted development documented in PROMPTS.md.*