# Khmer Live 4.1.1 — simple phone checklist (connection and long Live Media)

**None of this has been done yet.** 4.1.1 was checked only with automated tests: scripted servers, fake networks and a fake clock, no real phone, no real provider (see `docs/RELEASE_4.1.1.md` §6). Only this list can show that the fix works on the owner's phone.

Do it after the deployment chat installs the 4.1.1 ZIP and the APK, and only once the owner approves deployment. Write *pass / fail / note* in the last column. If something fails: open **Profile → Diagnostics → Connection and continuity**, press **Copy report** and send it. The report has no keys, codes or translated words.

Phones: the owner's Samsung first, then the Xiaomi/Redmi and the Galaxy Z Fold if possible. Use YouTube or any video app.

## A. The reported problem

| # | Do this | Expected | Result |
|---|---|---|---|
| A-1 | Live media → **Start** (Standard engine), play a video with speech. Watch the first 30 seconds. | No "No internet" while the phone's internet works. Khmer voice and subtitles start. | |
| A-2 | Diagnostics → Connection and continuity during A-1. | Network type (Wi-Fi / mobile), "verified", server reachable with a ping time, the recogniser and translator names. | |
| A-3 | If any amber message appears, read it. | It names the real cause: "Cannot reach the server", "Translation service is having trouble", "Free service asked to wait", or (only without internet) "No internet". It continues by itself. | |

## B. Internet goes away and comes back

| # | Do this | Expected | Result |
|---|---|---|---|
| B-1 | During Live media, switch on **Airplane mode** for 1 minute, then off. | "No internet — will continue by itself". Translation is NOT stopped. Within a few seconds of the internet returning: "Translation resumed", and the CURRENT dialogue is translated (nothing old is read out). | |
| B-2 | Same with Wi-Fi off for 5 minutes (mobile data off too). | Same as B-1. The session is still running after 5 minutes (4.1.0 stopped here). | |
| B-3 | Walk away from the Wi-Fi so the phone moves to mobile data (or switch Wi-Fi off with mobile data on). | At most a short amber message, then it continues by itself. No second "allow screen sharing" question. | |
| B-4 | Start Live media with Airplane mode ON, wait 2 minutes, switch it off. | It waits ("No internet"), then starts translating by itself. | |

## C. Hours of use

| # | Do this | Expected | Result |
|---|---|---|---|
| C-1 | Watch a film or several episodes for **at least 2 hours** without touching the phone (screen may go dark if the phone allows it). | Still translating at the end. Diagnostics shows the session length and how many interruptions recovered. | |
| C-2 | Pause the video for **30 minutes**, then play again. | The translation is still on and continues by itself when the speech returns (4.1.0 could stop after 2 hours of silence; now it only waits quietly). | |
| C-3 | If possible, one **4-hour** session (plugged in is fine). | Still translating. Note the battery used per hour if not plugged in. | |

## D. Things that must still stop or ask

| # | Do this | Expected | Result |
|---|---|---|---|
| D-1 | Tap Android's "Stop sharing" chip (or lock the screen on Android 15+). | It says Android ended the capture and offers **Continue**. One tap on Continue shows Android's own permission dialog; nothing starts without it. The microphone is never used instead. | |
| D-2 | Stop with the Stop button. | It stops at once and stays stopped. | |
| D-3 | (Only if the free daily allowance is really used up.) | It stops and says when it comes back. It never switches to anything paid. | |

## E. Diagnostics report

| # | Do this | Expected | Result |
|---|---|---|---|
| E-1 | Close the app completely after a session with an interruption, open it again, go to Diagnostics. | The recent interruptions (time, cause, how long) are still listed. | |
| E-2 | Copy report and paste it into a note. | It shows versions (website, APK, bridge), network, server status, providers, last error with its HTTP status, interruptions, battery restrictions, capture consent. It contains no access code, key, token or translated sentence. | |
| E-3 | Look at "Battery" in the report on the Xiaomi/Redmi or Samsung. | If it says the app is restricted or optimised, press **Open battery settings** (Diagnostics → Device and app), allow Khmer Live to run without restriction, and repeat C-1. | |

## F. Nothing else changed

| # | Do this | Expected | Result |
|---|---|---|---|
| F-1 | Look at home, Live media, floating subtitles, the floating controller in light and dark. | Same 4.1 Prism design and animations. | |
| F-2 | Switch «ខ្មែរ \| English». Try text translation, two-way conversation, camera, a meeting, the dictionary, history. | All as in 4.1.0. | |
| F-3 | Try Gemini Live (if enabled on the server) for 15 minutes with one Wi-Fi drop. | It reconnects by itself or moves to Standard with a notice. Subtitles are not duplicated. | |
