// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/Native/FileActions.swift — target: KhmerLive.
//
// Bridge methods saveFile and shareFile. A WKWebView cannot download blob: URLs or open the share
// sheet with a file, so the web app hands the bytes (base64) to native code:
//   • saveFile → the system "Save to Files" picker (UIDocumentPickerViewController for exporting):
//     the person chooses the folder (On My iPhone, iCloud Drive, …);
//   • shareFile → the share sheet (UIActivityViewController): Telegram, Mail, AirDrop, Print, …
// The file is written to a private temporary folder first and deleted when the sheet closes.
// File names are made Latin-only (project convention: Khmer names became "download").

import UIKit
import UniformTypeIdentifiers

@MainActor
final class FileActions: NSObject, UIDocumentPickerDelegate {
    private var pending: URL?

    private func writeTemp(name: String, base64: String) -> URL? {
        guard let data = Data(base64Encoded: base64, options: .ignoreUnknownCharacters), !data.isEmpty else { return nil }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("out-\(UUID().uuidString)", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let url = dir.appendingPathComponent(ShareInbox.safeName(name, fallback: "khmer-live-document"))
        do { try data.write(to: url, options: [.atomic, .completeFileProtection]) } catch { return nil }
        return url
    }

    private func cleanUp(_ url: URL?) {
        guard let url else { return }
        try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
    }

    func save(name: String, mime: String, base64: String, from presenter: UIViewController?) {
        guard let presenter, let url = writeTemp(name: name, base64: base64) else { return }
        cleanUp(pending); pending = url
        let picker = UIDocumentPickerViewController(forExporting: [url], asCopy: true)
        picker.delegate = self
        presenter.present(picker, animated: true)
    }

    func share(name: String, mime: String, base64: String, text: String, from presenter: UIViewController?) {
        guard let presenter, let url = writeTemp(name: name, base64: base64) else { return }
        var items: [Any] = [url]
        if !text.isEmpty { items.append(text) }
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        sheet.completionWithItemsHandler = { [weak self] _, _, _, _ in self?.cleanUp(url) }
        // iPad: the sheet is a popover and needs an anchor
        sheet.popoverPresentationController?.sourceView = presenter.view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.maxY - 80, width: 1, height: 1)
        presenter.present(sheet, animated: true)
    }

    nonisolated func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        MainActor.assumeIsolated { cleanUp(pending); pending = nil }
    }
    nonisolated func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        MainActor.assumeIsolated { cleanUp(pending); pending = nil }
    }
}
