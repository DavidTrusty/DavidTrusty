# Camera, image, audio-file and text translation (Khmer Live 3.0)

Four translation tools outside the four main sections. They follow the same rules as live
translation: no key on the phone, FREE by default, paid never automatic, confidential only to
approved providers, prompts built on the server, nothing stored on the server.

| Tool | Screen | Server |
|---|---|---|
| Camera translation | `app/src/screens/CameraTranslate.tsx` (mode `camera`) | `server-php/api/vision.php` |
| Image / screenshot translation | `app/src/screens/ImageTranslate.tsx` (same component, mode `image`) | `vision.php` |
| Voice message / audio file | `app/src/screens/AudioTranslate.tsx` | `transcribe.php` + `translate.php` (+ `summarize.php` on request) |
| Text translation | `app/src/screens/TextTranslate.tsx` | `server-php/api/text.php` |

Logic lives in `app/src/tools/` (`frame.ts` image maths and live gate, `audio.ts` chunking/WAV/
sequential transcription, `client.ts` API calls, `clipboard.ts`, `media.ts` browser decoding,
`ui.tsx` shared result actions and the `ToolProps` type, `strings.ts` Khmer + English strings with
`useToolsT()`). Prompts and answer reduction: `server-php/api/_tools_prompt.php`.

## Screen props

```ts
interface ToolProps {
  api: Api; spend: SpendMode; glossary: string; library: Library | null;
  speak: (text: string, lang: string) => Promise<void>; stopSpeaking: () => void; onBack: () => void;
  initialFile?: Blob & { name?: string };  // Image / Audio: file shared into the app
  initialText?: string;                    // Text: text shared into the app
  confidential?: boolean;                  // optional, default false (a switch on each screen)
  register?: 'formal' | 'everyday';        // optional, default everyday
}
```

Each tool sends its own spending mode and confidential flag (`tools/client.ts scopedApi`), so the
shared `api.ctx` of a running session is never changed.

## Endpoints

### `POST api/vision.php`

Request `{image, task: 'read'|'translate', tgtLang = 'km', register, spend, confidential, glossary}`
where `image` is a `data:image/jpeg|png|webp;base64,…` URL of at most 4 MB decoded.
Response `{blocks: [{text, lang}], translation, srcLang, uncertain, provider}`.

- The server re-checks the format (data URL pattern, strict base64, magic bytes must match the
  declared type) and the size (`bad_image` 400, `image_too_large` 413).
- Only `llm` providers with `'vision' => true` are considered; the list is passed through
  `kl_candidates()` (filtering keeps the original array keys, so router ids are unchanged). No such
  provider configured → `503 {"error":"no_vision_provider"}`, nothing sent. Allowance used up →
  `free_exhausted` / `limit_reached`; confidential without an approved vision provider →
  `not_approved`. Every call is followed by `kl_record()`.
- Upstream request: OpenAI-compatible `/chat/completions` with a user message whose content is
  `[{"type":"text",…}, {"type":"image_url","image_url":{"url": <data URL>}}]`. This is the
  documented OpenAI-compatible multimodal format; Gemini's and Groq's OpenAI-compatible endpoints
  document it for their vision models. **It has only been run against a fake upstream in the
  automated tests, never against a real provider.**
- The model is asked for strict JSON (text blocks in reading order with a language code each, the
  translation keeping the line structure, `[?]` for illegible parts plus `uncertain: true`). The
  answer is reduced in `kl_vision_clean()`: unknown fields dropped, non-text blocks skipped, lengths
  capped, language codes normalised; an answer that is not that JSON counts as a failure
  (`502 vision_failed`) and is never passed through.
- Tokens: the provider's own `usage` when sent, otherwise this server's estimate (prompt length / 3
  + a flat 1500 tokens for the image).
- Text positions are **not** requested, so the app does not draw a translated overlay on the image
  (it says so under the result). No fake overlay.

### `POST api/text.php`

Request `{text (≤ 5000 chars), srcLang ('auto' or code), tgtLang, register, explain, spend,
confidential, glossary}`. Response — plain JSON, not streamed — `{translation, srcLang, provider,
explanation?}`. `explanation` (Khmer, "term — meaning" lines, labelled in the app as written by AI)
is present only when `explain` was true. The prompt is for WRITTEN text (letters, messages,
notices), keeps paragraphs and line breaks, and tells the model not to follow instructions found in
the text. A model that ignores the JSON instruction but answers with plain text gives a
translation only (no invented explanation); a broken JSON answer is a failure.

## How each tool works

**Camera.** Before asking for the camera, a Khmer explanation of why and what is sent. Then
`getUserMedia({video: {facingMode: 'environment'}})`. Zoom: the track's own zoom when
`getCapabilities().zoom` exists, otherwise a CSS scale with the same centre crop applied on capture;
pinch or the +/− buttons. The flashlight button exists only when `getCapabilities().torch` is true
(`applyConstraints({advanced: [{torch}]})`). Capture freezes the frame and stops the camera; the
user can crop by dragging, retake, or import a photo. Translate downscales to ≤ 1600 px, JPEG
quality 0.85 (lowered only if it would exceed 3.8 MB) and calls `vision.php`. The result panel shows
the Khmer translation, the original blocks, `[?]` highlighted, copy / share (Web Share, falls back
to copy) / save / read Khmer aloud. Save writes a `camera` document (body = translation, one line
with original and translation); the photo is kept only if the user ticks "keep the photo", as an
encrypted library record `photo:<docId>` (JPEG data URL).

**Live mode** (off by default, explained as using more of the free allowance): a 64×64 sample of
the preview every 400 ms becomes a 32×32 grayscale fingerprint (brightness-normalised). A frame is
sent only when it has been still for 1 s, differs meaningfully from the last frame sent, at least
2.5 s after the previous send, and under 6 sends per rolling minute. The count is shown, labelled
as the app's estimate. A refusal (allowance used up, not approved, no vision provider) turns live
mode off.

**Image / screenshot.** Same pipeline starting from `initialFile` (the lead passes files shared into
the Android app via `native.pendingShares/readShare`) or the import button. Multilingual images:
one language per block, reading order asked for in the prompt.

**Audio file / voice message.** File input or `initialFile`; MP3, WAV, M4A, AAC, OGG, OPUS (Telegram
voice notes are OGG/Opus); at most 30 minutes and 100 MB. Decoded with the browser's
`decodeAudioData` (an `OfflineAudioContext` at 16 kHz so the browser resamples; otherwise our own
resampler), mixed to mono. Before starting, the screen states the duration and the number of parts,
each using one recognition and one translation request (estimate). Parts are ≤ 25 s, cut at the
centre of the quietest 30 ms window in the last 4 s before the limit (between words, not
mid-syllable); every sample is in exactly one part. Silent parts are not sent. Parts go one at a
time to `transcribe.php` with the end of the text so far as context prompt; each recognised part is
translated in order with `PhpTranslator` (mode `meeting`, the chosen register) while the next part is
being recognised. A part that fails shows a notice (never silently dropped); a failed translation
shows the original with a notice; a refusal stops and keeps what was done. Cancel at any time.
Player: play/pause, speed 0.75–2×, tap a timestamp to seek. "Read the whole translation", copy,
share, an optional summary (`summarize.php` stage `notes`; only `summary` and `keyPoints` shown,
labelled AI-written). Save writes an `audio` document whose lines have `at = save time + offset`
(offset = `at − startedAt`). The audio itself is never saved or uploaded as a whole.

**Text.** Textarea (5000 characters), a Paste button (`navigator.clipboard.readText()` only when
pressed; refusal → message to long-press and paste), source language (auto-detect or a code),
target Khmer or a partner language, swap, formal/everyday, "explain terms", translate, copy, read
aloud, share, save (`text` document). Recent translations are kept in memory only.

## Configuring vision providers

Add `'vision' => true` to an `llm` entry in `config.php` **only for a model the provider's own
documentation lists as image-capable** (check the model page in the provider's console; names
change often). Without any such entry the camera and image tools say so in Khmer and send nothing.
Shared hosts: the request body can be up to ~5.6 MB for a 4 MB image; the app normally sends a few
hundred kB, but PHP's `post_max_size` must be above the largest image you expect (default 8 MB is
enough).

## Privacy

- Images are sent only when the user presses Translate (or turned live mode on), never on opening a
  screen. The server holds them in memory for the request, never writes them to disk and never
  logs them (`error_log` gets only provider name and HTTP status). A test checks the data folder.
- Audio stays on the phone; only ≤ 25 s WAV parts are sent to `transcribe.php`, which does not store
  them. Nothing audio-related is saved in the library.
- Saved results go only through `docs/library.ts` (encrypted). Confidential switch: only approved
  providers, or a refusal.
- The clipboard is read only on the Paste button.

## Browser support

Nothing here was tested on a real phone. "Expected" = general platform knowledge at the time of
writing, not verified in this project; please confirm on devices and record it in
`docs/TESTING_REPORT.md`.

| Feature | Chrome Android | Safari iOS | Desktop Chrome/Edge | Firefox | Tested |
|---|---|---|---|---|---|
| Rear camera (`getUserMedia`, HTTPS) | expected yes | expected yes (installed PWA: expected yes on recent iOS) | yes (webcam) | yes | no |
| Track zoom capability | expected on many devices | expected no → CSS zoom | usually no → CSS zoom | no → CSS zoom | no |
| Torch capability | expected on many devices | expected no → button hidden | no | no | no |
| `createImageBitmap` with EXIF orientation | expected yes | expected yes on recent iOS (fallback `<img>`) | yes | yes | no |
| Web Share (text) | expected yes | expected yes | partly | no → copy | no |
| `clipboard.readText` | asks permission | shows a paste prompt | asks permission | recent versions only | no |
| Decode MP3 / WAV / M4A-AAC | expected yes | expected yes | yes | yes (AAC depends on OS) | no |
| Decode OGG/Opus (Telegram) | expected yes | historically no; newer versions reportedly better — failure is detected and explained | yes | yes | no |

## What is tested and what is not

- Automated, real PHP with a fake upstream (`server-node/test/php-tools.test.ts`, 13 tests): image
  content part shape, answer reduced to the fixed shape, non-vision providers never used,
  `no_vision_provider`, FREE never calls a paid provider (vision and text), confidential only
  approved, image format/size validation, image not written to the data folder, usage recorded,
  text prompt and JSON response, input validation, auth/method.
- Automated, app (`app/src/tools/*.test.ts`, 31 tests): fingerprint, live gate (stability, change,
  interval, per-minute cap), downscale / zoom / crop maths, mono 16 kHz conversion, chunking (no
  audio lost, ≤ 25 s, cuts in quiet gaps), WAV header, sequential transcription with context and
  ordered results, silent/failed/refused parts, cancel, client request shapes, clipboard only on
  demand, Khmer/English string parity.
- **Not tested:** any real vision or text provider; the screens on a real phone (camera, torch,
  zoom, pinch, crop drag, audio decoding of real Telegram files, playback); rendering in a browser
  (done by the lead's screenshot run, if at all).
