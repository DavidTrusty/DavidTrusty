// UNCOMPILED PROOF OF CONCEPT — written on Linux without Xcode, a Mac or an iPhone.
// Never compiled, never run. Expect compiler errors. See ios-poc/README.md.
//
// Shared/Pipeline.swift — target membership: app AND extension.
//
// recording (PCM) → api/transcribe.php → api/translate.php → KLLine, in the order heard.
// Port of the request logic of WhisperHttpStt + the "one translation request per recording" rule:
//   • at most 2 recordings being recognised at once, results delivered in order;
//   • the last ~200 characters recognised go along as context; the language is hinted once it has
//     been stable twice, and every 6th recording goes without a hint as a re-check;
//   • translations run strictly one after another (order, no duplicates — project rule 8);
//   • anything recognised as Khmer is ignored: the target language is never a source. This is also
//     the last line of defence against translating the app's own Khmer voice;
//   • a failure is never silent (rule 4): the line is emitted with `failed` and a note;
//   • free_exhausted / limit_reached / not_approved / unauthorized stop everything. There is no
//     fallback to anything paid (rule 9) — the phone cannot even ask for it.
//
// Memory: at most `maxWaiting` recordings wait (each ≤ 800 kB, normally ≤ 192 kB) plus 2 in flight.

import Foundation

actor Pipeline {
    private enum Outcome { case text(String, String), empty, failed(String) }

    private let api: KLApi
    private let emit: @Sendable (KLLine) -> Void
    private let onState: @Sendable (_ state: String, _ resetAt: Int) -> Void
    private let onPartial: (@Sendable (_ khmerSoFar: String) -> Void)?

    private let maxWaiting = 6
    private var waiting: [(id: Int, pcm: Data)] = []
    private var done: [Int: Outcome] = [:]
    private var seq = 0, nextDeliver = 0, inFlight = 0, outSeq = 0
    private var tail = "", lang = "", langRuns = 0, sinceCheck = 0, failures = 0
    private var toTranslate: [(text: String, lang: String)] = []
    private var translating = false
    private var context: [KLContextPair] = []
    private var stopped = false
    private var listenSeconds = 0.0
    private(set) var stretch = 1.0
    private(set) var recordingsSent = 0

    init(api: KLApi,
         emit: @escaping @Sendable (KLLine) -> Void,
         onState: @escaping @Sendable (String, Int) -> Void,
         onPartial: (@Sendable (String) -> Void)? = nil) {
        self.api = api; self.emit = emit; self.onState = onState; self.onPartial = onPartial
    }

    /// One finished recording from the Chunker (16 kHz mono PCM16LE, no header).
    /// Returns the current stretch factor for the Chunker.
    @discardableResult
    func submit(_ pcm: Data) -> Double {
        guard !stopped else { return stretch }
        waiting.append((seq, pcm)); seq += 1
        if waiting.count > maxWaiting {
            // The network cannot keep up. Dropping is visible, never silent.
            let dropped = waiting.removeFirst()
            done[dropped.id] = .failed("skipped")
        }
        pump()
        return stretch
    }

    /// Seconds of audio sent for recognition since the last call (for api/usage.php).
    func takeListenSeconds() -> Double { defer { listenSeconds = 0 }; return listenSeconds }

    func stop() { stopped = true; waiting.removeAll(); toTranslate.removeAll(); done.removeAll() }

    // ---- recognition -------------------------------------------------------------------------------
    private func pump() {
        while inFlight < 2, !waiting.isEmpty, !stopped {
            let job = waiting.removeFirst()
            inFlight += 1
            let useHint = !lang.isEmpty && langRuns >= 2 && sinceCheck < 5
            sinceCheck = useHint ? sinceCheck + 1 : 0
            let hint = useHint ? lang : nil
            let prev = tail
            listenSeconds += Double(job.pcm.count) / Double(Chunker.bytesPerSecond)
            recordingsSent += 1
            Task { await self.recognise(id: job.id, pcm: job.pcm, hint: hint, previous: prev) }
        }
        deliver()
    }

    private func recognise(id: Int, pcm: Data, hint: String?, previous: String) async {
        do {
            let r = try await api.transcribe(wav: WavWriter.wav(pcm16le: pcm), languageHint: hint, previousWords: previous)
            failures = 0
            let n = klNormLang(r.language)
            let l = n == "und" ? lang : n
            if !r.text.isEmpty {
                if l == lang { langRuns += 1 } else { lang = l; langRuns = 1 }
                tail = String((tail + " " + r.text).suffix(200))
            }
            if let rem = r.remainingRequests { stretch = rem > 900 ? 1 : rem > 400 ? 1.4 : rem > 150 ? 2 : 3 }
            done[id] = r.text.isEmpty ? .empty : .text(r.text, l.isEmpty ? "und" : l)
        } catch let e as KLApiError {
            failures += 1
            done[id] = .failed(e.isFinal ? e.code : "stt_failed")
            if e.isFinal || failures >= 6 { halt(e.isFinal ? e.code : "stt_failed", e.resetAt) }
        } catch {
            done[id] = .failed("stt_failed")
        }
        inFlight -= 1
        pump()
    }

    private func deliver() {
        while let r = done[nextDeliver] {
            done[nextDeliver] = nil; nextDeliver += 1
            switch r {
            case .empty: break                                   // silence, music, noise
            case .failed(let note):
                emit(KLLine(seq: outSeq, source: "", lang: "und", khmer: "", failed: true, note: note)); outSeq += 1
            case .text(let t, let l):
                if l == "km" { break }                           // Khmer is never a source in TV mode
                toTranslate.append((t, l))
            }
        }
        if !translating, !toTranslate.isEmpty, !stopped {
            translating = true
            Task { await self.translateLoop() }
        }
    }

    // ---- translation: one request per recording, strictly in order -----------------------------------
    private func translateLoop() async {
        while !toTranslate.isEmpty, !stopped {
            let u = toTranslate.removeFirst()
            onState("translating", 0)
            let trimmed = u.text.trimmingCharacters(in: .whitespacesAndNewlines)
            let end = trimmed.range(of: "[.!?。！？…។][\"'”’»)\\]]*$", options: .regularExpression) != nil
            do {
                let km = try await api.translate(text: trimmed, srcLang: u.lang, endOfPhrase: end, context: context, onPartial: onPartial)
                context.append(KLContextPair(src: trimmed, tgt: km))
                if context.count > 6 { context.removeFirst() }
                // the interpreter prompt answers with nothing for filler/noise: then there is no line
                if !km.isEmpty { emit(KLLine(seq: outSeq, source: trimmed, lang: u.lang, khmer: km, failed: false, note: nil)); outSeq += 1 }
            } catch let e as KLApiError {
                // show what was heard; do not retry (no second, different translation of the same words)
                emit(KLLine(seq: outSeq, source: trimmed, lang: u.lang, khmer: "", failed: true, note: e.code)); outSeq += 1
                if e.isFinal { halt(e.code, e.resetAt) }
            } catch {
                emit(KLLine(seq: outSeq, source: trimmed, lang: u.lang, khmer: "", failed: true, note: "translate_failed")); outSeq += 1
            }
        }
        translating = false
        if !stopped { onState("listening", 0) }
    }

    private func halt(_ code: String, _ resetAt: Int) {
        guard !stopped else { return }
        stop()
        onState(code, resetAt)
    }
}
