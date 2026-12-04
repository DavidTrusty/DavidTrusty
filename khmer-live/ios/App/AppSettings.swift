// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/AppSettings.swift — target: KhmerLive.
//
// The only native setting: the address of the Khmer Live web app. Default from Info.plist key
// KLDefaultBaseURL (build setting KL_BASE_URL, "https://translate.chandyhack.com/"), so a build for
// another server needs no code change. A value typed in the Settings screen overrides it.

import Foundation

enum AppSettings {
    private static let key = "kl.baseURL"

    static var defaultBaseURL: URL {
        let plist = Bundle.main.object(forInfoDictionaryKey: "KLDefaultBaseURL") as? String
        return BaseURL.normalize(plist ?? "") ?? BaseURL.normalize(BaseURL.productionDefault)!
    }

    static var baseURL: URL {
        get {
            if let s = UserDefaults.standard.string(forKey: key), let u = BaseURL.normalize(s) { return u }
            return defaultBaseURL
        }
        set { UserDefaults.standard.set(newValue.absoluteString, forKey: key) }
    }

    static func resetBaseURL() { UserDefaults.standard.removeObject(forKey: key) }

    /// App Group shared with the share extension (Info.plist KLAppGroup, build setting KL_APP_GROUP).
    static var appGroup: String {
        (Bundle.main.object(forInfoDictionaryKey: "KLAppGroup") as? String) ?? "group.com.chandyhack.khmerlive"
    }

    static var versionName: String { (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String) ?? "0" }
    static var versionCode: Int { Int((Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String) ?? "0") ?? 0 }
}
