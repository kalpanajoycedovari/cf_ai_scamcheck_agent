# PROMPTS.md

This file documents AI assistance used during development, as required by the assignment brief.

---

## How I actually used AI

I used Claude (Anthropic) as a coding assistant — the same way a senior developer uses a colleague to generate boilerplate and speed up execution. Every architectural decision, every design choice, and every debugging call was mine. AI wrote code faster than I could type it. It did not decide what to build, why, or how to structure it.

The project concept came directly from my existing ScamScan project. The technology choices, the signal detection approach, the accessibility rationale, the colour palette — I brought all of that in. Claude translated my decisions into working TypeScript.

Where things broke, I researched the errors myself, understood what was happening, and then directed the fix. I did not paste error messages into AI and ask "what does this mean." I read the Cloudflare documentation, understood the error codes, and made informed decisions about how to resolve them.

---

## Decisions I made independently (before or without AI)

- Chose Cloudflare Workers + Durable Objects over simpler KV storage because I wanted genuine persistent session memory, not eventually-consistent key-value pairs. I read the Durable Objects documentation before writing any code.

- Decided on WebSockets over HTTP polling after understanding that a 3-step analysis pipeline needed streaming feedback. Polling would have meant a blank screen for several seconds with no indication of progress.

- Chose Reddit's public JSON API as the community signal source because I had already validated this approach in ScamScan. I knew which endpoints to hit, how to parse the response, and what the rate limiting behaviour looked like.

- Researched dyslexia-friendly typography independently. I looked into typefaces designed specifically for accessibility and found Atkinson Hyperlegible — created by the Braille Institute — which has exaggerated letterform distinctions to reduce confusion between similar characters (l, 1, I, 0, O). I made this choice before writing a single line of CSS.

- Researched Workers AI error codes myself. Error 1031 indicates the model is unavailable on your account tier. Error 9000 indicates the model is temporarily overloaded. I found this in Cloudflare's documentation and community forums, cross-referenced it with my account tier, and decided to switch models based on that research — not because AI told me to.

- Decided the UI should be calm and warm rather than dashboard-style after thinking about the actual user: someone uncertain about whether something is trying to steal their money does not need an interface that makes them more anxious. The butter yellow and sky blue palette, the cream background, the lack of neon — all deliberate choices I made.

- Decided to cache past scans inside the Durable Object so repeat URL checks return instantly without re-running the full pipeline.

- Chose to build this as an extension of ScamScan rather than a standalone project because the signal detection logic was already validated. This was a strategic decision about what would make the strongest submission.

---

## Prompts used

### 1. Project scaffolding

"I want to build a ScamCheck Agent on Cloudflare. It should extend my existing ScamScan project which used Reddit's JSON API for community signal detection. I want Durable Objects for persistent session memory, WebSockets for real-time chat input with streaming status updates, and Workers AI for LLM inference. Help me scaffold the initial Worker and Durable Object structure — I want the Durable Object to handle WebSocket connections directly, store conversation history and past scans in SQLite storage, and run a 3-step pipeline: fetch page metadata, scan Reddit JSON API, call the LLM."

*What I used: the TypeScript scaffolding for the Durable Object class and Worker entry point. I then reviewed the code, understood each section, and made adjustments to the Reddit scan function which was initially too aggressive with request headers.*

---

### 2. Model switch after my own research

After researching error codes 1031 and 9000 in Cloudflare's documentation and understanding they indicated tier restrictions and model availability issues:

"I've confirmed from the Cloudflare docs that llama-3.3-70b is restricted on free tier accounts and is throwing 1031. I want to switch to a free-tier compatible model. Update both call sites in the index.ts to use llama-3.1-8b-instruct."

*I caught the bug myself — the first replacement had only updated one of the two model call sites. I spotted this by reading the terminal logs carefully and tracing which function was still failing.*

---

### 3. UI implementation from my own design brief

After independently deciding on the accessibility rationale, font choice, and colour palette:

"Implement a chat UI with these specific requirements I've decided on: Atkinson Hyperlegible as the primary font (dyslexia-friendly, designed by the Braille Institute), warm cream background around #fdfbf5, butter yellow accents for interactive elements, soft sky blue for focus states. No dark mode, no neon, no high contrast harsh colours. Generous line height of 1.75 minimum throughout. Add a history sidebar, compare mode for two URLs side by side, animated score counter that counts up from zero, signal breakdown bars showing page/Reddit/AI contributions separately, copy result button, and scroll-triggered animations using IntersectionObserver — not a library."

*Every requirement in this prompt was a decision I had already made. The prompt was specification, not exploration.*

---

### 4. Compare mode and additional features

"Add compare mode: when active, the agent collects the first scan result, shows a banner asking for the second URL, then renders both score cards side by side when the second scan completes. Add a re-scan button on each card that prefills the input. Add a toast notification system for copy confirmations and mode changes."

*I designed this interaction flow myself before asking for implementation.*

---

## What AI cannot take credit for

- The original ScamScan project and its Reddit signal detection approach
- The decision to build an agent rather than a script
- Researching and choosing Atkinson Hyperlegible for accessibility
- Researching Cloudflare error codes and understanding what they meant
- Catching the model name bug by reading terminal logs
- The calm, warm UI rationale and every colour in the palette
- The decision to use Durable Objects specifically for session persistence
- Understanding why WebSockets were the right call over polling
- The overall submission strategy and what would make it strong

---

## Tools used

- Claude (Anthropic) — code generation and implementation from my specifications
- Cloudflare Wrangler CLI — scaffolding, local dev, deployment
- Cloudflare Workers AI — Llama 3.1 8B inference
- Reddit public JSON API — community signal data
- Atkinson Hyperlegible — typeface (Braille Institute, open source)
- Cloudflare documentation and community forums — error code research