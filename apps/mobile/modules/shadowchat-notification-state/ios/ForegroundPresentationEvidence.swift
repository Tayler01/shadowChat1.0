import Foundation
import UIKit
import UserNotifications

/// A received push alone is not proof that its system alert was hidden. Only
/// the willPresent delegate that completed with [] records a transfer.
final class ForegroundPresentationEvidence {
  static let shared = ForegroundPresentationEvidence()
  static let changed = Notification.Name("ShadoChatForegroundPresentationDidChange")
  private let lock = NSLock()
  private let storageKey = "shadochat.notification-presentation-evidence.v1"
  private var active = false
  private var generation = 0
  private var activeSince: Double = 0
  private var firstSuppressedWhileOpening: Double?

  private struct Observation: Codable {
    let key: String
    let state: String
    let timestamp: Double
  }
  private var records: [Observation]
  private init() {
    let stored = UserDefaults.standard.data(forKey: storageKey) ?? Data()
    records = (try? JSONDecoder().decode([Observation].self, from: stored)) ?? []
  }
  private static func key(_ project: String, _ user: UUID, _ install: UUID, _ event: UUID) -> String {
    [project, user.uuidString, install.uuidString, event.uuidString].joined(separator: "|")
  }
  private func keys(for notification: UNNotification) -> [String] {
    guard let data = ScopedNotificationPresentation.transport(notification.request.content.userInfo),
      let scope = ScopedNotificationPresentation.dictionary(data["communityScope"]),
      scope["version"] as? Int == 1,
      let project = scope["projectRef"] as? String, project.range(of: "^[a-z0-9]{20}$", options: .regularExpression) != nil,
      let user = UUID(uuidString: scope["userId"] as? String ?? ""),
      let install = UUID(uuidString: scope["installationKey"] as? String ?? ""),
      let envelope = ScopedNotificationPresentation.dictionary(data["envelopeV2"]),
      envelope["schemaVersion"] as? Int == 2,
      let id = UUID(uuidString: envelope["eventId"] as? String ?? ""),
      let rawIDs = envelope["eventIds"] as? [String], rawIDs.count <= 32 else { return [] }
    let ids = rawIDs.compactMap(UUID.init(uuidString:))
    guard ids.count == rawIDs.count, ids.contains(id) else { return [] }
    return ids.map { Self.key(project, user, install, $0) }
  }
  func isScoped(_ notification: UNNotification) -> Bool { !keys(for: notification).isEmpty }
  func update(active next: Bool) {
    lock.lock()
    guard active != next else { lock.unlock(); return }
    active = next
    generation += 1
    activeSince = next ? (firstSuppressedWhileOpening ?? Date().timeIntervalSince1970 * 1000) : 0
    firstSuppressedWhileOpening = nil
    lock.unlock()
    NotificationCenter.default.post(name: Self.changed, object: nil)
  }
  func invalidate() {
    lock.lock()
    generation += 1
    lock.unlock()
    NotificationCenter.default.post(name: Self.changed, object: nil)
  }
  func lifecycle() -> [String: Any] {
    lock.lock(); defer { lock.unlock() }
    return ["active": active, "generation": generation, "activeSince": activeSince]
  }

  @discardableResult
  func record(_ notification: UNNotification, state: String) -> Bool {
    let ids = Set(keys(for: notification))
    guard !ids.isEmpty else { return false }
    let now = Date().timeIntervalSince1970
    lock.lock()
    if !active && state == "suppressed" && firstSuppressedWhileOpening == nil { firstSuppressedWhileOpening = now * 1000 }
    records.removeAll { now - $0.timestamp > 86400 }
    for id in ids {
      // A real interaction or a delivered copy wins over a duplicate arriving while active.
      if records.contains(where: { $0.key == id && $0.state == "system" }) { continue }
      records.removeAll { $0.key == id }
      records.append(Observation(key: id, state: state, timestamp: now))
    }
    records = Array(records.suffix(512))
    if let json = try? JSONEncoder().encode(records) { UserDefaults.standard.set(json, forKey: storageKey) }
    lock.unlock()
    if state == "suppressed" { NotificationCenter.default.post(name: Self.changed, object: nil) }
    return true
  }

  func disposition(project: String, userId: String, installationKey: String, eventId: String) async -> String {
    guard let user = UUID(uuidString: userId), let install = UUID(uuidString: installationKey),
      let event = UUID(uuidString: eventId) else { return "unavailable" }
    let key = Self.key(project, user, install, event)
    let delivered = await UNUserNotificationCenter.current().deliveredNotifications()
    if let shown = delivered.first(where: { keys(for: $0).contains(key) }) { record(shown, state: "system") }
    return observedState(for: key)
  }
  private func observedState(for key: String) -> String {
    lock.lock(); defer { lock.unlock() }
    return records.last(where: { $0.key == key && Date().timeIntervalSince1970 - $0.timestamp < 86400 })?.state ?? "unknown"
  }
}
