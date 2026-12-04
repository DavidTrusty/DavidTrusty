// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// Tests/BridgeTests.swift — target: KhmerLiveCoreTests. Bridge message decoding, origin rule,
// JavaScript literals, base address, share inbox.

import XCTest

final class BridgeCallTests: XCTestCase {
    func call(_ m: String, _ a: [Any]) throws -> BridgeCall {
        let d = try JSONSerialization.data(withJSONObject: ["m": m, "a": a])
        return try BridgeCall.decode(String(decoding: d, as: UTF8.self))
    }

    func testEveryActionDecodes() throws {
        XCTAssertEqual(try call("setSession", ["tok", "https://translate.chandyhack.com/", "{}"]),
                       .setSession(token: "tok", serverUrl: "https://translate.chandyhack.com/", settingsJson: "{}"))
        XCTAssertEqual(try call("clearSession", []), .clearSession)
        XCTAssertEqual(try call("startMedia", [#"{"lang":"en"}"#]), .startMedia(optionsJson: #"{"lang":"en"}"#))
        XCTAssertEqual(try call("startMedia", []), .startMedia(optionsJson: "{}"))
        for (m, c) in [("stopMedia", BridgeCall.stopMedia), ("pauseMedia", .pauseMedia), ("resumeMedia", .resumeMedia),
                       ("skipMedia", .skipMedia), ("replayMedia", .replayMedia), ("checkUpdate", .checkUpdate),
                       ("startUpdate", .startUpdate), ("stopMeetingService", .stopMeetingService), ("hello", .hello)] {
            XCTAssertEqual(try call(m, []), c)
        }
        XCTAssertEqual(try call("releaseShare", ["abc-1"]), .releaseShare(id: "abc-1"))
        XCTAssertEqual(try call("authenticate", ["x1", "ចូល"]), .authenticate(id: "x1", titleKm: "ចូល"))
        XCTAssertEqual(try call("startMeetingService", ["ប្រជុំ"]), .startMeetingService(titleKm: "ប្រជុំ"))
        XCTAssertEqual(try call("keepScreenOn", [true]), .keepScreenOn(true))
        XCTAssertEqual(try call("keepScreenOn", [false]), .keepScreenOn(false))
        XCTAssertEqual(try call("saveFile", ["a.pdf", "application/pdf", "QUJD"]), .saveFile(name: "a.pdf", mime: "application/pdf", base64: "QUJD"))
        XCTAssertEqual(try call("shareFile", ["a.pdf", "application/pdf", "QUJD", "t"]), .shareFile(name: "a.pdf", mime: "application/pdf", base64: "QUJD", textKm: "t"))
        XCTAssertEqual(try call("printHtml", ["<p>x</p>", "Minutes"]), .printHtml(html: "<p>x</p>", jobName: "Minutes"))
    }

    func testNumbersAreAcceptedAsStrings() throws {
        XCTAssertEqual(try call("releaseShare", [42]), .releaseShare(id: "42"))
    }

    func testRejectsGarbage() {
        XCTAssertThrowsError(try BridgeCall.decode("not json"))
        XCTAssertThrowsError(try BridgeCall.decode(["m": "stopMedia"]))           // must be a JSON string
        XCTAssertThrowsError(try call("rm -rf", []))
        XCTAssertThrowsError(try call("saveFile", ["only-name"]))
        XCTAssertThrowsError(try call("authenticate", []))
        XCTAssertThrowsError(try call("keepScreenOn", []))
    }

    func testStateJSONShapes() throws {
        let s = BridgeJSON.encode(MediaStatus(running: true, paused: false, source: "playback", lang: "en", lastKhmer: "សួស្តី", error: ""))
        let o = try JSONSerialization.jsonObject(with: Data(s.utf8)) as! [String: Any]
        XCTAssertEqual(Set(o.keys), ["running", "paused", "source", "lang", "lastKhmer", "error"])
        let i = try JSONSerialization.jsonObject(with: Data(BridgeJSON.encode(NativeInfo(versionName: "3.0.0", versionCode: 30000, sdk: 27)).utf8)) as! [String: Any]
        XCTAssertEqual(i["platform"] as? String, "ios"); XCTAssertEqual(i["bridge"] as? Int, 1)
        let u = try JSONSerialization.jsonObject(with: Data(BridgeJSON.encode(UpdateInfo(current: 1)).utf8)) as! [String: Any]
        XCTAssertEqual(u["state"] as? String, "idle")
        XCTAssertTrue(u["available"] is NSNull, "bridge.ts expects null, not a missing key")
    }
}

final class BridgeOriginTests: XCTestCase {
    let base = URL(string: "https://translate.chandyhack.com/")!

    func testSameOriginOnly() {
        XCTAssertTrue(BridgeOrigin.allows(URL(string: "https://translate.chandyhack.com/app/#/x"), base: base))
        XCTAssertTrue(BridgeOrigin.allows(URL(string: "https://TRANSLATE.chandyhack.com:443/"), base: base))
        XCTAssertFalse(BridgeOrigin.allows(URL(string: "http://translate.chandyhack.com/"), base: base))
        XCTAssertFalse(BridgeOrigin.allows(URL(string: "https://chandyhack.com/"), base: base))
        XCTAssertFalse(BridgeOrigin.allows(URL(string: "https://translate.chandyhack.com.evil.example/"), base: base))
        XCTAssertFalse(BridgeOrigin.allows(URL(string: "https://translate.chandyhack.com:8443/"), base: base))
        XCTAssertFalse(BridgeOrigin.allows(URL(string: "about:blank"), base: base))
        XCTAssertFalse(BridgeOrigin.allows(nil, base: base))
    }

    func testWebKitOriginComponents() {
        XCTAssertTrue(BridgeOrigin.allows(protocol: "https", host: "translate.chandyhack.com", port: 0, base: base))
        XCTAssertFalse(BridgeOrigin.allows(protocol: "https", host: "evil.example", port: 0, base: base))
    }
}

final class JSLiteralTests: XCTestCase {
    func testEscapesEverythingDangerous() throws {
        let nasty = "a\"b'c\\d\ne\u{2028}f\u{2029}</script>ក"
        let lit = JS.literal(nasty)
        XCTAssertTrue(lit.hasPrefix("\"") && lit.hasSuffix("\""))
        XCTAssertFalse(lit.contains("\n")); XCTAssertFalse(lit.contains("\u{2028}")); XCTAssertFalse(lit.contains("\u{2029}"))
        // JSON-decoding the literal gives back the original text
        let back = try JSONSerialization.jsonObject(with: Data("[\(lit)]".utf8)) as! [String]
        XCTAssertEqual(back[0], nasty)
    }
}

final class BaseURLTests: XCTestCase {
    func testNormalize() {
        XCTAssertEqual(BaseURL.normalize("translate.chandyhack.com")?.absoluteString, "https://translate.chandyhack.com/")
        XCTAssertEqual(BaseURL.normalize(" https://Example.com/khmerlive ")?.absoluteString, "https://example.com/khmerlive/")
        XCTAssertEqual(BaseURL.normalize("https://example.com/k/?x=1#y")?.absoluteString, "https://example.com/k/")
        XCTAssertNil(BaseURL.normalize("http://example.com/"))
        XCTAssertNotNil(BaseURL.normalize("http://localhost:8080/"))
        XCTAssertNil(BaseURL.normalize("ftp://example.com/"))
        XCTAssertNil(BaseURL.normalize(""))
        XCTAssertNil(BaseURL.normalize("not a url"))
        XCTAssertEqual(BaseURL.normalize(BaseURL.productionDefault)?.absoluteString, "https://translate.chandyhack.com/")
    }

    func testTokenOnlyGoesToTheConfiguredSite() {
        let base = URL(string: "https://translate.chandyhack.com/")!
        XCTAssertNotNil(BaseURL.sameSite("https://translate.chandyhack.com/", base: base))
        XCTAssertNotNil(BaseURL.sameSite("https://translate.chandyhack.com/sub", base: base))
        XCTAssertNil(BaseURL.sameSite("https://other.example/", base: base))
    }

    func testShareChunksAreMultiplesOfThree() {
        XCTAssertEqual(ShareChunks.size % 3, 0)
        let r = ShareChunks.ranges(total: 10, chunk: 3)
        XCTAssertEqual(r.map { $0.offset }, [0, 3, 6, 9]); XCTAssertEqual(r.map { $0.length }, [3, 3, 3, 1])
        XCTAssertTrue(ShareChunks.ranges(total: 0).isEmpty)
        // base64 of concatenated chunks == concatenation of base64 of chunks (no padding mid-stream)
        let data = Data((0..<1000).map { UInt8($0 % 251) })
        let joined = ShareChunks.ranges(total: data.count, chunk: 99)
            .map { data.subdata(in: $0.offset..<$0.offset + $0.length).base64EncodedString() }.joined()
        XCTAssertEqual(joined, data.base64EncodedString())
    }
}

final class ShareInboxTests: XCTestCase {
    var dir: URL!
    var inbox: ShareInbox!

    override func setUp() {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("kl-inbox-\(UUID().uuidString)")
        inbox = ShareInbox(root: dir)
    }
    override func tearDown() { try? FileManager.default.removeItem(at: dir) }

    func testAddListReadRelease() throws {
        let img = Data((0..<5000).map { UInt8($0 % 256) })
        let a = try inbox.add(data: img, name: "Screenshot 2026.PNG", mime: "image/png")
        let b = try inbox.add(data: Data("OggS....".utf8), name: "voice_message.ogg", mime: "audio/ogg",
                              now: Date().addingTimeInterval(1))
        let t = try inbox.addText("សួស្តី", now: Date().addingTimeInterval(2))
        XCTAssertEqual(a.type, "image"); XCTAssertEqual(b.type, "audio"); XCTAssertEqual(t.type, "text")
        XCTAssertEqual(a.name, "Screenshot_2026.PNG")
        XCTAssertEqual(inbox.list().map { $0.id }, [a.id, b.id, t.id], "oldest first")
        XCTAssertEqual(inbox.read(id: a.id, offset: 0, length: 10_000), img)
        XCTAssertEqual(inbox.read(id: a.id, offset: 4990, length: 100), img.suffix(10))
        XCTAssertEqual(inbox.read(id: a.id, offset: 6000, length: 10), Data())
        inbox.release(id: a.id)
        XCTAssertEqual(inbox.list().count, 2)
    }

    func testRefusals() {
        XCTAssertThrowsError(try inbox.add(data: Data(), name: "x.png", mime: "image/png"))
        XCTAssertThrowsError(try inbox.add(data: Data([1]), name: "x.exe", mime: "application/octet-stream"))
        var small = inbox!; small.maxItemBytes = 4
        XCTAssertThrowsError(try small.add(data: Data([1, 2, 3, 4, 5]), name: "x.png", mime: "image/png"))
    }

    func testPathTraversalRefused() {
        XCTAssertFalse(ShareInbox.validId("../etc"))
        XCTAssertFalse(ShareInbox.validId("a/b"))
        XCTAssertEqual(inbox.read(id: "../../x", offset: 0, length: 10), Data())
    }

    func testIncompleteItemIsInvisible() throws {
        let d = dir.appendingPathComponent("inbox/1700000000000-deadbeef", isDirectory: true)
        try FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        try Data([1, 2]).write(to: d.appendingPathComponent("data"))
        XCTAssertTrue(inbox.list().isEmpty)
        // after a minute it is cleaned up
        XCTAssertTrue(inbox.list(now: Date().addingTimeInterval(120)).isEmpty)
        XCTAssertFalse(FileManager.default.fileExists(atPath: d.path))
    }

    func testOldItemsExpire() throws {
        _ = try inbox.add(data: Data([1]), name: "a.jpg", mime: "image/jpeg")
        XCTAssertEqual(inbox.list().count, 1)
        XCTAssertEqual(inbox.list(now: Date().addingTimeInterval(25 * 3600)).count, 0)
    }

    func testKinds() {
        XCTAssertEqual(ShareInbox.kind(mime: "", name: "voice.opus"), "audio")
        XCTAssertEqual(ShareInbox.kind(mime: "application/ogg", name: "x"), "audio")
        XCTAssertEqual(ShareInbox.kind(mime: "", name: "IMG_1.HEIC"), "image")
        XCTAssertNil(ShareInbox.kind(mime: "video/mp4", name: "clip.mp4"))
        XCTAssertEqual(ShareInbox.mime(forExtension: "ogg"), "audio/ogg")
        let latin = ShareInbox.safeName("ឯកសារ.txt", fallback: "shared.txt")
        XCTAssertTrue(latin.allSatisfy { $0.isASCII }); XCTAssertTrue(latin.hasSuffix(".txt"))
        XCTAssertEqual(ShareInbox.safeName("....", fallback: "f"), "f")
    }
}
