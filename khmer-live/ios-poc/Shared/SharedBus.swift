// UNCOMPILED PROOF OF CONCEPT — written on Linux without Xcode, a Mac or an iPhone.
// Never compiled, never run. Expect compiler errors. See ios-poc/README.md.
//
// Shared/SharedBus.swift — target membership: app AND extension.
//
// How the broadcast extension hands Khmer text to the app (ReplayKit route only):
//   • one small JSON file per line in the App Group container, named by sequence number, written
//     atomically — the order heard is the order of the file names (project rule 8);
//   • a Darwin notification (no payload) tells the app to look;
//   • the app deletes each file as soon as it has read it. The folder is emptied at every start and
//     stop. Nothing is kept as history (project rule 5).
// Darwin notifications reach the app only while its process is running — see README "keeping the
// app alive".

import Foundation

struct KLLine: Codable, Identifiable {
    let seq: Int
    let source: String          // what was recognised (shown if the translation failed — rule 4)
    let lang: String
    let khmer: String           // empty when the translation failed
    let failed: Bool
    /// Why there is no Khmer text: a backend code ("translate_failed", "free_exhausted" …),
    /// "stt_failed" (a recording could not be recognised) or "skipped" (network too slow). nil = fine.
    let note: String?
    var id: Int { seq }
}

struct KLStatus: Codable {
    var running = false
    /// "listening", "translating", or a final backend code such as "free_exhausted".
    var state = "idle"
    var resetAt = 0
    var recordingsSent = 0
    var inputFormat = "-"
    var nonSilentBuffers = 0
    var silentBuffers = 0
    var updatedAt = 0.0
}

enum SharedBus {
    private static var root: URL? { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: KLConfig.appGroup) }
    private static var queueDir: URL? { root?.appendingPathComponent("queue", isDirectory: true) }
    private static var statusFile: URL? { root?.appendingPathComponent("status.json") }

    // ---- lines -------------------------------------------------------------------------------------
    static func clearQueue() {
        guard let dir = queueDir else { return }
        try? FileManager.default.removeItem(at: dir)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }

    static func post(_ line: KLLine) {
        guard let dir = queueDir, let data = try? JSONEncoder().encode(line) else { return }
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let url = dir.appendingPathComponent(String(format: "%09d.json", line.seq))
        try? data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        notify(KLConfig.noteLine)
    }

    /// Reads and removes everything waiting, in order.
    static func drain() -> [KLLine] {
        guard let dir = queueDir,
              let names = try? FileManager.default.contentsOfDirectory(atPath: dir.path) else { return [] }
        var out: [KLLine] = []
        for n in names.filter({ $0.hasSuffix(".json") }).sorted() {
            let u = dir.appendingPathComponent(n)
            if let d = try? Data(contentsOf: u), let l = try? JSONDecoder().decode(KLLine.self, from: d) { out.append(l) }
            try? FileManager.default.removeItem(at: u)
        }
        return out
    }

    // ---- status ------------------------------------------------------------------------------------
    static func writeStatus(_ s: KLStatus) {
        var s = s; s.updatedAt = Date().timeIntervalSince1970
        guard let f = statusFile, let d = try? JSONEncoder().encode(s) else { return }
        try? d.write(to: f, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        notify(KLConfig.noteStatus)
    }

    static func readStatus() -> KLStatus {
        guard let f = statusFile, let d = try? Data(contentsOf: f), let s = try? JSONDecoder().decode(KLStatus.self, from: d) else { return KLStatus() }
        return s
    }

    // ---- Darwin notifications ----------------------------------------------------------------------
    static func notify(_ name: String) {
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(name as CFString), nil, nil, true)
    }

    /// Keeps the handlers alive; one observer object per process.
    final class Observer {
        private var handlers: [String: () -> Void] = [:]
        init() {}
        func on(_ name: String, _ handler: @escaping () -> Void) {
            handlers[name] = handler
            CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), Unmanaged.passUnretained(self).toOpaque(),
                { _, observer, name, _, _ in
                    guard let observer, let name else { return }
                    let me = Unmanaged<Observer>.fromOpaque(observer).takeUnretainedValue()
                    me.handlers[name.rawValue as String]?()
                }, name as CFString, nil, .deliverImmediately)
        }
        deinit { CFNotificationCenterRemoveEveryObserver(CFNotificationCenterGetDarwinNotifyCenter(), Unmanaged.passUnretained(self).toOpaque()) }
    }
}
