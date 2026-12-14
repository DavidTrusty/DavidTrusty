# Visibility probe (test tool, not shipped)

Five build flavours, each a "host app" with a typical `<queries>` pattern (v4.0.2):
`gmail` (copy of Gmail's), `send` (declares SEND text/plain, like apps with a share picker), `processtext`
(declares PROCESS_TEXT), `none` (no queries) and `browser` (only finds browsers). Package names `t.probe.<flavour>`.
`android/tools/emulator-compat.sh` installs them all and reports what each one can see and what its real selection
menu shows. Start with `--ez share true` to also open the system share sheet with synthetic text.

A tiny app whose `<queries>` are a copy of Gmail's (`com.google.android.gm` 2025.03.02, from the Android 16 Google Play
emulator image). It has one selectable TextView and logs, under logcat tag `PROBE`:

- `PROBE count=N …` — what `queryIntentActivities(PROCESS_TEXT, text/plain)` returns **inside an app with Gmail's
  package visibility** (the same call the text-selection menu makes);
- `MENU items=N | Copy | … ` — the real items of the TextView selection menu after a long-press.

Build: `cd android/tools/visibility-probe && gradle assembleDebug` (needs `local.properties` with `sdk.dir`).
Run: install it and ChandyDocument on an emulator, `adb shell am start -n t.probe.gmail/t.probe.Main`,
`adb shell input swipe 200 330 200 330 2500`, `adb logcat -d -s PROBE:I`.
Also useful: `adb shell dumpsys package queries` lists which apps Gmail itself can see.

Note: TextView only offers process-text items when the view has an id (`canProcessText()`), hence `setId(...)`.
