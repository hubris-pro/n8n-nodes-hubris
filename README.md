# n8n-nodes-hubris

Official [n8n](https://n8n.io) community nodes for [Hubris](https://hubris.pro) — one API key for Claude, GPT, Gemini, DeepSeek and 500+ other models, paid in rubles.

The package ships two nodes:

- **Hubris** — a regular node with text, image, audio, video, YouTube, embedding, rerank, decision and account operations. Can be used as a tool by AI Agents.
- **Hubris Chat Model** — a sub-node that plugs any text model from the Hubris catalog into the AI Agent, chains and other LangChain-style nodes.

Documentation in Russian: https://hubris.pro/docs/integrations/n8n

## Installation

**n8n Cloud and verified community nodes:** open the nodes panel, search for "Hubris" and click Install.

**Self-hosted n8n:** go to *Settings → Community Nodes → Install*, enter `n8n-nodes-hubris` and confirm. To let AI Agents use the Hubris node as a tool on self-hosted instances, start n8n with `N8N_COMMUNITY_PACKAGES_ALLOW_TOOL_USAGE=true`.

Requirements: n8n 1.100 or newer (Node.js 22). The Hubris Chat Model sub-node uses `@n8n/ai-node-sdk` on n8n 2.20+ and falls back to the LangChain client bundled with older n8n versions, so it works on both.

## Credentials

Create a **Hubris API** credential:

| Field | Value |
| --- | --- |
| API Key | an inference key from https://hubris.pro/keys (starts with `sk-gw-`) |
| Base URL | **Hubris (api.hubris.pro)** — the default; **Hubris Legacy (api.hubris.pw)** — the previous endpoint, still working; **Custom** — a proxy or staging URL |

The credential test calls `GET /v1/key`, so a wrong or disabled key is reported right away.

## Operations

| Resource | Operation | What it does |
| --- | --- | --- |
| Text | Chat | `POST /chat/completions`. Simple prompt or full messages array, JSON mode / JSON Schema, reasoning effort, tools. **Attachments**: PDF and other documents (`file`), images, YouTube links or video files (`video_url`, with `processing`), voice recordings (`input_audio`, format from the file name; OpenAI models do not take FLAC and AAC). **Voice Answer**: models with audio output (`openai/gpt-audio`) answer with speech, returned as a WAV or MP3 file plus its transcript. **Fallback Models** (up to 10, tried in order when the main model fails), **Tool Choice** (auto, none, required or a specific tool), **Parallel Tool Calls**, **Seed**. |
| Text | Response | `POST /responses`. Plain text or input items, instructions, JSON Schema output. |
| Embedding | Embed | `POST /embeddings`. One text or a JSON array batch; one item per vector. **Input Images** (binary fields or https links) and **Input Media** (recordings, videos and documents from binary fields) are embedded together with the text into one vector, on models marked *text and images*, *audio*, *video* or *documents*. |
| Image | Generate | Creates or edits pictures. **Input Images** (binary fields or https links) for editing, combining or style references; aspect ratio, resolution, quality, transparent background, output format, seed; region edit by **mask** (FLUX 3.1) or **markup** (GPT Image 2.6); **Provider Options** (a JSON object sent as `provider.options.<vendor>`: `moderation` for GPT Image, `safety_tolerance` for FLUX, `style` for Recraft); animated GIF with **Frame Count** and **Frame Duration** (GPT Image 2.6). Models that draw in chat (Nano Banana, GPT-5 Image) are called through `/chat/completions` automatically. Each picture comes back as a binary field. |
| Audio | Transcribe | `POST /audio/transcriptions`. Reads an audio file from a binary field (wav, mp3, flac, m4a, ogg, webm, aac). **Identify Speakers** (`diarize`: the speaker number is in `segments[].speaker` and `words[].speaker` of Verbose JSON), **Key Terms** (up to 1000) and **Timestamp Granularities** (segment and word timestamps in Verbose JSON). |
| Audio | Generate Speech | `POST /audio/speech`. Voice from the model's list, speed, **Instructions** (how to speak, in plain words). **Input References** for models marked *voice samples*: recordings of the voice to speak with (up to the model's limit, shown in the list), a picture, or a video link to make sound for (then *Voice* stays empty). **Separate Tracks** splits one recording into speech, sound effects and music, each in its own binary field. Returns an MP3, WAV or PCM file in a binary field (MP3 by default, WAV for models without MP3). |
| Video | Generate | `POST /videos`. Prompt, first and last frame, **Input References** (up to 4: images by binary field or link, one video by https link), upscale factor and creativity for upscale models, **Provider Options** (`provider.options.<vendor>.parameters`, checked against `allowed_passthrough_parameters` of `GET /videos/models`; HeyGen avatars need `voice_id`), **Idempotency Key** (a retried request returns the job already started). Starts the job and returns its ID and status right away — the node never waits. |
| Video | Get | Checks a job by ID and downloads the MP4 once `status` is `completed`. Videos are stored for 72 hours. |
| YouTube | Transcribe | `POST /video/transcriptions`. A public video by link: **Exact** — word-for-word transcript with `[HH:MM:SS]` timestamps, optionally with speakers; **Fast** — a summary with key points, several times cheaper on long videos. Returns `text`, `video` (`id`, `title`, `duration_sec`), `truncated` and `cost_rub`. Unavailable, live and over 4-hour videos are refused for free. |
| Document | Rerank | `POST /rerank`. Sorts up to 1000 documents (one per line, or a JSON array of strings, `{text}` or `{text, image}`) by a query; returns `results` with `index` and `relevance_score`. |
| Decision | Ask | `POST /decisions`. Yes/no (`noul`), choice and scale (`score`) questions about a text or JSON state, answered with probabilities in one request. |
| Account | Get Key Info | `GET /key`: spending limit, usage in the current period, balance. |
| Account | Get Usage | `GET /usage`: requests, tokens and cost for a period (today, 24 hours, 7 or 30 days, month to date, or a custom range), optionally by hour or day; by key or model with a management key. |
| Account | Get Credits | `GET /credits`: main and bonus balance, in kopecks and rubles. Needs a management key. |
| Account | Get Transactions | `GET /transactions`: top-ups, charges, refunds and bonuses, one item each, with Return All or Limit and filters by type and time. Needs a management key. |

Every response that carries Hubris' `usage.cost` (kopecks) also gets a `cost_rub` field with the same amount in rubles. Image generation and speech responses carry no cost field; check the [usage log](https://hubris.pro/logs) for those.

Models are picked from the live catalog (`GET /models`), filtered by the modality of the operation. The list shows the price and what each model can do: how many input images it takes, region edit, transparent background, speed range, speaker labels, whether a video model needs a source video or photo. Before sending a request the node checks the selected model's limits from the catalog (input image count, speed range, instructions, speaker labels, key terms, reference kinds) and stops with a clear message instead of a failed paid call. Any model ID can also be given as an expression; IDs missing from the catalog are sent as is.

## Hubris Chat Model

Add **Hubris Chat Model** to an AI Agent, Basic LLM Chain or any node with a *Model* input, pick a model from the catalog and connect the credential. Options cover temperature, top-p, penalties, max tokens, reasoning effort, timeout and retries. Temperature and top-p are sent only when set explicitly: Claude 5 models reject them.

For vector stores use the built-in **Embeddings OpenAI** sub-node with an *OpenAI* credential pointing at `https://api.hubris.pro/v1` and your Hubris key.

## Example workflow

Generate an article and a cover image, then post both to your CMS:

1. **Hubris → Text → Chat** — model `anthropic/claude-sonnet-5`, prompt `Write a 300-word article about {{ $json.topic }}`.
2. **Hubris → Text → Chat** — model `openai/gpt-4o-mini`, Response Format *JSON Schema* with `{ "type": "object", "properties": { "prompt": { "type": "string" } }, "required": ["prompt"] }`, prompt `Describe a cover image for this article: {{ $json.text }}`.
3. **Hubris → Image → Generate** — model `google/gemini-2.5-flash-image`, prompt `{{ $json.json.prompt }}`.
4. Your CMS node — text from step 1, image from the `data` binary field of step 3.

## More examples

**Ask about a PDF.** **HTTP Request** downloads the file (Response Format *File*) → **Hubris → Text → Chat**, model `anthropic/claude-sonnet-5`, prompt `List the deadlines in this contract`, **Attachments** → *File (PDF)* from the `data` binary field.

**Answer a voice message.** A messenger trigger gives the recording in `data` → **Hubris → Text → Chat**, model `google/gemini-3.8-flash`, prompt `Reply to this message`, **Attachments** → *Audio* from `data`. Add **Voice Answer** with `openai/gpt-audio` to reply with speech.

**Who said what.** **Hubris → Audio → Transcribe**, model `microsoft/mai-transcribe-2.5`, Response Format *Verbose JSON*, **Identify Speakers** on, **Key Terms** `Hubris, n8n`. Each item of `segments` and `words` carries `speaker`.

**Notes from a webinar.** **Hubris → YouTube → Transcribe**, Video URL `{{ $json.link }}`, Mode *Fast* → **Hubris → Text → Chat** with `List the action items: {{ $json.text }}`.

**Speak in your own voice.** **Hubris → Audio → Generate Speech**, model `bytedance-seed/seed-audio-1-5`, Voice empty, **Input References** → *Voice Sample* from the `data` binary field (a clean WAV or MP3 of the voice).

**Find similar products by photo.** **Hubris → Embedding → Embed**, model `cohere/embed-v4`, Input `{{ $json.title }}`, **Input Images** → the product photo by URL → store `embedding` in your vector database.

**Search recordings by meaning.** **Hubris → Embedding → Embed**, model `google/gemini-embedding-2`, **Input Media** → *Audio* from the `data` binary field → store `embedding` in your vector database; embed the search phrase the same way and compare.

**A HeyGen avatar.** **Hubris → Video → Generate**, model `heygen/avatar-iv`, prompt the words to say, **Input References** → the face photo, **Provider Options** `{"voice_id": "<HeyGen voice ID>"}`, **Idempotency Key** `{{ $json.orderId }}`.

**Edit a product photo.** **Hubris → Image → Generate**, model `black-forest-labs/flux-3-1-image`, prompt `A blue glass ball`, **Input Images** → the photo from `data`, **Mask Binary Field** `mask` (black image of the same size with the area to redraw in white).

**Search a knowledge base.** Vector search returns 50 candidates → **Hubris → Document → Rerank**, model `cohere/rerank-v3.5`, query `{{ $json.question }}`, documents `{{ $json.candidates }}` (a JSON array), Top N `5` → pass `results` to **Hubris → Text → Chat**.

**Route a support email.** **Hubris → Decision → Ask**, model `typesafe/jev-1.13`, State `{{ $json.body }}`, Questions `{"urgent": {"type": "noul", "instructions": "Is it urgent?"}, "team": {"type": "choice", "instructions": "Which team should answer?", "criteria": {"billing": "Payments", "tech": "Errors"}}}` → **Switch** on `answers.team.choice`.

## Waiting for a video

Video generation runs on the provider side and takes minutes, so the node never blocks the workflow. Build the wait yourself:

1. **Hubris → Video → Generate** — returns `{ id, status: "pending" }`.
2. **Wait** — 30 seconds.
3. **Hubris → Video → Get** — Video ID `{{ $('Hubris').item.json.id }}`.
4. **If** — `{{ $json.status }}` equals `completed`? Yes: continue, the MP4 is in the `data` binary field. No: back to the Wait node.

The same job ID also works from another workflow or a later run, as long as it is fetched within 72 hours.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## Errors

API errors keep the HTTP status and Hubris' message, so `402 Insufficient balance`, `429 daily_limit_exceeded` and `401 invalid_api_key` are visible in the execution log and can be handled with *Continue On Fail*.

## Development

```bash
npm install
npm run lint
npm run build
npm test
npm run dev   # starts a local n8n with the package loaded
```

Releases are published from GitHub Actions with npm provenance (`npm run release`).

## License

[MIT](LICENSE.md)
