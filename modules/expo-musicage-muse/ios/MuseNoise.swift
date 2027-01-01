// Wire protocol adapted from the Muse Gadget SDK (linux/src/musegadget/noise).
// Copyright (c) Meta Platforms, Inc. and affiliates.
// SPDX-License-Identifier: Apache-2.0

import CryptoKit
import Foundation

enum MuseError: Error {
    case credentials, vm, protocolFrame, rejected(UInt64), noReply
    /// HTTP 404, with the path that answered it.
    case notFound(String)
}

struct NoiseCipher {
    let key: SymmetricKey
    private var counter: UInt64 = 0

    init(_ key: SymmetricKey) { self.key = key }

    private mutating func nonce() throws -> AES.GCM.Nonce {
        guard counter < (1 << 53) - 1 else { throw MuseError.protocolFrame }
        var value = counter.bigEndian
        counter += 1
        return try AES.GCM.Nonce(data: Data(repeating: 0, count: 4) + withUnsafeBytes(of: &value) { Data($0) })
    }

    mutating func seal(_ data: Data, ad: Data = Data()) throws -> Data {
        let box = try AES.GCM.seal(data, using: key, nonce: nonce(), authenticating: ad)
        return box.ciphertext + box.tag
    }

    mutating func open(_ data: Data, ad: Data = Data()) throws -> Data {
        guard data.count >= 16 else { throw MuseError.protocolFrame }
        let box = try AES.GCM.SealedBox(nonce: nonce(), ciphertext: data.dropLast(16), tag: data.suffix(16))
        return try AES.GCM.open(box, using: key, authenticating: ad)
    }
}

struct NoiseHandshake {
    private static let name = Data("Noise_XX_25519_AESGCM_SHA256".utf8)
    private static let initial = name + Data(repeating: 0, count: 32 - name.count)
    private var chain = NoiseHandshake.initial
    private(set) var hash = Data(SHA256.hash(data: NoiseHandshake.initial))
    private var cipher: NoiseCipher?
    private let ephemeral = Curve25519.KeyAgreement.PrivateKey()

    mutating func start() -> Data {
        let publicKey = ephemeral.publicKey.rawRepresentation
        mix(publicKey)
        // Message 1 has an empty payload that still contributes to the transcript.
        mix(Data())
        return publicKey
    }

    mutating func finish(_ message: Data) throws -> (Data, NoiseCipher, NoiseCipher) {
        guard (96...65535).contains(message.count) else { throw MuseError.protocolFrame }
        let remote = Data(message.prefix(32))
        mix(remote)
        try mixKey(ephemeral, remote)
        let remoteStatic = try decrypt(Data(message.dropFirst(32).prefix(48)))
        try mixKey(ephemeral, remoteStatic)
        _ = try decrypt(Data(message.dropFirst(80)))

        let localStatic = Curve25519.KeyAgreement.PrivateKey()
        guard let encryptedKey = try cipher?.seal(localStatic.publicKey.rawRepresentation, ad: hash)
        else { throw MuseError.protocolFrame }
        mix(encryptedKey)
        try mixKey(localStatic, remote)
        guard let payload = try cipher?.seal(Data(), ad: hash) else { throw MuseError.protocolFrame }
        mix(payload)
        let keys = expand(Data())
        return (encryptedKey + payload, NoiseCipher(SymmetricKey(data: keys.prefix(32))),
                NoiseCipher(SymmetricKey(data: keys.suffix(32))))
    }

    private mutating func mix(_ data: Data) { hash = Data(SHA256.hash(data: hash + data)) }

    private func expand(_ data: Data) -> Data {
        let extracted = HMAC<SHA256>.authenticationCode(for: data, using: SymmetricKey(data: chain))
        let key = SymmetricKey(data: Data(extracted))
        let first = Data(HMAC<SHA256>.authenticationCode(for: Data([1]), using: key))
        let second = HMAC<SHA256>.authenticationCode(for: first + Data([2]), using: key)
        return first + Data(second)
    }

    private mutating func mixKey(_ key: Curve25519.KeyAgreement.PrivateKey, _ remote: Data) throws {
        let peer = try Curve25519.KeyAgreement.PublicKey(rawRepresentation: remote)
        let shared = try key.sharedSecretFromKeyAgreement(with: peer)
        let data = shared.withUnsafeBytes { Data($0) }
        guard data.contains(where: { $0 != 0 }) else { throw MuseError.protocolFrame }
        let keys = expand(data)
        chain = Data(keys.prefix(32))
        cipher = NoiseCipher(SymmetricKey(data: keys.suffix(32)))
    }

    private mutating func decrypt(_ data: Data) throws -> Data {
        guard let plain = try cipher?.open(data, ad: hash) else { throw MuseError.protocolFrame }
        mix(data)
        return plain
    }
}

private struct Proto {
    var numbers: [UInt64: UInt64] = [:]
    var bytes: [UInt64: Data] = [:]

    init(_ data: Data) throws {
        let input = Array(data)
        var offset = 0
        func readInt() throws -> UInt64 {
            var value: UInt64 = 0
            for shift in stride(from: 0, through: 63, by: 7) {
                guard offset < input.count else { throw MuseError.protocolFrame }
                let byte = input[offset]
                offset += 1
                guard shift != 63 || byte <= 1 else { throw MuseError.protocolFrame }
                value |= UInt64(byte & 127) << shift
                if byte < 128 { return value }
            }
            throw MuseError.protocolFrame
        }
        while offset < input.count {
            let tag = try readInt()
            let field = tag >> 3
            guard field != 0 else { throw MuseError.protocolFrame }
            switch tag & 7 {
            case 0:
                numbers[field] = try readInt()
            case 1, 2, 5:
                let length = tag & 7 == 2 ? try readInt() : (tag & 7 == 1 ? 8 : 4)
                guard length <= UInt64(input.count - offset) else { throw MuseError.protocolFrame }
                let end = offset + Int(length)
                if tag & 7 == 2 { bytes[field] = Data(input[offset..<end]) }
                offset = end
            default: throw MuseError.protocolFrame
            }
        }
    }

    static func integer(_ field: UInt64, _ value: UInt64) -> Data {
        varint(field << 3) + varint(value)
    }

    static func data(_ field: UInt64, _ value: Data) -> Data {
        varint((field << 3) | 2) + varint(UInt64(value.count)) + value
    }

    static func string(_ field: UInt64, _ value: String) -> Data { data(field, Data(value.utf8)) }

    private static func varint(_ value: UInt64) -> Data {
        var value = value
        var encoded = Data()
        while value >= 128 {
            encoded.append(UInt8(value & 127) | 128)
            value >>= 7
        }
        encoded.append(UInt8(value))
        return encoded
    }
}

struct MuseNoise {
    struct Frame {
        let stream: UInt64
        let status: UInt64?
        let body: Data
        let ended: Bool
    }

    private struct Assembly {
        let total: UInt64
        var chunks: [UInt64: Data] = [:]
    }

    private let socket: URLSessionWebSocketTask
    private var sender: NoiseCipher
    private static let maxEnvelopeBytes = 65_489
    private var receiver: NoiseCipher
    private var assemblies: [UInt64: Assembly] = [:]

    static func connect(_ socket: URLSessionWebSocketTask) async throws -> Self {
        var handshake = NoiseHandshake()
        try await socket.send(.data(handshake.start()))
        guard case let .data(message) = try await socket.receive() else { throw MuseError.protocolFrame }
        let (finish, sender, receiver) = try handshake.finish(message)
        try await socket.send(.data(finish))
        return Self(socket: socket, sender: sender, receiver: receiver)
    }

    mutating func request(_ stream: UInt64, path: String, body: Data, gadget: Bool = false,
                          open: Bool = false, subscribe: Bool = false,
                          preferredBody: Data? = nil) async throws {
        var request = Proto.string(1, "POST") + Proto.string(2, path)
        var headers = [("Content-Type", "application/json"), ("x-request-id", UUID().uuidString),
                       ("x-app-id", "musegadget")]
        if subscribe { headers.append(("Accept", "application/x-ndjson")) }
        for (key, value) in headers {
            request += Proto.data(3, Proto.string(1, key) + Proto.string(2, value))
        }
        let headersAndPath = request
        func payload(_ body: Data) -> Data {
            let encodedBody = body.isEmpty ? Data() : Proto.data(4, body)
            return headersAndPath + encodedBody + (open ? Data() : Proto.integer(5, 1))
        }
        if let preferredBody {
            let preferred = payload(preferredBody)
            if Self.envelope(stream, field: 2, payload: preferred, gadget: gadget).count <= Self.maxEnvelopeBytes {
                try await send(stream, field: 2, payload: preferred, gadget: gadget)
                return
            }
        }
        try await send(stream, field: 2, payload: payload(body), gadget: gadget)
    }

    mutating func control(_ stream: UInt64, body: Data) async throws {
        try await send(stream, field: 4, payload: Proto.data(1, body), gadget: true)
    }

    private static func envelope(_ stream: UInt64, field: UInt64, payload: Data, gadget: Bool) -> Data {
        let frame = Proto.integer(1, stream) + Proto.data(field, payload)
        return (gadget ? Proto.integer(1, 6) : Data()) + Proto.data(2, frame)
    }

    private mutating func send(_ stream: UInt64, field: UInt64, payload: Data, gadget: Bool) async throws {
        let envelope = Self.envelope(stream, field: field, payload: payload, gadget: gadget)
        guard envelope.count <= Self.maxEnvelopeBytes else { throw MuseError.protocolFrame }
        let packet = Proto.integer(1, UInt64.random(in: 1...UInt64.max))
            + Proto.integer(3, 1) + Proto.data(4, envelope)
        try await socket.send(.data(sender.seal(packet)))
    }

    mutating func receive() async throws -> Frame {
        while true {
            guard case let .data(ciphertext) = try await socket.receive(), ciphertext.count <= 65535
            else { throw MuseError.protocolFrame }
            let packet = try Proto(receiver.open(ciphertext))
            guard let envelope = try assemble(packet) else { continue }
            guard let raw = try Proto(envelope).bytes[1] else { throw MuseError.protocolFrame }
            let frame = try Proto(raw)
            guard let stream = frame.numbers[1] else { throw MuseError.protocolFrame }
            if let response = frame.bytes[3] {
                let fields = try Proto(response)
                return Frame(stream: stream, status: fields.numbers[1] ?? 0,
                             body: fields.bytes[3] ?? Data(), ended: (fields.numbers[4] ?? 0) != 0)
            }
            if let chunk = frame.bytes[4] {
                let fields = try Proto(chunk)
                return Frame(stream: stream, status: nil, body: fields.bytes[1] ?? Data(),
                             ended: (fields.numbers[2] ?? 0) != 0)
            }
            if frame.bytes[5] != nil { return Frame(stream: stream, status: 0, body: Data(), ended: true) }
            throw MuseError.protocolFrame
        }
    }

    private mutating func assemble(_ packet: Proto) throws -> Data? {
        let total = packet.numbers[3] ?? 1
        let index = packet.numbers[2] ?? 0
        guard let payload = packet.bytes[4], payload.count <= Self.maxEnvelopeBytes,
              total <= 16, index < total else { throw MuseError.protocolFrame }
        if total == 1 { return payload }
        let id = packet.numbers[1] ?? 0
        var assembly = assemblies[id] ?? Assembly(total: total)
        guard assembly.total == total, assembly.chunks[index] == nil,
              assemblies[id] != nil || assemblies.count < 4 else { throw MuseError.protocolFrame }
        assembly.chunks[index] = payload
        guard assembly.chunks.count == Int(total) else {
            assemblies[id] = assembly
            return nil
        }
        assemblies[id] = nil
        var data = Data()
        for index in 0..<total {
            guard let chunk = assembly.chunks[index] else { throw MuseError.protocolFrame }
            data += chunk
        }
        return data
    }
}
