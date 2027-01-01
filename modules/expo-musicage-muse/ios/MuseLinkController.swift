import ExpoModulesCore
import UIKit

/// What JS may know of the connection: no token and no credential.
struct MuseLinkStatus: Equatable {
    var pairing: String
    var advertisedName: String?
    var nodeId: String?
    var hasToken: Bool
    var error: MuseFailureCode?

    var body: [String: Any] {
        func orNull(_ value: String?) -> Any {
            if let value { return value }
            return NSNull()
        }
        return [
            "pairing": pairing,
            "advertisedName": orNull(advertisedName),
            "nodeId": orNull(nodeId),
            "hasToken": hasToken,
            "error": orNull(error?.rawValue)
        ]
    }
}

/// Joins the ported pairing and chat to the Expo module. One for the process:
/// the Keychain, Bluetooth and `MuseChat`'s connection are shared anyway, and a
/// JS reload makes a new module while the old one goes away.
@MainActor
final class MuseLinkController {
    static let shared = MuseLinkController()

    /// How long the paired device can be found over Bluetooth after a pairing.
    private static let gadgetWindow: Duration = .seconds(120)
    /// JS only needs to see the answer grow, not every piece of it.
    private static let partialInterval: Duration = .milliseconds(200)

    /// One message under way.
    @MainActor
    private final class Turn {
        var task: Task<String, Error>?
        var submitted = false
        var timedOut = false
        var lastPartial: ContinuousClock.Instant?
    }

    private weak var module: ExpoMusicageMuseModule?
    private var owner: ObjectIdentifier?
    private let setup = SetupPeripheral()
    private let gadget = MuseGadgetPeripheral()
    private var gadgetStop: Task<Void, Never>?
    private var wasPairing = false
    private var changeScheduled = false
    private var lastSent: MuseLinkStatus?
    private var prompt: UIAlertController?
    private var turn: Turn?
    private var backgroundObserver: NSObjectProtocol?

    private init() {
        setup.onChange = { [weak self] in self?.scheduleChange() }
        backgroundObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
        ) { _ in
            MainActor.assumeIsolated { MuseLinkController.shared.enterBackground() }
        }
    }

    // MARK: - Module

    func attach(_ module: ExpoMusicageMuseModule) {
        self.module = module
        owner = ObjectIdentifier(module)
        lastSent = nil
    }

    func detach(_ leaving: ObjectIdentifier) {
        guard owner == leaving else { return }
        owner = nil
        module = nil
        stopPairing()
        turn?.task?.cancel()
    }

    private func enterBackground() {
        // iOS drops the advertised name in the background, so the other phone could not go on.
        setup.stop(.pairingFailed)
        stopGadget()
        turn?.task?.cancel()
    }

    // MARK: - Status

    func status() -> MuseLinkStatus {
        if !setup.running { setup.loadStorage() }
        return currentStatus
    }

    private var currentStatus: MuseLinkStatus {
        MuseLinkStatus(
            pairing: setup.running ? "waiting" : setup.pairedNode == nil ? "unpaired" : "paired",
            advertisedName: setup.running && setup.advertising ? setup.identity?.bleName : nil,
            nodeId: setup.pairedNode,
            hasToken: setup.hasSDKToken,
            error: setup.running ? nil : setup.failure
        )
    }

    /// Several fields change in one step of the pairing; JS gets the result of the step.
    private func scheduleChange() {
        guard !changeScheduled else { return }
        changeScheduled = true
        Task { @MainActor [weak self] in
            guard let self else { return }
            self.changeScheduled = false
            self.applyChange()
        }
    }

    private func applyChange() {
        if wasPairing, !setup.running, setup.completed { startGadget() }
        wasPairing = setup.running
        syncPrompt()
        let status = currentStatus
        guard status != lastSent else { return }
        lastSent = status
        module?.sendEvent("onMuseStatus", status.body)
    }

    // MARK: - Token and pairing

    func saveToken(_ token: String) -> Bool { setup.saveSDKToken(token) }

    func clearToken() -> Bool { setup.clearSDKToken() }

    func startPairing() {
        stopGadget()
        setup.start()
    }

    func stopPairing() {
        setup.stop()
        stopGadget()
    }

    private func startGadget() {
        guard let identity = setup.identity else { return }
        gadget.start(identity: identity)
        gadgetStop = Task { @MainActor [weak self] in
            do { try await Task.sleep(for: Self.gadgetWindow) } catch { return }
            self?.gadget.stop()
        }
    }

    private func stopGadget() {
        gadgetStop?.cancel()
        gadgetStop = nil
        gadget.stop()
    }

    /// The robot has a button for this tap. The JS contract has no function for it,
    /// and answering by itself would hand the SDK token to any phone nearby.
    private func syncPrompt() {
        guard setup.awaitingPairingConfirmation else {
            prompt?.dismiss(animated: true)
            prompt = nil
            return
        }
        guard prompt == nil, let presenter = module?.appContext?.utilities?.currentViewController() else { return }
        let name = setup.identity?.bleName ?? ""
        let alert = UIAlertController(
            title: "Museとペアリングしますか？",
            message: "もう1台のiPhoneのMuseアプリで、あなたが「\(name)」を選んだときだけ進めてください。"
                + "保存したSDKトークンを、そのMuseアプリに渡します。",
            preferredStyle: .alert
        )
        alert.addAction(UIAlertAction(title: "やめる", style: .cancel) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.prompt = nil
                self?.stopPairing()
            }
        })
        alert.addAction(UIAlertAction(title: "ペアリングする", style: .default) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.prompt = nil
                self?.setup.confirmPairing()
            }
        })
        prompt = alert
        presenter.present(alert, animated: true)
    }

    // MARK: - Chat

    /// A MuseSendOutcome (src/types.ts), also for a failure.
    func send(requestId: String, text: String, timeoutMs: Double) async -> [String: Any] {
        switch await exchange(requestId: requestId, text: text, timeoutMs: timeoutMs) {
        case .success(let reply): return ["ok": true, "text": reply]
        case .failure(let failed): return ["ok": false, "code": failed.code.rawValue]
        }
    }

    private struct Failed: Error { let code: MuseFailureCode }

    private func exchange(requestId: String, text: String, timeoutMs: Double) async -> Result<String, Failed> {
        guard text.utf8.count <= MuseChat.maxInputBytes else { return .failure(Failed(code: .tooLong)) }
        guard turn == nil else { return .failure(Failed(code: .busy)) }
        let credentials: Credentials
        do {
            let token: String? = try Keychain.read(.sdkToken)
            guard token?.isEmpty == false else { return .failure(Failed(code: .noToken)) }
            guard let saved: Credentials = try Keychain.read(.pairing) else { return .failure(Failed(code: .notPaired)) }
            credentials = saved
        } catch {
            return .failure(Failed(code: .unknown))
        }

        let current = Turn()
        turn = current
        defer { turn = nil }
        let task = Task { @MainActor [weak self] in
            try await MuseChat.send(
                { _, _ in text },
                credentials: credentials,
                onSending: { _ in current.submitted = true },
                onSubmitted: {},
                onFinalReceived: { _ in },
                onPartial: { partial, at in self?.sendPartial(requestId, partial, at: at, in: current) }
            )
        }
        current.task = task
        let limit = timeoutMs.isFinite ? min(max(timeoutMs, 0), MuseChat.maxTurnSeconds * 1_000) : 0
        let timer = Task { @MainActor in
            do { try await Task.sleep(for: .milliseconds(Int(limit))) } catch { return }
            current.timedOut = true
            task.cancel()
        }
        defer { timer.cancel() }

        do {
            let reply = try await task.value
            // Songs are minutes apart: the next one connects anew instead of keeping a socket up.
            MuseChat.disconnect()
            return .success(reply)
        } catch {
            if current.submitted {
                // Muse may still be writing this answer. In the same chat it would be
                // taken for the answer to the next song, so the next one gets a new chat.
                MuseChat.resetSession(for: credentials.node_id)
            } else {
                MuseChat.disconnect()
            }
            return .failure(Failed(code: current.timedOut ? .timeout : MuseFailureCode(error)))
        }
    }

    private func sendPartial(_ requestId: String, _ text: String, at instant: ContinuousClock.Instant, in turn: Turn) {
        if let last = turn.lastPartial, last.duration(to: instant) < Self.partialInterval { return }
        turn.lastPartial = instant
        module?.sendEvent("onMusePartial", ["requestId": requestId, "text": text])
    }
}
