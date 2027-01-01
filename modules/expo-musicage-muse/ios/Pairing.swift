// Adapted from linux/src/musegadget/pairing.py.
// Copyright (c) Meta Platforms, Inc. and affiliates.
// SPDX-License-Identifier: Apache-2.0

import CoreFoundation
import CryptoKit
import Foundation

enum Wire {
    static func encode(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    static func decode(_ value: Any?, limit: Int = 4096) -> Data? {
        guard let value = value as? String, !value.isEmpty, value.utf8.count <= limit,
              value.utf8.allSatisfy({
                  (65...90).contains($0) || (97...122).contains($0)
                      || (48...57).contains($0) || $0 == 45 || $0 == 95
              }) else { return nil }
        let text = value.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        return Data(base64Encoded: text + String(repeating: "=", count: (4 - text.count % 4) % 4))
    }
}

struct Pairing {
    static let label = "hatch-link ble setup v1"
    static let suite = "p256-hkdf-sha256-aes-gcm-v1"
    static let policy = "confirm_press"
    static let confirmationTimeout = 60
    private static let clientFinishedTimeout = 60

    static var fields: [String: Any] {
        ["model": "hatch_link", "pairing_auth": "none",
         "pairing_auth_epoch": 0, "pairing_policy": policy,
         "confirm_timeout_seconds": confirmationTimeout]
    }

    let id = UUID()
    let sessionID: String
    let mobileTX: SymmetricKey
    let mobileRX: SymmetricKey
    private(set) var received: UInt64 = 0
    private var sent: UInt64 = 0
    private(set) var confirmed = false
    private(set) var provisioning = false
    private var clientFinished = false
    private var confirmationArmed = false
    private(set) var deadline: ContinuousClock.Instant? = ContinuousClock.now + .seconds(Pairing.clientFinishedTimeout)

    var awaitingConfirmation: Bool { confirmationArmed && !confirmed && !expired }

    var expired: Bool {
        guard let deadline else { return false }
        return ContinuousClock.now >= deadline
    }

    static func validHello(_ message: [String: Any]) -> Bool {
        guard let version = message["version"] as? NSNumber,
              CFGetTypeID(version) != CFBooleanGetTypeID() else { return false }
        return version.doubleValue == 5 && message["pairing_auth"] as? String == "none"
            && message["pairing_policy"] as? String == policy
    }

    enum Failure: Error { case invalidHello, invalidRecord }

    init(hello: [String: Any], identity: Identity, version: String,
         key: P256.KeyAgreement.PrivateKey = .init(), nonce: Data = randomNonce()) throws {
        guard Self.validHello(hello),
              let mobilePub = Wire.decode(hello["mobile_pub"]), mobilePub.count == 65, mobilePub.first == 4,
              let mobileNonce = Wire.decode(hello["mobile_nonce"]), mobileNonce.count == 16
        else { throw Failure.invalidHello }

        let peer = try P256.KeyAgreement.PublicKey(x963Representation: mobilePub)
        let sharedSecret = try key.sharedSecretFromKeyAgreement(with: peer)
        let secret = sharedSecret.withUnsafeBytes { Data($0) }
        let publicKey = Wire.encode(key.publicKey.x963Representation)
        let deviceNonce = Wire.encode(nonce)
        let transcript = [
            "hatch-link-pairing-v5", "version=5", "initiator_role=mobile", "responder_role=link",
            "device_id=\(identity.deviceID)", "node_id=\(identity.nodeID)", "mac=\(identity.mac)",
            "model=hatch_link", "firmware_version=\(version)", "selected_cipher_suite=\(Self.suite)",
            "pairing_auth=none", "pairing_auth_epoch=0", "pairing_policy=\(Self.policy)",
            "confirm_timeout_seconds=\(Self.confirmationTimeout)", "mobile_pub=\(Wire.encode(mobilePub))",
            "device_pub=\(publicKey)", "mobile_nonce=\(Wire.encode(mobileNonce))",
            "device_nonce=\(deviceNonce)"
        ].joined(separator: "\n")
        let hash = Data(SHA256.hash(data: Data(transcript.utf8)))
        let salt = Data(SHA256.hash(data: mobileNonce + nonce + hash))
        let sessionSecret = HKDF<SHA256>.deriveKey(
            inputKeyMaterial: SymmetricKey(data: secret), salt: salt,
            info: Data(Self.label.utf8), outputByteCount: 32
        )
        mobileTX = HKDF<SHA256>.expand(pseudoRandomKey: sessionSecret, info: Data("mobile->device".utf8), outputByteCount: 32)
        mobileRX = HKDF<SHA256>.expand(pseudoRandomKey: sessionSecret, info: Data("device->mobile".utf8), outputByteCount: 32)
        sessionID = Wire.encode(Data(SHA256.hash(data: Data("hatch-link session id v1".utf8) + hash + secret).prefix(16)))
        ready = Self.fields
        ready["type"] = "pairing_ready"
        ready["version"] = 5
        ready["device_id"] = identity.deviceID
        ready["node_id"] = identity.nodeID
        ready["mac"] = identity.mac
        ready["firmware_version"] = version
        ready["device_pub"] = publicKey
        ready["device_nonce"] = deviceNonce
        ready["transcript_hash"] = Wire.encode(hash)
        ready["session_id"] = sessionID
    }

    private(set) var ready: [String: Any]

    static func randomNonce() -> Data {
        var random = SystemRandomNumberGenerator()
        return Data((0..<16).map { _ in UInt8.random(in: .min ... .max, using: &random) })
    }

    static func nonce(outgoing: Bool, counter: UInt64) throws -> AES.GCM.Nonce {
        var bigEndian = counter.bigEndian
        let bytes = withUnsafeBytes(of: &bigEndian) { Data($0) }
        return try AES.GCM.Nonce(data: Data([outgoing ? 1 : 0, 0, 0, 0]) + bytes)
    }

    func aad(outgoing: Bool, counter: UInt64) -> Data {
        Data("\(Self.label)|\(sessionID)|\(outgoing ? "d2m" : "m2d")|\(counter)".utf8)
    }

    mutating func open(_ envelope: [String: Any]) throws -> Data {
        guard !expired, received < UInt64.max, envelope["session_id"] as? String == sessionID,
              let counter = envelope["counter"] as? String, !counter.isEmpty,
              counter.utf8.allSatisfy({ (48...57).contains($0) }), UInt64(counter) == received,
              let ciphertext = Wire.decode(envelope["ciphertext"], limit: 16384),
              let tag = Wire.decode(envelope["tag"]), tag.count == 16 else { throw Failure.invalidRecord }
        let box = try AES.GCM.SealedBox(nonce: Self.nonce(outgoing: false, counter: received),
                                        ciphertext: ciphertext, tag: tag)
        let plain = try AES.GCM.open(box, using: mobileTX, authenticating: aad(outgoing: false, counter: received))
        guard String(data: plain, encoding: .utf8) != nil else { throw Failure.invalidRecord }
        received += 1
        return plain
    }

    mutating func seal(_ plaintext: Data) throws -> [String: String] {
        guard !expired, sent < UInt64.max else { throw Failure.invalidRecord }
        let box = try AES.GCM.seal(plaintext, using: mobileRX, nonce: Self.nonce(outgoing: true, counter: sent),
                                    authenticating: aad(outgoing: true, counter: sent))
        let counter = sent
        sent += 1
        return ["type": "pairing_encrypted", "session_id": sessionID, "counter": String(counter),
                "ciphertext": Wire.encode(box.ciphertext), "tag": Wire.encode(box.tag)]
    }

    mutating func receiveClientFinished(_ command: [String: Any]) -> Bool {
        guard !clientFinished, !expired, received == 1, command.count == 1,
              command["action"] as? String == "pairing_client_finished" else { return false }
        clientFinished = true
        // Muse uses the advertised timeout. The gadget keeps the prompt up until
        // the user taps or Muse ends the connection.
        deadline = nil
        return true
    }

    mutating func armConfirmation() -> Bool {
        guard clientFinished, !confirmationArmed, !confirmed else { return false }
        confirmationArmed = true
        return true
    }

    mutating func confirmPress() -> Bool {
        guard awaitingConfirmation else { return false }
        confirmed = true
        deadline = ContinuousClock.now + .seconds(120)
        return true
    }

    mutating func beginProvisioning() {
        if !provisioning { deadline = ContinuousClock.now + .seconds(120) }
        provisioning = true
    }
}
