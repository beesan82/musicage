// GATT and token proof per protocols/mgcommands.h in the Muse Gadget SDK.
// Copyright (c) Meta Platforms, Inc. and affiliates.
// SPDX-License-Identifier: Apache-2.0
//
// Ported from the gaze robot's MuseGadgetPeripheral.swift. MUSICAGE runs it only
// for a short while after a pairing, so that the Muse app can find the device it
// has just added. The battery characteristic, which the robot never registered
// as a service either, and the status text are left out.

@preconcurrency import CoreBluetooth
import CryptoKit
import Foundation
import Security

@MainActor
final class MuseGadgetPeripheral: NSObject, @preconcurrency CBPeripheralManagerDelegate {
    private static let serviceID = CBUUID(string: "65E6635D-174A-4AF0-805E-D1EDED7C2A63")
    private static let controlID = CBUUID(string: "732CE4AB-9F36-4F11-9147-0BAC4FCE97C4")
    private static let dataID = CBUUID(string: "5B84AFDF-3B31-4FEF-89E6-514A4A97ABB3")
    private static let nusRX = CBUUID(string: "6E400002-B5A3-F393-E0A9-E50E24DCCA9E")

    private enum Command: UInt8 {
        case changeDataType = 8, requestStatus = 10, supportedFeatures = 16, error = 25
        case tokenProof = 34, getSettings = 63
    }

    private struct Client {
        var control = false
        var data = false
        var requestedStatus = false
        var expectedProof: Data?
        var pending: [Data] = []
    }

    private var manager: CBPeripheralManager?
    private var identity: Identity?
    private var control: CBMutableCharacteristic?
    private var services: Set<CBUUID> = []
    private var clients: [UUID: Client] = [:]

    func start(identity: Identity) {
        guard manager == nil else { return }
        self.identity = identity
        manager = CBPeripheralManager(delegate: self, queue: .main)
    }

    func stop() {
        if manager?.state == .poweredOn {
            manager?.stopAdvertising()
            manager?.removeAllServices()
        }
        manager?.delegate = nil
        manager = nil
        reset()
    }

    private func reset() {
        control = nil
        clients.removeAll()
        services.removeAll()
    }

    func peripheralManagerDidUpdateState(_ peripheral: CBPeripheralManager) {
        guard peripheral === manager else { return }
        guard peripheral.state == .poweredOn else {
            reset()
            return
        }
        guard control == nil, identity != nil else { return }
        let control = CBMutableCharacteristic(type: Self.controlID, properties: [.writeWithoutResponse, .notify],
                                              value: nil, permissions: .writeable)
        self.control = control
        let data = CBMutableCharacteristic(type: Self.dataID, properties: [.writeWithoutResponse, .notify],
                                           value: nil, permissions: .writeable)
        let uartRX = CBMutableCharacteristic(type: Self.nusRX, properties: [.write, .writeWithoutResponse],
                                             value: nil, permissions: .writeable)
        let uartTX = CBMutableCharacteristic(type: CBUUID(string: "6E400003-B5A3-F393-E0A9-E50E24DCCA9E"),
                                             properties: .notify, value: nil, permissions: [])
        let definitions: [(CBUUID, [CBMutableCharacteristic])] = [
            (Self.serviceID, [control, data]),
            (CBUUID(string: "6E400001-B5A3-F393-E0A9-E50E24DCCA9E"), [uartRX, uartTX])
        ]
        services = Set(definitions.map { $0.0 })
        for (uuid, characteristics) in definitions {
            let service = CBMutableService(type: uuid, primary: true)
            service.characteristics = characteristics
            peripheral.add(service)
        }
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, didAdd service: CBService, error: Error?) {
        guard peripheral === manager, services.remove(service.uuid) != nil, let identity else { return }
        guard error == nil else {
            stop()
            return
        }
        if services.isEmpty {
            peripheral.startAdvertising([CBAdvertisementDataServiceUUIDsKey: [Self.serviceID],
                                         CBAdvertisementDataLocalNameKey: identity.bleName])
        }
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, didReceiveRead request: CBATTRequest) {
        peripheral.respond(to: request, withResult: .readNotPermitted)
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, central: CBCentral,
                           didSubscribeTo characteristic: CBCharacteristic) {
        guard peripheral === manager, [Self.controlID, Self.dataID].contains(characteristic.uuid) else { return }
        var client = clients[central.identifier] ?? Client()
        if characteristic.uuid == Self.controlID { client.control = true }
        else { client.data = true }
        enqueueStatus(&client)
        clients[central.identifier] = client
        flush(central)
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, central: CBCentral,
                           didUnsubscribeFrom characteristic: CBCharacteristic) {
        guard peripheral === manager, var client = clients[central.identifier] else { return }
        switch characteristic.uuid {
        case Self.controlID: client.control = false
        case Self.dataID: client.data = false
        default: return
        }
        client.requestedStatus = false
        client.expectedProof = nil
        client.pending.removeAll()
        clients[central.identifier] = client.control || client.data ? client : nil
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, didReceiveWrite requests: [CBATTRequest]) {
        guard peripheral === manager, let first = requests.first else { return }
        guard requests.allSatisfy({ $0.offset == 0 && $0.value != nil &&
            [Self.controlID, Self.dataID, Self.nusRX].contains($0.characteristic.uuid) }) else {
            peripheral.respond(to: first, withResult: .writeNotPermitted)
            return
        }
        peripheral.respond(to: first, withResult: .success)
        for request in requests where request.characteristic.uuid == Self.controlID {
            let central = request.central
            guard let bytes = request.value, var client = clients[central.identifier],
                  client.control, client.pending.count < 32 else { continue }
            handle(bytes, client: &client)
            clients[central.identifier] = client
            flush(central)
        }
    }

    func peripheralManagerIsReady(toUpdateSubscribers peripheral: CBPeripheralManager) {
        guard peripheral === manager else { return }
        for central in control?.subscribedCentrals ?? [] { flush(central) }
    }

    private func flush(_ central: CBCentral) {
        guard let manager, let control, var client = clients[central.identifier] else { return }
        while let packet = client.pending.first {
            if packet.count <= central.maximumUpdateValueLength,
               !manager.updateValue(packet, for: control, onSubscribedCentrals: [central]) { break }
            client.pending.removeFirst()
        }
        clients[central.identifier] = client
    }

    private func enqueueStatus(_ client: inout Client) {
        guard client.control, client.data, client.requestedStatus else { return }
        client.requestedStatus = false
        client.pending.append(Data([Command.changeDataType.rawValue, 0]))
        client.pending.append(Data([Command.supportedFeatures.rawValue, Command.requestStatus.rawValue,
                                    Command.getSettings.rawValue, Command.tokenProof.rawValue]))
    }

    private func handle(_ packet: Data, client: inout Client) {
        guard let command = packet.first else { return }
        switch Command(rawValue: command) {
        case .requestStatus:
            client.requestedStatus = true
            enqueueStatus(&client)
        case .getSettings:
            if packet.count == 1 || packet.dropFirst().contains(0) {
                client.pending.append(Data([Command.getSettings.rawValue, 0, 1]))
            } else {
                client.pending.append(error(command, 1))
            }
        case .tokenProof:
            let response = tokenProof(packet, client: &client)
            client.pending.insert(response, at: 0)
        default:
            client.pending.append(error(command, 1))
        }
    }

    private func tokenProof(_ packet: Data, client: inout Client) -> Data {
        let command = Command.tokenProof.rawValue
        guard let subcommand = packet.dropFirst().first else { return error(command, 2) }
        switch subcommand {
        case 0:
            client.expectedProof = nil
            guard packet.count == 18 else { return error(command, 2) }
            guard let credentials: Credentials = try? Keychain.read(.pairing) else { return error(command, 5) }
            var random = [UInt8](repeating: 0, count: 16)
            let result = random.withUnsafeMutableBytes { buffer in
                guard let address = buffer.baseAddress else { return errSecParam }
                return SecRandomCopyBytes(kSecRandomDefault, buffer.count, address)
            }
            guard result == errSecSuccess else { return error(command, 4) }
            let nonces = Data(packet.dropFirst(2)) + Data(random)
            let key = credentials.proofKey
            let device = HMAC<SHA256>.authenticationCode(for: Data("mg token proof v1 device".utf8) + nonces, using: key)
            client.expectedProof = Data("mg token proof v1 client".utf8) + nonces
            return Data([command, 1]) + Data(random) + Data(device)
        case 2:
            guard let expected = client.expectedProof else { return error(command, 3) }
            client.expectedProof = nil
            guard packet.count == 34 else { return error(command, 2) }
            guard let credentials: Credentials = try? Keychain.read(.pairing) else { return error(command, 5) }
            let match = HMAC<SHA256>.isValidAuthenticationCode(packet.dropFirst(2), authenticating: expected,
                                                               using: credentials.proofKey)
            return Data([command, 3, match ? 1 : 0])
        default:
            return error(command, 1)
        }
    }

    private func error(_ command: UInt8, _ code: UInt8) -> Data {
        Data([Command.error.rawValue, command, 1, code, 0])
    }
}
