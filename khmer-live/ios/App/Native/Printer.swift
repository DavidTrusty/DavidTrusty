// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/Native/Printer.swift — target: KhmerLive.
//
// Bridge method printHtml(html, jobName): the system print sheet (AirPrint printers, or "Save to
// PDF" from the share button inside the print preview). The HTML comes from the web app's document
// builder (app/src/docs toHtml), so the printed words are the same as in the exported files.

import UIKit

@MainActor
final class Printer {
    func print(html: String, jobName: String) {
        let info = UIPrintInfo(dictionary: nil)
        info.outputType = .general
        info.jobName = jobName.isEmpty ? "Khmer Live" : jobName
        let formatter = UIMarkupTextPrintFormatter(markupText: html)
        formatter.perPageContentInsets = UIEdgeInsets(top: 48, left: 40, bottom: 48, right: 40)
        let controller = UIPrintInteractionController.shared
        controller.printInfo = info
        controller.printFormatter = formatter
        controller.present(animated: true, completionHandler: nil)
    }
}
