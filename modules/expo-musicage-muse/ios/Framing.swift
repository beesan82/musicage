// Adapted from linux/src/musegadget/ble_framing.py.
// Copyright (c) Meta Platforms, Inc. and affiliates.
// SPDX-License-Identifier: Apache-2.0

import Foundation

struct Framing {
    private var buffer = Data()
    private var total = 0
    private var next = 0

    static func packets(_ data: Data, maximumLength: Int) -> [Data]? {
        let payload = min(maximumLength, 160) - 3
        guard payload > 0 else { return nil }
        let count = max(1, (data.count + payload - 1) / payload)
        guard count <= 255 else { return nil }
        return (0..<count).map { index in
            let start = index * payload
            let fragment = data.dropFirst(start).prefix(payload)
            return Data([0xfe, UInt8(index), UInt8(count)]) + fragment
        }
    }

    mutating func feed(_ packet: Data) -> Data? {
        guard packet.count >= 3, packet.first == 0xfe else { return packet }
        let header = Array(packet.prefix(3))
        let index = Int(header[1])
        let count = Int(header[2])
        if index == 0 || count != total {
            self = Framing()
            total = count
        }
        let fragment = packet.dropFirst(3)
        guard index == next, index < total, buffer.count + fragment.count <= 8192 else {
            self = Framing()
            return nil
        }
        buffer.append(contentsOf: fragment)
        next += 1
        guard next == total else { return nil }
        let complete = buffer
        self = Framing()
        return complete
    }
}
