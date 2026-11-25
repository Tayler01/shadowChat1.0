import Foundation
import UserNotifications

enum ScopedNotificationPresentation {
  static let genericTitle = "ShadoChat"
  static let genericBody = "Open ShadoChat to view your update."
  static let group = "group.com.shadowchat.mobile.notifications"
  struct Binding: Codable, Equatable {
    let version: Int
    let projectRef: String
    let userId: UUID
    let installationKey: UUID
    let previewMode: String
    let mediaEnabled: Bool
    let quickActionsEnabled: Bool
  }
  static func binding() -> Binding? {
    guard let base = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group),
      let raw = try? Data(contentsOf: base.appendingPathComponent("presentation-v1.json")),
      let current = try? JSONDecoder().decode(Binding.self, from: raw), current.version == 1,
      ["full", "sender_only", "private"].contains(current.previewMode) else { return nil }
    return current
  }
  static func dictionary(_ raw: Any?) -> [String: Any]? {
    if let object = raw as? [String: Any] { return object }
    guard let json = raw as? String, json.utf8.count <= 32768,
          let data = json.data(using: .utf8) else { return nil }
    return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
  }
  static func transport(_ info: [AnyHashable: Any]) -> [String: Any]? {
    guard let outer = info as? [String: Any] else { return nil }
    if outer["envelopeV2"] != nil { return outer }
    return dictionary(outer["body"]) ?? dictionary(outer["data"]) ?? dictionary(outer["dataString"])
  }
  static func validated(_ info: [AnyHashable: Any]) -> (Binding, [String: Any], [String: Any])? {
    guard let local = binding(), let data = transport(info), data["richNotificationVersion"] as? Int == 1,
          let scope = dictionary(data["communityScope"]), scope["version"] as? Int == 1,
          scope["projectRef"] as? String == local.projectRef,
          UUID(uuidString: scope["userId"] as? String ?? "") == local.userId,
          UUID(uuidString: scope["installationKey"] as? String ?? "") == local.installationKey,
          let envelope = dictionary(data["envelopeV2"]), envelope["schemaVersion"] as? Int == 2,
          UUID(uuidString: envelope["eventId"] as? String ?? "") != nil else { return nil }
    return (local, data, envelope)
  }
  static func effectiveMode(_ local: String, _ wire: Any?) -> String {
    guard let wire = wire as? String, ["full", "sender_only"].contains(local),
          ["full", "sender_only"].contains(wire) else { return "private" }
    return local == "full" && wire == "full" ? "full" : "sender_only"
  }
  static func canExpand(_ notification: UNNotification) -> Bool {
    let content = notification.request.content
    guard let (local, _, envelope) = validated(content.userInfo),
      let shown = dictionary(content.userInfo["shadochatPresentation"]),
      let mode = shown["previewMode"] as? String, mode != "private",
      mode == effectiveMode(local.previewMode, envelope["privacy"]),
      shown["mediaEnabled"] as? Bool != true || local.mediaEnabled,
      shown["quickActionsEnabled"] as? Bool != true || local.quickActionsEnabled else { return false }
    return true
  }
  static func assetURL(_ raw: Any?, binding: Binding, actorId: String? = nil) -> URL? {
    guard let raw = raw as? String, raw.count <= 2048, let c = URLComponents(string: raw),
      c.scheme == "https", c.host == binding.projectRef + ".supabase.co", c.port == nil,
      c.user == nil, c.password == nil, c.fragment == nil, let url = c.url else { return nil }
    let parts = c.path.split(separator: "/").map(String.init)
    guard parts.count >= 6, parts[0] == "storage", parts[1] == "v1",
      !parts.contains("."), !parts.contains("..") else { return nil }
    let resource = parts[2] == "object" ? 3 : (parts[2] == "render" && parts[3] == "image" ? 4 : 0)
    guard resource > 0, parts.count > resource + 2 else { return nil }
    if let actorId {
      guard parts[resource] == "public", parts[resource + 1] == "avatars",
            parts[resource + 2].caseInsensitiveCompare(actorId) == .orderedSame,
            (c.queryItems ?? []).allSatisfy({ ["width","height","resize","quality","format"].contains($0.name) }) else { return nil }
    } else {
      guard parts[resource] == "sign", parts[resource + 1] == "shadow-pin", c.queryItems?.contains(where:{ $0.name == "token" && !($0.value ?? "").isEmpty }) == true else { return nil }
    }
    return url
  }
}
