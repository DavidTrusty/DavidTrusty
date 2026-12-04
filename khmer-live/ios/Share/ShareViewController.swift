// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// Share/ShareViewController.swift — target: KhmerLiveShare (share extension).
//
// "Send to Khmer Live" in the share sheet of Photos, Telegram, Files, Safari…: accepts images,
// audio files (e.g. a Telegram voice message saved/shared as .ogg) and text; copies them into the
// App Group inbox (Core/ShareInbox.swift) and tells the person to open Khmer Live.
//
// Why not open the app automatically: Apple documents NSExtensionContext.open(_:) as supported only
// by the Today and iMessage extension points [V], so a share extension has no supported way to
// launch its app. (A responder-chain trick exists in the wild; it is undocumented and not used.)
// The app picks the items up as soon as it is opened or becomes active, and the web app receives
// them through pendingShares / readShare / the 'shared' event.
//
// Nothing is uploaded from here; the extension never touches the network.

import UIKit
import SwiftUI
import UniformTypeIdentifiers

final class ShareViewController: UIViewController {
    private let model = ShareModel()

    override func viewDidLoad() {
        super.viewDidLoad()
        let host = UIHostingController(rootView: ShareView(model: model) { [weak self] in
            self?.extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
        })
        addChild(host)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)
        let items = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
        Task { await model.receive(items) }
    }
}

@MainActor
final class ShareModel: ObservableObject {
    enum State: Equatable { case saving, done(Int), nothing, tooLarge, noGroup }
    @Published var state: State = .saving

    private var appGroup: String {
        (Bundle.main.object(forInfoDictionaryKey: "KLAppGroup") as? String) ?? "group.com.chandyhack.khmerlive"
    }

    func receive(_ items: [NSExtensionItem]) async {
        guard let inbox = ShareInbox.appGroup(appGroup) else { state = .noGroup; return }
        var saved = 0, tooLarge = false
        for provider in items.flatMap({ $0.attachments ?? [] }) {
            do {
                if try await save(provider, into: inbox) { saved += 1 }
            } catch ShareInbox.InboxError.tooLarge { tooLarge = true }
            catch { }
        }
        if saved > 0 { ShareNotice.post(); state = .done(saved) }
        else { state = tooLarge ? .tooLarge : .nothing }
    }

    /// Images and audio as files (no re-encoding); plain text as UTF-8. A file URL (Files app) is
    /// read and classified by its extension.
    private func save(_ p: NSItemProvider, into inbox: ShareInbox) async throws -> Bool {
        for type in [UTType.image, UTType.audio] where p.hasItemConformingToTypeIdentifier(type.identifier) {
            let (data, name) = try await loadFile(p, type: type)
            let ext = (name as NSString).pathExtension
            let mime = UTType(filenameExtension: ext)?.preferredMIMEType ?? ShareInbox.mime(forExtension: ext)
            try inbox.add(data: data, name: name, mime: mime)
            return true
        }
        if p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
            let item = try await p.loadItem(forTypeIdentifier: UTType.plainText.identifier)
            let text = (item as? String) ?? (item as? Data).flatMap { String(data: $0, encoding: .utf8) } ?? ""
            guard !text.isEmpty else { return false }
            try inbox.addText(text)
            return true
        }
        // Anything else that is a file (Files app, an app's own audio type such as Ogg/Opus voice
        // messages): copy it and classify by extension; unknown kinds are refused by the inbox.
        if p.hasItemConformingToTypeIdentifier(UTType.data.identifier) {
            let (data, name) = try await loadFile(p, type: .data)
            let ext = (name as NSString).pathExtension
            try inbox.add(data: data, name: name, mime: UTType(filenameExtension: ext)?.preferredMIMEType ?? ShareInbox.mime(forExtension: ext))
            return true
        }
        return false
    }

    /// Copies the provider's file while the system keeps it available (the URL is valid only
    /// inside the callback).
    private func loadFile(_ p: NSItemProvider, type: UTType) async throws -> (Data, String) {
        try await withCheckedThrowingContinuation { cont in
            _ = p.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, error in
                guard let url else { cont.resume(throwing: error ?? ShareInbox.InboxError.empty); return }
                let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
                if size > 25 * 1024 * 1024 { cont.resume(throwing: ShareInbox.InboxError.tooLarge); return }
                do { cont.resume(returning: (try Data(contentsOf: url), p.suggestedName.map { n in
                        (n as NSString).pathExtension.isEmpty ? n + "." + url.pathExtension : n } ?? url.lastPathComponent)) }
                catch { cont.resume(throwing: error) }
            }
        }
    }
}

struct ShareView: View {
    @ObservedObject var model: ShareModel
    let close: () -> Void
    private let l = L10n.current

    var body: some View {
        VStack(spacing: 20) {
            Text(l.shareTitle).font(.title2.weight(.bold)).foregroundStyle(Glass.heroText)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(20)
                .background(RoundedRectangle(cornerRadius: Glass.radius, style: .continuous).fill(Glass.titanium))
            GlassCard {
                switch model.state {
                case .saving:
                    HStack(spacing: 12) { ProgressView().tint(Glass.accentStrong); Text(l.shareSaving).font(.title3) }
                case .done:
                    Label(l.shareDone, systemImage: "checkmark.circle.fill").font(.title3).foregroundStyle(Glass.text)
                case .nothing: Text(l.shareNothing).font(.title3).foregroundStyle(Glass.warn)
                case .tooLarge: Text(l.shareTooLarge).font(.title3).foregroundStyle(Glass.warn)
                case .noGroup: Text(l.shareNoGroup).font(.title3).foregroundStyle(Glass.warn)
                }
            }
            Button(l.close, action: close)
                .buttonStyle(GlassButtonStyle())
                .disabled(model.state == .saving)
                .accessibilityIdentifier("share-close")
            Spacer()
        }
        .padding(20)
        .background(GlacierBackground())
    }
}
