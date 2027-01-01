// Setup dispatch adapted from linux/src/musegadget/ble_setup.py.
// Copyright (c) Meta Platforms, Inc. and affiliates.
// SPDX-License-Identifier: Apache-2.0
//
// Ported from the gaze robot's SetupPeripheral.swift and changed for MUSICAGE:
// no Observation (the app supports iOS 16), no event log, a failure code for
// JS, and pairing again is allowed while an earlier pairing is kept.

@preconcurrency import CoreBluetooth
import Foundation

@MainActor
final class SetupPeripheral: NSObject, @preconcurrency CBPeripheralManagerDelegate {
    private static let serviceID = CBUUID(string: "7fdd3d1c-38ea-46cf-8b46-314ecf5f240c")
    private static let rxID = CBUUID(string: "4d593029-28a2-4a6e-a1f0-3c2d5e8f9b01")
    private static let txID = CBUUID(string: "d75dc4ca-7b2b-4e9c-8f0a-1d2e3f4a5b6c")
    private static let sensitive: Set<String> = [
        "provision", "provision_v2", "wifi_scan", "ota", "device.ota", "unpair", "set_wifi", "set_auth"
    ]
    private static let plainStatuses: Set<String> = [
        "error_encryption_required", "error_pairing_invalid_hello", "error_pairing_unavailable", "error_pairing_decrypt"
    ]

    /// Called after any state below changed; it must not call back into this object.
    var onChange: (() -> Void)?

    private(set) var running = false { didSet { onChange?() } }
    private(set) var advertising = false { didSet { onChange?() } }
    private(set) var pairedNode: String? { didSet { onChange?() } }
    private(set) var hasSDKToken = false { didSet { onChange?() } }
    /// Why the last pairing ended without one.
    private(set) var failure: MuseFailureCode? { didSet { onChange?() } }
    /// The last `start` stored new credentials.
    private(set) var completed = false
    private(set) var identity: Identity?
    private var manager: CBPeripheralManager?
    private var service: CBMutableService?
    private var tx: CBMutableCharacteristic?
    private var subscriber: CBCentral?
    private var framing = Framing()
    private struct Notification {
        let packet: Data
        var onSent: (() -> Void)?
    }
    private var pending: [Notification] = []
    private var notificationDelay: Task<Void, Never>?
    private var waitingForReady = false
    private var pairing: Pairing? { didSet { onChange?() } }
    private var plaintextBlocked = false
    private var clientFinishedTimeout: Task<Void, Never>?
    private var verification: Task<Void, Never>?
    private var shutdown: Task<Void, Never>?
    private var closingDelay: Duration?
    private var closingFailure: MuseFailureCode?
    private let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "unknown"

    var awaitingPairingConfirmation: Bool { closingDelay == nil && pairing?.awaitingConfirmation == true }

    /// The Keychain cannot be read while the phone is locked; what was known stays then.
    func loadStorage() {
        do {
            identity = try Identity.loadOrCreate()
            let saved: Credentials? = try Keychain.read(.pairing)
            pairedNode = saved?.node_id
            let token: String? = try Keychain.read(.sdkToken)
            hasSDKToken = token?.isEmpty == false
        } catch {}
    }

    func saveSDKToken(_ input: String) -> Bool {
        let token = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else { return false }
        do {
            try Keychain.write(token, to: .sdkToken)
            hasSDKToken = true
            if failure == .noToken { failure = nil }
            return true
        } catch {
            return false
        }
    }

    func clearSDKToken() -> Bool {
        do {
            try Keychain.remove(.sdkToken)
            hasSDKToken = false
            return true
        } catch {
            return false
        }
    }

    /// An earlier pairing stays in the Keychain until a new one replaces it.
    func start() {
        guard !running else { return }
        loadStorage()
        completed = false
        failure = nil
        guard identity != nil else { failure = .pairingFailed; return }
        // Muse refuses a community device that has no SDK token to show.
        guard hasSDKToken else { failure = .noToken; return }
        running = true
        manager = CBPeripheralManager(delegate: self, queue: .main)
    }

    func stop(_ reason: MuseFailureCode? = nil) {
        guard running else { return }
        failure = completed ? nil : reason
        running = false
        advertising = false
        if manager?.state == .poweredOn {
            manager?.stopAdvertising()
            manager?.removeAllServices()
        }
        manager?.delegate = nil
        manager = nil
        service = nil
        tx = nil
        clearConnection()
    }

    private func clearConnection() {
        subscriber = nil
        framing = Framing()
        notificationDelay?.cancel()
        notificationDelay = nil
        pending.removeAll()
        waitingForReady = false
        pairing = nil
        clientFinishedTimeout?.cancel()
        clientFinishedTimeout = nil
        plaintextBlocked = false
        verification?.cancel()
        verification = nil
        shutdown?.cancel()
        shutdown = nil
        closingDelay = nil
        closingFailure = nil
    }

    func peripheralManagerDidUpdateState(_ peripheral: CBPeripheralManager) {
        guard manager === peripheral, running else { return }
        guard peripheral.state == .poweredOn else {
            advertising = false
            service = nil
            tx = nil
            clearConnection()
            switch peripheral.state {
            case .unauthorized: stop(.bluetoothDenied)
            case .poweredOff: stop(.bluetoothOff)
            case .unsupported: stop(.pairingFailed)
            default: break
            }
            return
        }
        guard service == nil else { return }
        let service = CBMutableService(type: Self.serviceID, primary: true)
        let tx = CBMutableCharacteristic(type: Self.txID, properties: [.read, .notify], value: nil, permissions: .readable)
        service.characteristics = [
            CBMutableCharacteristic(type: Self.rxID, properties: [.write, .writeWithoutResponse],
                                    value: nil, permissions: .writeable),
            tx
        ]
        self.service = service
        self.tx = tx
        peripheral.add(service)
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, didAdd service: CBService, error: Error?) {
        guard running, manager === peripheral, self.service === service, let identity else { return }
        guard error == nil else {
            stop(.pairingFailed)
            return
        }
        peripheral.startAdvertising([CBAdvertisementDataServiceUUIDsKey: [Self.serviceID],
                                     CBAdvertisementDataLocalNameKey: identity.bleName])
    }

    func peripheralManagerDidStartAdvertising(_ peripheral: CBPeripheralManager, error: Error?) {
        guard running, manager === peripheral else { return }
        guard error == nil else {
            stop(.pairingFailed)
            return
        }
        advertising = true
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, central: CBCentral,
                           didSubscribeTo characteristic: CBCharacteristic) {
        guard running, manager === peripheral, characteristic === tx, subscriber == nil else { return }
        subscriber = central
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, central: CBCentral,
                           didUnsubscribeFrom characteristic: CBCharacteristic) {
        guard manager === peripheral, characteristic === tx, subscriber?.identifier == central.identifier else { return }
        let shouldStop = closingDelay != nil
        let reason = closingFailure
        clearConnection()
        if shouldStop { stop(reason) }
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, didReceiveRead request: CBATTRequest) {
        guard running, manager === peripheral, request.characteristic.uuid == Self.txID else {
            peripheral.respond(to: request, withResult: .readNotPermitted)
            return
        }
        guard request.offset == 0 else {
            peripheral.respond(to: request, withResult: .invalidOffset)
            return
        }
        // Setup replies are sent as notifications. Reads never expose a prior reply.
        request.value = Data()
        peripheral.respond(to: request, withResult: .success)
    }

    func peripheralManager(_ peripheral: CBPeripheralManager, didReceiveWrite requests: [CBATTRequest]) {
        guard let first = requests.first else { return }
        guard running, manager === peripheral,
              requests.allSatisfy({
                  $0.characteristic.uuid == Self.rxID && $0.offset == 0 && $0.value != nil
                      && $0.central.identifier == subscriber?.identifier
              }) else {
            peripheral.respond(to: first, withResult: .writeNotPermitted)
            return
        }
        peripheral.respond(to: first, withResult: .success)
        for request in requests {
            guard closingDelay == nil else { break }
            if let packet = request.value, let message = framing.feed(packet) { handle(message) }
        }
    }

    func peripheralManagerIsReady(toUpdateSubscribers peripheral: CBPeripheralManager) {
        guard manager === peripheral else { return }
        waitingForReady = false
        flush()
    }

    private func queue(_ message: Data, framed: Bool = true, onSent: (() -> Void)? = nil) {
        guard let subscriber else { return }
        let maximumLength = subscriber.maximumUpdateValueLength
        let packets = framed || message.count > maximumLength
            ? Framing.packets(message, maximumLength: maximumLength) : [message]
        guard let packets, pending.count + packets.count <= 512 else {
            stop(.pairingFailed)
            return
        }
        pending.append(contentsOf: packets.map { Notification(packet: $0) })
        pending[pending.count - 1].onSent = onSent
        flush()
    }

    private func flush() {
        guard notificationDelay == nil, !waitingForReady, let manager, let tx, let subscriber else { return }
        if let notification = pending.first {
            guard manager.updateValue(notification.packet, for: tx, onSubscribedCentrals: [subscriber]) else {
                waitingForReady = true
                return
            }
            pending.removeFirst()
            notificationDelay = Task { [weak self] in
                do { try await Task.sleep(for: .milliseconds(50)) } catch { return }
                self?.notificationDelay = nil
                self?.flush()
            }
            notification.onSent?()
            return
        }
        if let closingDelay, shutdown == nil {
            shutdown = Task { [weak self] in
                do { try await Task.sleep(for: closingDelay) } catch { return }
                self?.stop(self?.closingFailure)
            }
        }
    }

    private func closeAfterSending(_ delay: Duration, _ reason: MuseFailureCode? = nil) {
        guard running else { return }
        closingFailure = reason
        closingDelay = delay
        flush()
    }

    private func send(_ message: [String: Any], encrypted: Bool = false, onSent: (() -> Void)? = nil) {
        guard running, let data = try? JSONSerialization.data(withJSONObject: message) else { return }
        if encrypted {
            guard let envelope = try? pairing?.seal(data),
                  let record = try? JSONSerialization.data(withJSONObject: envelope) else { return }
            queue(record, onSent: onSent)
        } else {
            queue(data, onSent: onSent)
        }
    }

    static func deviceInfoJSON(_ identity: Identity, version: String) throws -> String {
        // cJSON insertion order in app.c and link_pairing.c (community, no Wi-Fi).
        let fields: [(String, Any)] = [
            ("type", "device_info"), ("node_id", identity.nodeID), ("version", version),
            ("device_id", identity.deviceID), ("mac", identity.mac), ("model", "hatch_link"),
            ("pairing_protocol", 5), ("pairing_auth", "none"), ("pairing_auth_epoch", 0),
            ("pairing_policy", Pairing.policy), ("firmware_version", version),
            ("wifi", "none"), ("mgcommands", 1), ("build_sha", "")
        ]
        let members = try fields.map { key, value in
            let encoded = try JSONSerialization.data(withJSONObject: value,
                options: [.fragmentsAllowed, .withoutEscapingSlashes])
            return "\"\(key)\":\(String(decoding: encoded, as: UTF8.self))"
        }
        return "{" + members.joined(separator: ",") + "}"
    }

    private func sendDeviceInfo(_ identity: Identity) {
        guard let json = try? Self.deviceInfoJSON(identity, version: version) else { return }
        queue(Data(json.utf8))
    }

    private func sendStatus(_ status: String, sdkToken: String? = nil, onSent: (() -> Void)? = nil) {
        if pairing?.expired == false {
            var message = ["type": "status", "status": status]
            if let sdkToken, !sdkToken.isEmpty { message["sdk_token"] = sdkToken }
            send(message, encrypted: true, onSent: onSent)
        } else if !plaintextBlocked, Self.plainStatuses.contains(status) {
            queue(Data(status.utf8), framed: false)
        }
    }

    private func handle(_ raw: Data, decrypted: Bool = false) {
        guard let identity else { return }
        guard let command = (try? JSONSerialization.jsonObject(with: raw)) as? [String: Any] else {
            sendStatus("error_invalid_command")
            return
        }
        let action = command["action"] as? String ?? ""
        switch (decrypted, action) {
        case (false, "pairing_client_hello"):
            guard Pairing.validHello(command) else { sendStatus("error_pairing_invalid_hello"); return }
            clientFinishedTimeout?.cancel()
            clientFinishedTimeout = nil
            verification?.cancel()
            verification = nil
            pairing = try? Pairing(hello: command, identity: identity, version: version)
            guard let pairing, let deadline = pairing.deadline else {
                sendStatus("error_pairing_invalid_hello")
                return
            }
            plaintextBlocked = true
            let id = pairing.id
            clientFinishedTimeout = Task { [weak self] in
                do { try await ContinuousClock().sleep(until: deadline) } catch { return }
                guard let self, !Task.isCancelled, self.pairing?.id == id,
                      self.pairing?.expired == true else { return }
                self.pairing = nil
                self.clientFinishedTimeout = nil
            }
            send(pairing.ready)
        case (false, "pairing_encrypted"):
            guard let plain = try? pairing?.open(command) else { rejectRecord(); return }
            handle(plain, decrypted: true)
        case (_, "get_device_info"):
            sendDeviceInfo(identity)
        case (false, _) where plaintextBlocked:
            return
        case (false, _) where Self.sensitive.contains(action):
            sendStatus("error_encryption_required")
        case (true, "pairing_client_finished"):
            guard let id = pairing?.id, pairing?.receiveClientFinished(command) == true else {
                rejectRecord()
                return
            }
            clientFinishedTimeout?.cancel()
            clientFinishedTimeout = nil
            // The client waits for this record before prompting for a tap.
            sendStatus("confirm_required") { [weak self] in
                guard let self, self.pairing?.id == id, self.closingDelay == nil else { return }
                _ = self.pairing?.armConfirmation()
            }
        case (true, _) where Self.sensitive.contains(action) && pairing?.confirmed != true:
            sendStatus("error_pairing_confirm_required")
        case (true, "provision"), (true, "provision_v2"):
            provision(command, nodeID: identity.nodeID)
        default:
            sendStatus("error_unknown_action")
        }
    }

    /// The tap the policy `confirm_press` asks for. Only from here does the SDK token leave.
    func confirmPairing() {
        guard running, closingDelay == nil, pairing?.confirmPress() == true else { return }
        let token: String?
        do { token = try Keychain.read(.sdkToken) }
        catch {
            sendStatus("error_storage")
            closeAfterSending(.milliseconds(500), .pairingFailed)
            return
        }
        sendStatus("pairing_confirmed", sdkToken: token)
    }

    private func rejectRecord() {
        pairing = nil
        clientFinishedTimeout?.cancel()
        clientFinishedTimeout = nil
        verification?.cancel()
        verification = nil
        sendStatus("error_pairing_decrypt")
        // CoreBluetooth cannot forcibly disconnect a central. Withdraw the service after sending.
        closeAfterSending(.milliseconds(300), .pairingFailed)
    }

    private func provision(_ command: [String: Any], nodeID: String) {
        let credentials: Credentials
        do { credentials = try Credentials(command, nodeID: nodeID) }
        catch let refusal as Credentials.Refusal { sendStatus(refusal.rawValue); return }
        catch { return }

        guard verification == nil else { sendStatus("error_operation_in_progress"); return }
        guard let id = pairing?.id, pairing?.expired == false else { return }
        pairing?.beginProvisioning()
        verification = Task { [weak self] in
            let valid = await credentials.verify()
            guard let self, !Task.isCancelled, self.pairing?.id == id else { return }
            self.verification = nil
            guard self.pairing?.expired == false else { return }
            guard valid else {
                self.sendStatus("auth_failed")
                self.closeAfterSending(.milliseconds(500), .pairingFailed)
                return
            }
            var record = credentials
            record.access_token_saved_at = Int(Date().timeIntervalSince1970)
            do {
                try Keychain.write(record, to: .pairing)
                self.completed = true
                self.pairedNode = record.node_id
                self.sendStatus("auth_ok")
                self.closeAfterSending(.milliseconds(1500))
            } catch {
                self.sendStatus("error_storage")
                self.closeAfterSending(.milliseconds(500), .pairingFailed)
            }
        }
    }
}
