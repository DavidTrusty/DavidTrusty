# Changelog — Khmer Live

## 0.1.0 — 2026-12-02

First version.

- Mobile-first PWA (installable on iPhone, iPad, Android, Samsung tablets) with a Khmer interface: one Start/Stop button, detected language, headphone and internet indicators, live waveform, live Khmer subtitles, TV / Meeting / Conversation modes, settings, transcript with copy / share / TXT / PDF, full-screen subtitles, dark and light themes.
- Translation engine: streaming recognition with automatic language detection → early sentence/clause segmentation → context-aware translation → Khmer neural voice, with ordered playback, catch-up control, pause/resume, replay and automatic reconnection.
- PHP backend for shared cPanel hosting: access codes and device tokens, short-lived Azure tokens, server-built translation prompt with multi-provider failover, optional Whisper-style transcription, usage counters and spending limits, installation self-test page.
- Package `release/khmer-live-cpanel.zip` for upload through cPanel.
- Optional Node relay and native audio layer for a future native app (not built).
- Tested with automated and simulated tests only; not yet run against real speech services or on physical devices (`docs/TESTING_REPORT.md`).
