# Changelog

All notable changes to `n8n-nodes-hubris`. Versions follow [semver](https://semver.org); every version is published from GitHub Actions with npm provenance.

## 0.4.3 — 2026-12-28

### Changed
- Package contact: the author email is now `support@hubris.pro`. No changes to the nodes.

## 0.4.2 — 2026-12-21

### Added
- **Embedding → Embed**: **Input Media** — recordings, videos and documents from binary fields are embedded together with the text into one vector, on models whose catalog row lists them (`google/gemini-embedding-2`). The model list marks *audio*, *video* and *documents*.

## 0.4.1 — 2026-12-21

### Added
- **Audio → Transcribe**: **Timestamp Granularities** (`segment`, `word`) for Verbose JSON, checked against the model's `transcription_capabilities`.
- **Image → Generate**: **Frame Count** (2–64) and **Frame Duration** (20–2000 ms) for animated GIF, on models that list GIF.
- **Text → Chat**: **Fallback Models** (`models`, up to 10), **Tool Choice**, **Parallel Tool Calls** and **Seed**.
- **Account**: **Get Usage** (`GET /usage`), **Get Credits** (`GET /credits`) and **Get Transactions** (`GET /transactions`, paged, one item per transaction).

### Changed
- **Image → Generate**: an output format the model does not list in its catalog row now stops the node before the request; workflows with such a format need it changed or cleared.
- **Audio → Generate Speech**: WAV is offered again, since the API now serves it for every model; it is the default for models without MP3.

## 0.4.0 — 2026-12-21

### Added
- **YouTube → Transcribe** (`POST /video/transcriptions`): a transcript of a public video by link, Exact (word for word with timestamps, optional speakers) or Fast (summary with key points). Returns `text`, `video`, `truncated` and `cost_rub`.
- **Audio → Generate Speech**: **Input References** — voice samples up to the model's limit (binary field or https link), one picture, or one video link to make sound for; **Separate Tracks** splits one WAV or MP3 recording into speech, sound effects and music, each track in its own binary field. *Voice* is no longer required: it stays empty with samples, and the node asks for it on models with a voice list.
- **Embedding → Embed**: **Input Images** are embedded together with the text into one vector, on models whose catalog row lists images.
- **Video → Generate**: **Provider Options**, sent as `provider.options.<vendor>.parameters` and checked against `allowed_passthrough_parameters` of `GET /videos/models` (HeyGen avatars without `voice_id` are refused before the request); **Idempotency Key** sent as the `Idempotency-Key` header.
- **Image → Generate**: **Provider Options**, sent as `provider.options.<vendor>` and merged with the FLUX mask.
- Model lists mark speech models with voice samples, video voicing and track separation, and embedding models that take images.

## 0.3.2 — 2026-12-21

### Fixed
- **Audio → Generate Speech**: WAV is no longer offered or sent, because `/audio/speech` accepts only MP3 and PCM. Gemini TTS without an explicit format got a 400; now the node picks MP3, or PCM for models without MP3. A workflow saved with WAV gets a message before the request that lists the formats the model accepts.

## 0.3.1 — 2026-12-20

### Changed
- The rerank operation moved to a **Document** resource (**Document → Rerank**), so the operation name no longer repeats the resource. Workflows built with 0.3.0 need the resource picked again.
- Messages the node shows before sending a request now name the parameter and say how to fix it in the error description.
- Placeholders start with "e.g.", parameter names in descriptions are in single quotes.

### Added
- `CHANGELOG.md` in the package and the repository; README examples for the operations added in 0.3.0.

## 0.3.0 — 2026-12-20

### Added
- **Text → Chat**: **Attachments**, each sent as a separate part of the user message: PDF and other documents (`file`), images (`image_url`), YouTube links or video files (`video_url`, optional `processing`), voice recordings (`input_audio`, format from the file name). OpenAI models refuse FLAC and AAC; the node says so before the request.
- **Text → Chat**: **Voice Answer** for models with audio output (`openai/gpt-audio`). The node sends `modalities: ["text","audio"]` with `stream: true`, reads the whole SSE body and returns the sound as a WAV (PCM16) or MP3 file plus its `transcript`.
- **Image → Generate**: **Input Images** (binary fields or https links) for editing, combining and style references; aspect ratio, resolution, quality, background, output format and compression, seed; region edit by mask (FLUX 3.1) and markup (GPT Image 2.6). Models that draw in chat (Nano Banana, GPT-5 Image) are called through `/chat/completions`. The file type comes from `media_type`, so vector images keep `.svg`.
- **Audio → Generate Speech**: **Instructions** (how to speak) and WAV output; without an explicit format the node picks MP3, or WAV for models without MP3.
- **Audio → Transcribe**: **Identify Speakers** (`diarize`) and **Key Terms** (`keyterms`, up to 1000).
- **Video → Generate**: **Input References** (up to 4; images by binary field or link, one video by https link), **Upscale Factor** and **Creativity** for upscale models.
- New resources: **Rerank** (`POST /rerank`) and **Decision → Ask** (`POST /decisions`).
- Model lists show what each model can do next to its price, and the node checks the selected model's limits from the catalog before sending a request.

## 0.2.2 — 2026-12-08
- Repository moved to the `hubris-pro` GitHub organization; releases are published from its Actions.

## 0.2.1 — 2026-11-28
- Code comments in English only (n8n review).

## 0.2.0 — 2026-11-27
- **Base URL** in the credentials is a list: Hubris (`api.hubris.pro`, default), Hubris Legacy (`api.hubris.pw`), Custom. Credentials saved before 0.2.0 keep working.

## 0.1.6 — 2026-09-03
- **Video → Generate** returns the job ID right away and **Video → Get** checks status and downloads the file; the node no longer waits or polls on its own (n8n review).

## 0.1.5 — 2026-09-03
- Codex categories limited to the ones allowed for community nodes (n8n review).

## 0.1.0 – 0.1.4 — 2026-09-02
- First releases: Hubris API credentials; Text (Chat, Response), Embedding, Image, Audio (Transcribe, Generate Speech), Video and Account operations; the Hubris Chat Model sub-node; voice list from the selected speech model; Chat Model support on n8n older than 2.20.
