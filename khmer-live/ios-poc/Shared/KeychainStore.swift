// UNCOMPILED PROOF OF CONCEPT — written on Linux without Xcode, a Mac or an iPhone.
// Never compiled, never run. Expect compiler errors. See ios-poc/README.md.
//
// Shared/KeychainStore.swift — target membership: app AND extension.
//
// The ONLY secret on the phone is the device token issued by api/auth.php. No provider key ever
// reaches the app (project rule 1). The token is kept in the Keychain, in an access group both
// targets can read, readable after the first unlock so that translation continues on a locked phone.

import Foundation
import Security

enum KeychainStore {
    private static func base() -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: KLConfig.keychainService,
         kSecAttrAccount as String: "device",
         kSecAttrAccessGroup as String: KLConfig.keychainGroup]
    }

    static func saveToken(_ token: String) -> Bool {
        SecItemDelete(base() as CFDictionary)
        var q = base()
        q[kSecValueData as String] = Data(token.utf8)
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
    }

    static func loadToken() -> String? {
        var q = base()
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }

    static func deleteToken() { SecItemDelete(base() as CFDictionary) }
}
