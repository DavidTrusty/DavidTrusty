// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// Shared/L10n.swift — targets: KhmerLive app and KhmerLiveShare extension.
//
// Words of the native screens, Khmer and English. Khmer is the default; English is used when the
// phone's first preferred language is English. (The web app has its own strings in app/src/i18n.ts.)
// The Khmer sentences below were written without a native speaker's review — check before release.
// Owner-specified labels reused as given: ការកំណត់ (Settings).

import Foundation

struct L10n {
    let km: Bool
    static let current = L10n(km: !(Locale.preferredLanguages.first ?? "km").hasPrefix("en"))

    private func t(_ k: String, _ e: String) -> String { km ? k : e }

    var appName: String { "Khmer Live" }
    var loading: String { t("កំពុងបើក…", "Opening…") }
    var settings: String { t("ការកំណត់", "Settings") }
    var offlineTitle: String { t("មិនអាចភ្ជាប់បានទេ", "Cannot connect") }
    var offlineBody: String { t("សូមពិនិត្យអ៊ីនធឺណិត ហើយព្យាយាមម្តងទៀត។", "Check the internet connection and try again.") }
    var retry: String { t("ព្យាយាមម្តងទៀត", "Try again") }
    var details: String { t("ព័ត៌មានលម្អិត", "Details") }
    var addressTitle: String { t("អាសយដ្ឋានកម្មវិធី", "App address") }
    var addressHelp: String { t("អាសយដ្ឋាន https:// នៃគេហទំព័រ Khmer Live។ ធម្មតាមិនចាំបាច់ប្តូរទេ។",
                                "The https:// address of the Khmer Live website. Normally there is no need to change it.") }
    var addressInvalid: String { t("អាសយដ្ឋានមិនត្រឹមត្រូវ (ត្រូវចាប់ផ្តើមដោយ https://)", "Invalid address (must start with https://)") }
    var save: String { t("រក្សាទុក", "Save") }
    var cancel: String { t("បោះបង់", "Cancel") }
    var resetDefault: String { t("ប្រើអាសយដ្ឋានដើម", "Use the default address") }
    var version: String { t("កំណែ", "Version") }
    var nativeNote: String { t("កម្មវិធីនេះមិនទាន់បានសាកល្បងលើ iPhone ពិតទេ។", "This app has not yet been tested on a real iPhone.") }

    // share extension
    var shareTitle: String { t("ផ្ញើទៅ Khmer Live", "Send to Khmer Live") }
    var shareSaving: String { t("កំពុងរក្សាទុក…", "Saving…") }
    var shareDone: String { t("រួចរាល់។ សូមបើក Khmer Live ដើម្បីបកប្រែ។", "Done. Open Khmer Live to translate it.") }
    var shareNothing: String { t("មិនអាចទទួលឯកសារនេះបានទេ (រូបភាព សំឡេង ឬអត្ថបទប៉ុណ្ណោះ)។",
                                 "This item cannot be received (images, audio or text only).") }
    var shareTooLarge: String { t("ឯកសារធំពេក (លើស 25 MB)។", "The file is too large (over 25 MB).") }
    var shareNoGroup: String { t("ការចែករំលែកមិនដំណើរការក្នុងការដំឡើងនេះទេ (App Group)។",
                                 "Sharing does not work in this installation (App Group missing).") }
    var close: String { t("បិទ", "Close") }
}
