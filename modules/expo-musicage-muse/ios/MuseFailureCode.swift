import CryptoKit
import Foundation

/// The codes JS knows: MUSE_ERROR_CODES in src/types.ts, all of them and no others.
enum MuseFailureCode: String {
    case noToken = "no_token"
    case notPaired = "not_paired"
    case unauthorized = "unauthorized"
    case bluetoothDenied = "bluetooth_denied"
    case bluetoothOff = "bluetooth_off"
    case pairingFailed = "pairing_failed"
    case network = "network"
    case timeout = "timeout"
    case busy = "busy"
    case tooLong = "too_long"
    case server = "server"
    case unknown = "unknown"

    /// What a failed `MuseChat.send` comes down to. Nothing of the error itself reaches JS.
    init(_ error: Error) {
        switch error {
        case MuseError.credentials, MuseError.rejected(401), MuseError.rejected(403):
            self = .unauthorized
        case is MuseError, is CryptoKitError, is DecodingError:
            self = .server
        case is CancellationError:
            // The app closed the connection (background, Muse turned off).
            self = .network
        case let error as URLError where error.code == .timedOut:
            self = .timeout
        default:
            let domain = (error as NSError).domain
            self = domain == NSURLErrorDomain || domain == NSPOSIXErrorDomain ? .network : .unknown
        }
    }
}
