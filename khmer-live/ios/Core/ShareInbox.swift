// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// Core/ShareInbox.swift — targets: KhmerLive app, KhmerLiveShare extension, KhmerLiveCoreTests.
// Foundation only.
//
// Hand-over of shared files (screenshots, Telegram voice messages, text) from the share extension
// to the app, through the App Group container:
//
//   <group>/inbox/<id>/data        the bytes, written first
//   <group>/inbox/<id>/meta.json   SharedItem, written LAST and atomically — an item without meta is
//                                  incomplete and invisible (the extension may be killed mid-write)
//
// The app lists items, hands their bytes to the web app (pendingShares / readShare) and deletes
// each one when the web app calls releaseShare. Anything older than 24 hours is deleted on the next
// look, so nothing shared lingers on the phone (project rule 5 spirit: nothing kept by accident).
// Files are written with complete-until-first-unlock protection.
//
// The root folder is injected, so tests run in a temporary folder.

import Foundation

struct ShareInbox {
    let root: URL
    var maxItemBytes = 25 * 1024 * 1024
    var maxAge: TimeInterval = 24 * 3600

    enum InboxError: Error, Equatable { case tooLarge, empty, unsupported, writeFailed }

    init(root: URL) { self.root = root.appendingPathComponent("inbox", isDirectory: true) }

    /// The App Group container, or nil when the App Group is not provisioned (e.g. a sideloading
    /// tool that does not register it — see docs/IOS_BUILD_WINDOWS.md).
    static func appGroup(_ id: String) -> ShareInbox? {
        #if os(iOS) || os(macOS)
        guard let u = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: id) else { return nil }
        return ShareInbox(root: u)
        #else
        return nil
        #endif
    }

    // MARK: classify

    /// "image" | "audio" | "text" from a MIME type or a file extension; nil = not accepted.
    static func kind(mime: String, name: String) -> String? {
        let m = mime.lowercased()
        if m.hasPrefix("image/") { return "image" }
        if m.hasPrefix("audio/") || m == "application/ogg" { return "audio" }
        if m.hasPrefix("text/plain") { return "text" }
        let ext = (name as NSString).pathExtension.lowercased()
        switch ext {
        case "jpg", "jpeg", "png", "heic", "heif", "gif", "webp": return "image"
        case "ogg", "oga", "opus", "m4a", "mp3", "wav", "aac", "caf", "amr", "flac": return "audio"
        case "txt": return "text"
        default: return nil
        }
    }

    static func mime(forExtension ext: String) -> String {
        switch ext.lowercased() {
        case "jpg", "jpeg": return "image/jpeg"
        case "png": return "image/png"
        case "heic": return "image/heic"
        case "heif": return "image/heif"
        case "gif": return "image/gif"
        case "webp": return "image/webp"
        case "ogg", "oga", "opus": return "audio/ogg"
        case "m4a": return "audio/mp4"
        case "mp3": return "audio/mpeg"
        case "wav": return "audio/wav"
        case "aac": return "audio/aac"
        case "caf": return "audio/x-caf"
        case "amr": return "audio/amr"
        case "flac": return "audio/flac"
        case "txt": return "text/plain"
        default: return "application/octet-stream"
        }
    }

    /// Latin-only, short, no path characters (export rule of the project: Khmer names broke downloads).
    static func safeName(_ raw: String, fallback: String) -> String {
        let base = (raw as NSString).lastPathComponent
        let allowed = Set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-")
        var out = String(base.map { allowed.contains($0) ? $0 : "_" })
        while out.hasPrefix(".") { out.removeFirst() }
        if out.replacingOccurrences(of: "_", with: "").isEmpty || out.isEmpty { out = fallback }
        return String(out.suffix(80))
    }

    // MARK: write (share extension)

    @discardableResult
    func add(data: Data, name: String, mime: String, now: Date = Date()) throws -> SharedItem {
        guard !data.isEmpty else { throw InboxError.empty }
        guard data.count <= maxItemBytes else { throw InboxError.tooLarge }
        guard let type = ShareInbox.kind(mime: mime, name: name) else { throw InboxError.unsupported }
        let id = String(format: "%013.0f-", now.timeIntervalSince1970 * 1000) + UUID().uuidString.prefix(8).lowercased()
        let dir = root.appendingPathComponent(id, isDirectory: true)
        let fallback = type == "text" ? "shared.txt" : type == "audio" ? "shared-audio" : "shared-image"
        let item = SharedItem(id: id, type: type, name: ShareInbox.safeName(name, fallback: fallback), mime: mime, size: data.count)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try data.write(to: dir.appendingPathComponent("data"), options: ShareInbox.writeOptions)
            let meta = try JSONEncoder().encode(item)
            try meta.write(to: dir.appendingPathComponent("meta.json"), options: ShareInbox.writeOptions)
        } catch {
            try? FileManager.default.removeItem(at: dir)
            throw InboxError.writeFailed
        }
        return item
    }

    func addText(_ text: String, now: Date = Date()) throws -> SharedItem {
        try add(data: Data(text.utf8), name: "shared.txt", mime: "text/plain; charset=utf-8", now: now)
    }

    private static var writeOptions: Data.WritingOptions {
        #if os(iOS)
        return [.atomic, .completeFileProtectionUntilFirstUserAuthentication]
        #else
        return [.atomic]
        #endif
    }

    // MARK: read (app)

    /// Complete items, oldest first. Deletes incomplete or expired leftovers.
    func list(now: Date = Date()) -> [SharedItem] {
        let fm = FileManager.default
        guard let names = try? fm.contentsOfDirectory(atPath: root.path) else { return [] }
        var out: [SharedItem] = []
        for n in names.sorted() {
            let dir = root.appendingPathComponent(n, isDirectory: true)
            let attrs = try? fm.attributesOfItem(atPath: dir.path)
            let created = (attrs?[.creationDate] as? Date) ?? (attrs?[.modificationDate] as? Date) ?? now
            let metaURL = dir.appendingPathComponent("meta.json")
            guard let d = try? Data(contentsOf: metaURL), let item = try? JSONDecoder().decode(SharedItem.self, from: d),
                  item.id == n else {
                // incomplete: give a running extension a minute to finish before cleaning up
                if now.timeIntervalSince(created) > 60 { try? fm.removeItem(at: dir) }
                continue
            }
            if now.timeIntervalSince(created) > maxAge { try? fm.removeItem(at: dir); continue }
            out.append(item)
        }
        return out
    }

    /// Bytes [offset, offset+length) of an item; empty Data when out of range or unknown.
    func read(id: String, offset: Int, length: Int) -> Data {
        guard ShareInbox.validId(id), offset >= 0, length > 0,
              let h = try? FileHandle(forReadingFrom: root.appendingPathComponent(id).appendingPathComponent("data"))
        else { return Data() }
        defer { try? h.close() }
        do {
            try h.seek(toOffset: UInt64(offset))
            return try h.read(upToCount: length) ?? Data()
        } catch { return Data() }
    }

    func release(id: String) {
        guard ShareInbox.validId(id) else { return }
        try? FileManager.default.removeItem(at: root.appendingPathComponent(id, isDirectory: true))
    }

    /// ids are generated above; anything else (e.g. "../") is refused.
    static func validId(_ id: String) -> Bool {
        !id.isEmpty && id.count <= 40 && id.allSatisfy { $0.isASCII && ($0.isNumber || $0.isLetter || $0 == "-") }
    }
}
