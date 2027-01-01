import Foundation

struct MuseChatSession {
    let defaults: UserDefaults

    func chatID(for nodeID: String) -> String {
        let key = "muse.chatID.\(nodeID)"
        if let saved = defaults.string(forKey: key), UUID(uuidString: saved) != nil {
            return saved
        }
        let chatID = UUID().uuidString.lowercased()
        defaults.set(chatID, forKey: key)
        return chatID
    }

    func reset(for nodeID: String) {
        defaults.removeObject(forKey: "muse.chatID.\(nodeID)")
    }
}
