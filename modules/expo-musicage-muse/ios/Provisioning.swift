// Adapted from linux/src/musegadget/{ble_setup,server_hosts,pair,muse_api,network}.py.
// Copyright (c) Meta Platforms, Inc. and affiliates.
// SPDX-License-Identifier: Apache-2.0

import Foundation
import CryptoKit

struct Credentials: Codable {
    var access_token: String
    var refresh_token: String
    let token_type: String
    let username: String
    let api_url: String
    let api_url_v2: String
    let noise_host: String
    let preferred_vm_id: String?
    let node_id: String
    var access_token_saved_at: Int?
    var tokenProofKey: Data?

    enum Refusal: String, Error {
        case missing = "error_missing_credentials"
        case host = "error_invalid_host"
    }

    init(_ command: [String: Any], nodeID: String) throws {
        func text(_ key: String) -> String { command[key] as? String ?? "" }
        guard !text("access_token").isEmpty, !text("refresh_token").isEmpty,
              text("token_type") == "device" else { throw Refusal.missing }

        func allowed(_ key: String, _ values: Set<String>) -> Bool {
            guard let raw = command[key], !(raw is NSNull) else { return true }
            guard let value = raw as? String else { return false }
            return value.isEmpty || values.contains(value)
        }
        let apiHosts: Set<String> = ["https://api.muse.ai", "https://hatch-api.meta.ai"]
        guard allowed("api_url", apiHosts), allowed("api_url_v2", apiHosts),
              allowed("noise_host", ["hatch.metaaivm.com"]) else { throw Refusal.host }

        access_token = text("access_token")
        refresh_token = text("refresh_token")
        token_type = "device"
        username = text("username")
        api_url = text("api_url")
        api_url_v2 = text("api_url_v2").isEmpty ? "https://api.muse.ai" : text("api_url_v2")
        noise_host = text("noise_host")
        let preferred = text("preferred_vm_id")
        preferred_vm_id = (1...64).contains(preferred.utf8.count)
            && preferred.utf8.allSatisfy { (33...126).contains($0) } ? preferred : nil
        node_id = nodeID
    }

    var proofKey: SymmetricKey {
        if let tokenProofKey { return SymmetricKey(data: tokenProofKey) }
        return HKDF<SHA256>.deriveKey(inputKeyMaterial: SymmetricKey(data: Data(access_token.utf8)),
                                      salt: Data("mg token proof v1".utf8), info: Data(node_id.utf8),
                                      outputByteCount: 32)
    }

    func verify() async -> Bool {
        guard let url = URL(string: api_url_v2 + "/fetch_vms") else { return false }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForResource = 15
        configuration.urlCache = nil
        let session = URLSession(configuration: configuration, delegate: SameOrigin(), delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }

        var request = URLRequest(url: url, timeoutInterval: 15)
        request.setValue("Bearer \(access_token)", forHTTPHeaderField: "Authorization")
        request.setValue("1.0.0", forHTTPHeaderField: "X-API-Version")
        do {
            let (data, response) = try await session.data(for: request)
            guard let status = (response as? HTTPURLResponse)?.statusCode, (200..<300).contains(status),
                  let result = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                  !Self.present(result["error_title"]), !Self.present(result["backend_error_code"]),
                  let vms = result["vm_list"] as? [Any] else { return false }
            return vms.contains { entry in
                guard let vm = entry as? [String: Any] else { return false }
                return (Self.present(vm["vm_ws_url"]) || Self.present(vm["vm_url"]))
                    && Self.present(vm["vm_auth_token"])
            }
        } catch {
            return false
        }
    }

    static func present(_ value: Any?) -> Bool {
        switch value {
        case nil, is NSNull: false
        case let value as String: !value.isEmpty
        case let value as NSNumber: value.doubleValue != 0
        case let value as [Any]: !value.isEmpty
        case let value as [String: Any]: !value.isEmpty
        default: true
        }
    }
}

final class SameOrigin: NSObject, URLSessionWebSocketDelegate {
    private let onSocketClosed: @Sendable (URLSessionWebSocketTask) -> Void

    init(onSocketClosed: @escaping @Sendable (URLSessionWebSocketTask) -> Void = { _ in }) {
        self.onSocketClosed = onSocketClosed
        super.init()
    }

    func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask,
                    didCloseWith closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) {
        onSocketClosed(webSocketTask)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: (any Error)?) {
        if let socket = task as? URLSessionWebSocketTask { onSocketClosed(socket) }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest) async -> URLRequest? {
        guard let original = task.originalRequest, let source = original.url, let target = request.url,
              ["https", "wss"].contains(source.scheme ?? ""), target.scheme == source.scheme,
              source.host?.lowercased() == target.host?.lowercased(),
              (source.port ?? 443) == (target.port ?? 443), target.user == nil, target.password == nil
        else { return nil }
        var redirected = request
        redirected.setValue(original.value(forHTTPHeaderField: "Authorization"), forHTTPHeaderField: "Authorization")
        return redirected
    }
}
