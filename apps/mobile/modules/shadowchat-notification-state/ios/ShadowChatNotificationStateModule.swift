import ExpoModulesCore
import Foundation
import Intents
import UserNotifications

// No access tokens, enrollment proofs, message text or media are accepted.
public final class ShadowChatNotificationStateModule: Module {
  static let group = "group.com.shadowchat.mobile.notifications"
  static let fileName = "presentation-v1.json"
  private var lifecycleObserver: NSObjectProtocol?
  public func definition() -> ModuleDefinition {
    Name("ShadowChatNotificationState")
    Events("onForegroundPresentationChange")
    Function("presentationLifecycle") { ForegroundPresentationEvidence.shared.lifecycle() }
    AsyncFunction("presentationDisposition") { (project: String, user: String, installation: String, event: String) async -> String in
      await ForegroundPresentationEvidence.shared.disposition(project: project, userId: user, installationKey: installation, eventId: event)
    }
    OnStartObserving {
      self.lifecycleObserver = NotificationCenter.default.addObserver(forName: ForegroundPresentationEvidence.changed, object: nil, queue: .main) { [weak self] _ in
        self?.sendEvent("onForegroundPresentationChange", ForegroundPresentationEvidence.shared.lifecycle())
      }
    }
    OnStopObserving {
      if let observer = self.lifecycleObserver { NotificationCenter.default.removeObserver(observer) }
      self.lifecycleObserver = nil
    }
    Function("available") {
      FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Self.group) != nil
    }
    Function("replace") { (json: String?) throws in
      guard let base = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Self.group) else {
        throw NSError(domain: "ShadoChatNotificationState", code: 1)
      }
      let file = base.appendingPathComponent(Self.fileName)
      let previous = ScopedNotificationPresentation.binding()
      func clearSuggestions() {
        if let old = previous { INInteraction.delete(with: old.projectRef + ":" + old.userId.uuidString, completion: nil) }
      }
      guard let json else {
        clearSuggestions()
        if FileManager.default.fileExists(atPath: file.path) { try FileManager.default.removeItem(at: file) }
        ForegroundPresentationEvidence.shared.invalidate()
        return
      }
      struct Scope: Codable {
        let version: Int
        let projectRef: String
        let userId: UUID
        let installationKey: UUID
        let previewMode: String
        let mediaEnabled: Bool
        let quickActionsEnabled: Bool
      }
      let scope = try JSONDecoder().decode(Scope.self, from: Data(json.utf8))
      guard scope.version == 1, scope.projectRef.range(of: "^[a-z0-9]{20}$", options: .regularExpression) != nil,
        ["full", "sender_only", "private"].contains(scope.previewMode) else {
        throw NSError(domain: "ShadoChatNotificationState", code: 2)
      }
      if let old = previous, old.projectRef != scope.projectRef || old.userId != scope.userId ||
          (old.previewMode == "full" && scope.previewMode != "full") || (old.previewMode != "private" && scope.previewMode == "private") || (old.mediaEnabled && !scope.mediaEnabled) {
        clearSuggestions()
      }
      // Decode/reencode to whitelist fields and change the whole binding atomically.
      try JSONEncoder().encode(scope).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
      if previous != ScopedNotificationPresentation.binding() { ForegroundPresentationEvidence.shared.invalidate() }
    }
  }
}
