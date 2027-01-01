// Identity adapted from linux/src/musegadget/identity.py.
// Copyright (c) Meta Platforms, Inc. and affiliates.
// SPDX-License-Identifier: Apache-2.0
//
// Ported from the gaze robot's Storage.swift; the Keychain service and items are MUSICAGE's.

import Foundation
import Security

struct Identity: Codable {
    let mac: String

    var suffix: String { String(mac.filter { $0 != ":" }.suffix(6)) }
    var deviceID: String { "hatch-link:" + mac }
    var nodeID: String { "gadget-" + suffix }
    var bleName: String { "MuseGadget-" + suffix.uppercased() }

    static func loadOrCreate() throws -> Self {
        if let saved: Self = try Keychain.read(.identity) { return saved }
        var random = SystemRandomNumberGenerator()
        var bytes = (0..<6).map { _ in UInt8.random(in: .min ... .max, using: &random) }
        bytes[0] = (bytes[0] & 0xfc) | 0x02
        let identity = Self(mac: bytes.map { String(format: "%02x", Int($0)) }.joined(separator: ":"))
        try Keychain.write(identity, to: .identity)
        return identity
    }
}

enum Keychain {
    enum Item: String { case identity, pairing, sdkToken }
    struct Failure: Error { let status: OSStatus }

    private static func query(_ item: Item) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "com.musicage.app.muse",
         kSecAttrAccount as String: item.rawValue]
    }

    static func read<T: Decodable>(_ item: Item) throws -> T? {
        var request = query(item)
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess else { throw Failure(status: status) }
        guard let data = result as? Data else { throw Failure(status: errSecDecode) }
        return try JSONDecoder().decode(T.self, from: data)
    }

    static func write<T: Encodable>(_ value: T, to item: Item) throws {
        let data = try JSONEncoder().encode(value)
        let attributes = [kSecValueData as String: data]
        let base = query(item)
        let updated = SecItemUpdate(base as CFDictionary, attributes as CFDictionary)
        if updated == errSecItemNotFound {
            var insert = base
            insert[kSecValueData as String] = data
            insert[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            let added = SecItemAdd(insert as CFDictionary, nil)
            guard added == errSecSuccess else { throw Failure(status: added) }
        } else if updated != errSecSuccess {
            throw Failure(status: updated)
        }
    }

    static func remove(_ item: Item) throws {
        let status = SecItemDelete(query(item) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw Failure(status: status) }
    }
}
