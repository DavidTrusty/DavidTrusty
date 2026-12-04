// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// Shared/DarwinNotice.swift — targets: KhmerLive app and KhmerLiveShare extension.
//
// "Something new is in the inbox": a Darwin notification without payload from the share extension
// to the app. It only reaches the app while the app's process is running; otherwise the app finds
// the item the next time it becomes active (NativeBridge.appBecameActive → pushShares).

import Foundation

enum ShareNotice {
    static let name = "com.chandyhack.khmerlive.share"

    static func post() {
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(),
                                             CFNotificationName(name as CFString), nil, nil, true)
    }
}

/// Observes one Darwin notification for as long as the object lives.
final class DarwinObserver {
    private let handler: () -> Void
    private let name: String

    init(name: String, handler: @escaping () -> Void) {
        self.name = name
        self.handler = handler
        CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), Unmanaged.passUnretained(self).toOpaque(),
            { _, observer, _, _, _ in
                guard let observer else { return }
                Unmanaged<DarwinObserver>.fromOpaque(observer).takeUnretainedValue().handler()
            }, name as CFString, nil, .deliverImmediately)
    }

    deinit {
        CFNotificationCenterRemoveEveryObserver(CFNotificationCenterGetDarwinNotifyCenter(), Unmanaged.passUnretained(self).toOpaque())
    }
}
