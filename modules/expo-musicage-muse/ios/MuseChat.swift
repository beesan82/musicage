// Chat and control flows adapted from the Muse Gadget SDK (linux/src/musegadget/link_client.py).
// Copyright (c) Meta Platforms, Inc. and affiliates.
// SPDX-License-Identifier: Apache-2.0
//
// Ported from the gaze robot's MuseChat.swift and changed for MUSICAGE: what it
// says of itself (names, model, User-Agent), and the time limits, because a
// staging score takes far longer than a spoken reply. The image path is unused.

import CryptoKit
import Foundation

enum MuseChat {
    static let maxInputBytes = 4096
    static let maxImageBytes = 36_000
    /// The longest turn there can be. The caller ends a turn at its own limit, by cancelling.
    static let maxTurnSeconds: Double = 600
    static let appVersion = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0.0"

    @MainActor
    private final class Connection {
        let credentials: Credentials
        let session: URLSession
        let socket: URLSessionWebSocketTask
        let chatID: String
        var noise: MuseNoise?
        var subscription: UInt64 = 2
        var nextStream: UInt64 = 5  // 1: control, 2/4: subscription, 3: first send
        var remainder = Data()
        var completedMessages: [String] = []

        init(credentials: Credentials, session: URLSession, socket: URLSessionWebSocketTask, chatID: String) {
            self.credentials = credentials
            self.session = session
            self.socket = socket
            self.chatID = chatID
        }

        func matches(_ other: Credentials) -> Bool {
            credentials.node_id == other.node_id && credentials.access_token == other.access_token
                && credentials.refresh_token == other.refresh_token && credentials.api_url_v2 == other.api_url_v2
                && credentials.noise_host == other.noise_host && credentials.preferred_vm_id == other.preferred_vm_id
        }
    }

    @MainActor private static var connection: Connection?
    @MainActor private static var isSending = false
    @MainActor private static var generation = UUID()
    @MainActor private static let chatSessions = MuseChatSession(defaults: .standard)

    @MainActor
    static func resetSession(for nodeID: String) {
        disconnect()
        chatSessions.reset(for: nodeID)
    }

    @MainActor
    static func disconnect() {
        generation = UUID()
        discardConnection()
    }

    @MainActor
    private static func discardConnection() {
        guard let current = connection else { return }
        connection = nil
        current.socket.cancel(with: .goingAway, reason: nil)
        current.session.invalidateAndCancel()
    }

    /// - Parameter compose: 送る文を作る。送り先のチャットIDと、そのチャットがサーバー側にまだ無いかを受け取る。
    ///   セッションを作り直して再送する時は、新しいIDでもう一度呼ぶ。
    @MainActor
    static func send(_ compose: @MainActor (String, Bool) -> String, frameJPEG: Data? = nil, requireImage: Bool = false, credentials: Credentials,
                     onSending: @MainActor (ContinuousClock.Instant) -> Void,
                     onSubmitted: @MainActor () -> Void,
                     onFinalReceived: @MainActor (ContinuousClock.Instant) -> Void,
                     onPartial: @MainActor (String, ContinuousClock.Instant) -> Void,
                     onDelta: @MainActor (String) -> Void = { _ in }) async throws -> String {
        try Task.checkCancellation()
        guard !isSending else { throw MuseError.protocolFrame }
        isSending = true
        defer { isSending = false }

        let started: ContinuousClock.Instant = .now
        let generation = Self.generation
        var mayRetry = true
        var active = credentials
        var refreshed = false
        var recreated = false
        while true {
            do {
                return try await sendAttempt(compose, frameJPEG: frameJPEG, requireImage: requireImage, credentials: active,
                                             generation: generation, started: started, mayRetry: &mayRetry,
                                             onSending: onSending, onSubmitted: onSubmitted,
                                             onFinalReceived: onFinalReceived,
                                             onPartial: onPartial, onDelta: onDelta)
            } catch MuseError.rejected(401) where !refreshed {
                refreshed = true
                try Task.checkCancellation()
                guard generation == Self.generation else { throw CancellationError() }
                let session = apiSession()
                defer { session.invalidateAndCancel() }
                // Persist a successful rotation even if the turn is cancelled during refresh.
                let expired = active
                let rotation = Task { try await refresh(session, expired) }
                active = try await rotation.value
                try Task.checkCancellation()
                guard generation == Self.generation else { throw CancellationError() }
                guard mayRetry else { throw MuseError.rejected(401) }
            } catch MuseError.notFound(let path) where path.hasPrefix("/chat/") {
                try Task.checkCancellation()
                guard generation == Self.generation else { throw CancellationError() }
                // The saved chat is gone, so later turns need a new ID even when this one can't be replayed.
                chatSessions.reset(for: active.node_id)
                guard mayRetry, !recreated else { throw MuseError.notFound(path) }
                recreated = true
            }
        }
    }

    private static func apiSession() -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 20
        configuration.timeoutIntervalForResource = 120
        return URLSession(configuration: configuration, delegate: SameOrigin(), delegateQueue: nil)
    }

    @MainActor
    private static func open(_ credentials: Credentials, generation: UUID) async throws -> Connection {
        let api = apiSession()
        defer { api.invalidateAndCancel() }
        let discovery = try await fetchVMs(api, credentials)
        try Task.checkCancellation()
        guard generation == Self.generation else { throw CancellationError() }
        guard discovery.status != 404 else { throw MuseError.notFound("/fetch_vms") }
        guard (200..<300).contains(discovery.status) else { throw MuseError.rejected(UInt64(discovery.status)) }
        let vms = discovery.vms
        guard let vm = (vms.first { $0.id == credentials.preferred_vm_id }
                        ?? vms.first { $0.isDefault } ?? vms.first) else { throw MuseError.vm }

        let host = credentials.noise_host.isEmpty ? "hatch.metaaivm.com" : credentials.noise_host
        guard host == "hatch.metaaivm.com" else { throw MuseError.credentials }
        var endpoint = URLComponents()
        endpoint.scheme = "wss"
        endpoint.host = host
        endpoint.path = "/v1/noise"
        endpoint.queryItems = [URLQueryItem(name: "vm_id", value: vm.id)]
        guard let url = endpoint.url else { throw MuseError.vm }

        let configuration = URLSessionConfiguration.ephemeral
        // Muse can think for long without sending anything; 20 seconds of silence must not end the turn.
        configuration.timeoutIntervalForRequest = maxTurnSeconds
        // The turn's deadline applies to active turns, not to the lifetime of the socket.
        configuration.timeoutIntervalForResource = 7 * 24 * 60 * 60
        let delegate = SameOrigin { socket in
            Task { @MainActor in
                if connection?.socket === socket { discardConnection() }
            }
        }
        let session = URLSession(configuration: configuration, delegate: delegate, delegateQueue: nil)
        var request = URLRequest(url: url)
        request.setValue("Bearer \(vm.token)", forHTTPHeaderField: "Authorization")
        let socket = session.webSocketTask(with: request)
        socket.maximumMessageSize = 65535
        let chatID = chatSessions.chatID(for: credentials.node_id)
        let current = Connection(credentials: credentials, session: session, socket: socket, chatID: chatID)
        connection = current
        return current
    }

    @MainActor
    private static func sendAttempt(_ compose: @MainActor (String, Bool) -> String, frameJPEG: Data?,
                                    requireImage: Bool, credentials: Credentials,
                                    generation: UUID, started: ContinuousClock.Instant, mayRetry: inout Bool,
                                    onSending: @MainActor (ContinuousClock.Instant) -> Void,
                                    onSubmitted: @MainActor () -> Void,
                                    onFinalReceived: @MainActor (ContinuousClock.Instant) -> Void,
                                    onPartial: @MainActor (String, ContinuousClock.Instant) -> Void,
                                    onDelta: @MainActor (String) -> Void) async throws -> String {
        if let current = connection,
           !current.matches(credentials) || current.socket.closeCode != .invalid || current.socket.state != .running {
            discardConnection()
        }
        let current: Connection
        if let existing = connection {
            current = existing
        } else {
            current = try await open(credentials, generation: generation)
        }
        let socket = current.socket
        let deadline = Task {
            do { try await Task.sleep(for: .seconds(maxTurnSeconds)) } catch { return }
            socket.cancel(with: .goingAway, reason: nil)
        }
        defer { deadline.cancel() }

        do {
            return try await withTaskCancellationHandler {
                try Task.checkCancellation()
                guard generation == Self.generation else { throw CancellationError() }
                // MuseNoise is a value type. Commit the advanced counters only after a successful turn.
                var noise: MuseNoise
                var subscriptionMissing = false
                var events: [TimedFrame] = []
                var eventBytes = 0
                let stream: UInt64
                let subscription = try JSONSerialization.data(withJSONObject: ["session_id": current.chatID])
                if let saved = current.noise {
                    noise = saved
                    stream = current.nextStream
                    current.nextStream += 1
                } else {
                    socket.resume()
                    noise = try await MuseNoise.connect(socket)
                    try await register(&noise, node: credentials.node_id)
                    try await noise.request(2, path: "/chat/subscribe", body: subscription, subscribe: true)
                    while true {
                        let received = try await receive(&noise)
                        let frame = received.frame
                        try check(frame, allowMissingChat: frame.stream == 2)
                        guard frame.stream == 2 else { continue }
                        subscriptionMissing = frame.status == 404
                        if subscriptionMissing {
                            events.removeAll()
                            eventBytes = 0
                        } else {
                            try buffer(received, in: &events, bytes: &eventBytes)
                        }
                        if frame.status != nil { break }
                    }
                    stream = 3
                }

                let text = compose(current.chatID, subscriptionMissing)
                var body: [String: Any] = [
                    "message": text, "output_modality": "text",
                    "device_id": credentials.node_id, "session_id": current.chatID
                ]
                let message = try JSONSerialization.data(withJSONObject: body)
                var attachment: Data?
                if let frameJPEG, !frameJPEG.isEmpty, frameJPEG.count <= maxImageBytes {
                    body["items"] = [
                        ["type": "text", "text": text],
                        ["type": "image", "mime_type": "image/jpeg", "data_base64": frameJPEG.base64EncodedString()]
                    ]
                    attachment = try JSONSerialization.data(withJSONObject: body)
                }

                if requireImage, attachment == nil { throw MuseError.protocolFrame }
                try Task.checkCancellation()
                guard generation == Self.generation else { throw CancellationError() }
                // Once submitted, replay is safe only if the send itself is explicitly rejected with 401 or 404.
                mayRetry = false
                onSending(.now)
                try await noise.request(stream, path: "/chat/stream", body: requireImage ? (attachment ?? message) : message,
                                        preferredBody: requireImage ? nil : attachment)
                var acknowledgement = Data()
                while true {
                    let received = try await receive(&noise)
                    let frame = received.frame
                    if frame.stream == stream, frame.status == 401 || frame.status == 404 { mayRetry = true }
                    if frame.stream == 2, (subscriptionMissing || current.subscription == 4),
                       frame.status != 401 { continue }
                    try check(frame)
                    if frame.stream == current.subscription {
                        try buffer(received, in: &events, bytes: &eventBytes)
                    }
                    guard frame.stream == stream else { continue }
                    acknowledgement += frame.body
                    guard acknowledgement.count <= 256 * 1024 else { throw MuseError.protocolFrame }
                    guard frame.ended else { continue }
                    guard let response = try JSONSerialization.jsonObject(with: acknowledgement) as? [String: Any]
                    else { throw MuseError.protocolFrame }
                    if unauthorized(response) {
                        mayRetry = true
                        throw MuseError.rejected(401)
                    }
                    guard response["ok"] as? Bool != false else { throw MuseError.protocolFrame }
                    try Task.checkCancellation()
                    onSubmitted()
                    if subscriptionMissing {
                        current.subscription = 4
                        try await noise.request(4, path: "/chat/subscribe", body: subscription, subscribe: true)
                    }
                    let reply = try await firstReply(&noise, connection: current, buffered: events, started: started,
                                                     onFinalReceived: onFinalReceived, onPartial: onPartial, onDelta: onDelta)
                    try Task.checkCancellation()
                    guard generation == Self.generation else { throw CancellationError() }
                    current.noise = noise
                    return reply
                }
            } onCancel: {
                socket.cancel(with: .goingAway, reason: nil)
            }
        } catch {
            let status = (socket.response as? HTTPURLResponse)?.statusCode
            if connection === current { discardConnection() }
            try Task.checkCancellation()
            if status == 401 || (error as? URLError)?.code == .userAuthenticationRequired {
                throw MuseError.rejected(401)
            }
            throw error
        }
    }

    private struct TimedFrame {
        let frame: MuseNoise.Frame
        let arrival: Date
        let instant: ContinuousClock.Instant
    }

    @MainActor
    private static func receive(_ noise: inout MuseNoise) async throws -> TimedFrame {
        let frame = try await noise.receive()
        return TimedFrame(frame: frame, arrival: .now, instant: .now)
    }

    private static func buffer(_ received: TimedFrame, in events: inout [TimedFrame], bytes: inout Int) throws {
        guard !received.frame.ended else { throw MuseError.noReply }
        guard !received.frame.body.isEmpty else { return }
        bytes += received.frame.body.count
        guard bytes <= 1024 * 1024 else { throw MuseError.protocolFrame }
        events.append(received)
    }

    private static func unauthorized(_ response: [String: Any]) -> Bool {
        for key in ["status", "status_code", "code"] {
            if response[key] as? Int == 401 || response[key] as? String == "401" { return true }
        }
        if let error = response["error"] as? [String: Any] { return unauthorized(error) }
        return false
    }

    private struct VM {
        let id: String
        let token: String
        let isDefault: Bool
    }

    private static func fetchVMs(_ session: URLSession, _ credentials: Credentials) async throws
        -> (status: Int, vms: [VM]) {
        var request = try apiRequest("/fetch_vms", credentials: credentials, token: credentials.access_token)
        request.setValue("1.0.0", forHTTPHeaderField: "X-API-Version")
        let (data, response) = try await session.data(for: request)
        guard let status = (response as? HTTPURLResponse)?.statusCode else { throw MuseError.vm }
        guard (200..<300).contains(status) else { return (status, []) }
        guard let result = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              !Credentials.present(result["error_title"]), !Credentials.present(result["backend_error_code"]),
              let entries = result["vm_list"] as? [[String: Any]] else { throw MuseError.vm }
        return (status, entries.compactMap { entry in
            guard let token = entry["vm_auth_token"] as? String, !token.isEmpty else { return nil }
            let vmURL = (entry["vm_ws_url"] as? String).flatMap { $0.isEmpty ? nil : $0 }
                ?? entry["vm_url"] as? String
            let host = vmURL.flatMap { URL(string: $0)?.host }
            let label = host.flatMap { $0.contains(".") ? $0.split(separator: ".").first.map(String.init) : nil }
            let id = (entry["vm_id"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? label ?? ""
            guard (1...64).contains(id.utf8.count), id.utf8.allSatisfy({ (33...126).contains($0) }) else { return nil }
            return VM(id: id, token: token, isDefault: entry["default"] as? Bool == true)
        })
    }

    @MainActor
    private static func refresh(_ session: URLSession, _ credentials: Credentials) async throws -> Credentials {
        guard let token = credentials.refresh_token.split(separator: ":").last else { throw MuseError.credentials }
        var request = try apiRequest("/device_token/refresh", credentials: credentials, token: "hatch_refresh:\(token)")
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        var body = ["device_id": credentials.node_id]
        let sdkToken: String? = try Keychain.read(.sdkToken)
        if let sdkToken, !sdkToken.isEmpty { body["sdk_token"] = sdkToken }
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await session.data(for: request)
        guard let status = (response as? HTTPURLResponse)?.statusCode else { throw MuseError.credentials }
        guard status != 404 else { throw MuseError.notFound("/device_token/refresh") }
        guard (200..<300).contains(status) else { throw MuseError.rejected(UInt64(status)) }
        let root = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        let tokens = root?["payload"] as? [String: Any] ?? root
        guard let access = tokens?["access_token"] as? String, !access.isEmpty,
              let refresh = tokens?["refresh_token"] as? String, !refresh.isEmpty else { throw MuseError.credentials }
        let current: Credentials? = try Keychain.read(.pairing)
        guard current?.access_token == credentials.access_token,
              current?.refresh_token == credentials.refresh_token else { throw MuseError.credentials }
        var updated = credentials
        updated.tokenProofKey = credentials.proofKey.withUnsafeBytes { Data($0) }
        updated.access_token = access
        updated.refresh_token = refresh
        updated.access_token_saved_at = Int(Date().timeIntervalSince1970)
        try Keychain.write(updated, to: .pairing)
        return updated
    }

    private static func apiRequest(_ path: String, credentials: Credentials, token: String) throws -> URLRequest {
        guard ["https://api.muse.ai", "https://hatch-api.meta.ai"].contains(credentials.api_url_v2),
              let url = URL(string: credentials.api_url_v2 + path) else { throw MuseError.credentials }
        var request = URLRequest(url: url, timeoutInterval: 15)
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("musicage/\(appVersion) (iOS)", forHTTPHeaderField: "User-Agent")
        return request
    }

    static func check(_ frame: MuseNoise.Frame, allowMissingChat: Bool = false) throws {
        if let status = frame.status, !(200..<300).contains(status), !(allowMissingChat && status == 404) {
            guard status == 404 else { throw MuseError.rejected(status) }
            switch frame.stream {
            case 1: throw MuseError.notFound("/api/gadget/control")
            case 2, 4: throw MuseError.notFound("/chat/subscribe")
            default: throw MuseError.notFound("/chat/stream")
            }
        }
        if frame.stream == 1, frame.ended { throw MuseError.protocolFrame }
    }

    @MainActor
    private static func register(_ noise: inout MuseNoise, node: String) async throws {
        let requestID = UUID().uuidString.lowercased()
        let parameters: [String: Any] = [
            "node_id": node, "display_name": "MUSICAGE", "platform": "ios", "version": appVersion,
            "device_family": "gadget", "model_id": "musicage-ios", "metadata": ["model_name": "MUSICAGE iOS"],
            "is_wakeup_supported": false, "commands_v2": [String: String]()
        ]
        let json = try JSONSerialization.data(withJSONObject: [
            "type": "req", "id": requestID, "method": "link.register", "params": parameters
        ])
        var length = UInt32(json.count).littleEndian
        let payload = withUnsafeBytes(of: &length) { Data($0) } + json
        try await noise.request(1, path: "/api/gadget/control", body: Data(), gadget: true, open: true)
        try await noise.control(1, body: payload)
        var buffer = Data()
        while true {
            let frame = try await noise.receive()
            try check(frame)
            guard frame.stream == 1 else { continue }
            buffer += frame.body
            while buffer.count >= 4 {
                let size = buffer.prefix(4).enumerated().reduce(0) { $0 | (Int($1.element) << ($1.offset * 8)) }
                guard size <= 256 * 1024 else { throw MuseError.protocolFrame }
                guard buffer.count >= size + 4 else { break }
                let content = Data(buffer.dropFirst(4).prefix(size))
                buffer = Data(buffer.dropFirst(size + 4))
                guard size > 0,
                      let result = (try? JSONSerialization.jsonObject(with: content)) as? [String: Any],
                      result["id"] as? String == requestID else { continue }
                if unauthorized(result) { throw MuseError.rejected(401) }
                guard result["ok"] as? Bool != false, !Credentials.present(result["error"]) else {
                    throw MuseError.rejected(403)
                }
                return
            }
        }
    }

    @MainActor
    private static func firstReply(_ noise: inout MuseNoise, connection current: Connection,
                                   buffered: [TimedFrame], started: ContinuousClock.Instant,
                                   onFinalReceived: @MainActor (ContinuousClock.Instant) -> Void,
                                   onPartial: @MainActor (String, ContinuousClock.Instant) -> Void,
                                   onDelta: @MainActor (String) -> Void) async throws -> String {
        var lines = current.remainder
        var pending = buffered.makeIterator()
        var messages: [String: String] = [:]
        var partialID: String?
        var reply: String?
        var firstDelta = true
        let previous = Set(current.completedMessages)
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "HH:mm:ss.SSS"

        while true {
            try Task.checkCancellation()
            let received: TimedFrame
            if let ready = pending.next() {
                received = ready
            } else if let reply {
                current.remainder = lines
                current.completedMessages = Array((current.completedMessages + messages.keys.sorted()).suffix(128))
                return reply
            } else {
                received = try await receive(&noise)
            }
            let frame = received.frame
            if frame.stream == 2, current.subscription == 4, frame.status != 401 { continue }
            try check(frame)
            guard frame.stream == current.subscription else { continue }
            lines += frame.body

            while !lines.isEmpty, let end = lines.firstIndex(of: 10) ?? (frame.ended ? lines.endIndex : nil) {
                guard lines.distance(from: lines.startIndex, to: end) <= 256 * 1024 else {
                    throw MuseError.protocolFrame
                }
                let line = Data(lines[..<end])
                lines = end == lines.endIndex ? Data() : Data(lines[lines.index(after: end)...])
                guard let event = (try? JSONSerialization.jsonObject(with: line)) as? [String: Any],
                      event["type"] as? String == "event", let name = event["event"] as? String,
                      let payload = event["payload"] as? [String: Any],
                      (payload["session_id"] as? String ?? event["session_id"] as? String) == current.chatID,
                      payload["role"] as? String != "user",
                      let id = (payload["message_id"] ?? event["message_id"] ?? payload["id"]) as? String,
                      !id.isEmpty, id.utf8.count <= 512 else { continue }
                let key = id.hasPrefix("assistant-msg-") ? String(id.dropFirst("assistant-msg-".count)) : id
                guard !previous.contains(key) else { continue }
                switch name {
                case "delta.text_append":
                    let elapsed = started.duration(to: received.instant).components
                    let milliseconds = elapsed.seconds * 1_000 + elapsed.attoseconds / 1_000_000_000_000_000
                    let label = firstDelta ? "delta.text_append（初回）" : "delta.text_append"
                    firstDelta = false
                    onDelta("\(label) \(formatter.string(from: received.arrival)) +\(milliseconds) ms")
                    if let delta = payload["text"] as? String {
                        messages[key, default: ""] += delta
                        guard messages.count <= 32, messages[key, default: ""].utf8.count <= 65536
                        else { throw MuseError.protocolFrame }
                        if reply == nil, partialID == nil, !delta.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                            partialID = key
                        }
                        if reply == nil, partialID == key, let partial = messages[key] {
                            onPartial(partial, received.instant)
                        }
                    }
                case "delta.message_done", "message.assistant":
                    if name == "message.assistant", payload["display_text_ready"] as? Bool == false { continue }
                    let text = payload["display_text"] as? String ?? payload["transcript"] as? String
                        ?? payload["content"] as? String ?? messages[key] ?? ""
                    guard text.utf8.count <= 65536 else { throw MuseError.protocolFrame }
                    if reply == nil, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        onFinalReceived(received.instant)
                        reply = text
                    }
                    messages[key] = messages[key] ?? ""
                    guard messages.count <= 32 else { throw MuseError.protocolFrame }
                default: break
                }
            }
            guard lines.count <= 256 * 1024 else { throw MuseError.protocolFrame }
            if frame.ended {
                if connection === current { discardConnection() }
                guard let reply else { throw MuseError.noReply }
                return reply
            }
        }
    }
}
