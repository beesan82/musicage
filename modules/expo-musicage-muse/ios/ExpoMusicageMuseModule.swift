import ExpoModulesCore
import Foundation

/// Muse for MUSICAGE: the JS contract of src/types.ts over the pairing and chat
/// ported from the gaze robot.
///
/// Threading: everything runs on the main actor, in `MuseLinkController`. The
/// functions are queued on the main queue, so they keep the order of their calls.
public final class ExpoMusicageMuseModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ExpoMusicageMuse")

    Events("onMuseStatus", "onMusePartial")

    OnCreate {
      DispatchQueue.main.async { [weak self] in
        guard let self = self else { return }
        MainActor.assumeIsolated { MuseLinkController.shared.attach(self) }
      }
    }

    OnDestroy {
      let leaving = ObjectIdentifier(self)
      DispatchQueue.main.async {
        MainActor.assumeIsolated { MuseLinkController.shared.detach(leaving) }
      }
    }

    AsyncFunction("getStatus") { (promise: Promise) in
      MainActor.assumeIsolated {
        let status: Any = MuseLinkController.shared.status().body
        promise.resolve(status)
      }
    }.runOnQueue(.main)

    AsyncFunction("saveToken") { (token: String, promise: Promise) in
      MainActor.assumeIsolated {
        if MuseLinkController.shared.saveToken(token) {
          promise.resolve()
        } else {
          promise.reject(MuseFailureCode.unknown.rawValue, "The SDK token could not be stored.")
        }
      }
    }.runOnQueue(.main)

    AsyncFunction("clearToken") { (promise: Promise) in
      MainActor.assumeIsolated {
        if MuseLinkController.shared.clearToken() {
          promise.resolve()
        } else {
          promise.reject(MuseFailureCode.unknown.rawValue, "The SDK token could not be erased.")
        }
      }
    }.runOnQueue(.main)

    AsyncFunction("startPairing") { (promise: Promise) in
      MainActor.assumeIsolated {
        MuseLinkController.shared.startPairing()
        promise.resolve()
      }
    }.runOnQueue(.main)

    AsyncFunction("stopPairing") { (promise: Promise) in
      MainActor.assumeIsolated {
        MuseLinkController.shared.stopPairing()
        promise.resolve()
      }
    }.runOnQueue(.main)

    AsyncFunction("sendText") { (requestId: String, text: String, timeoutMs: Double, promise: Promise) in
      // `_ =` keeps the closure's result Void; the promise answers.
      _ = Task { @MainActor in
        let outcome: Any = await MuseLinkController.shared.send(requestId: requestId, text: text, timeoutMs: timeoutMs)
        promise.resolve(outcome)
      }
    }.runOnQueue(.main)
  }
}
