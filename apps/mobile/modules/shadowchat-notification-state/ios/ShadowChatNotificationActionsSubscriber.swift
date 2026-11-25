import ExpoModulesCore
import ExpoNotifications
import Foundation
import Security
import UIKit
import UserNotifications

// Runs in the *host* process so the service/content extensions never receive the installation proof.
public final class ShadowChatNotificationActionsSubscriber: ExpoAppDelegateSubscriber, NotificationDelegate {
  private let queue = DispatchQueue(label: "com.shadowchat.notifications.mark-read")
  private let key = "shadochat.pending-notification-marks.v1"
  private var inFlight = false
  private var lifecycleObservers: [NSObjectProtocol] = []
  public func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    let manager = NotificationCenterManager.shared
    if Bundle.main.object(forInfoDictionaryKey: "ShadoChatNotificationProjects") != nil,
       FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: ScopedNotificationPresentation.group) != nil {
      // The streamlined iOS edition receives APNs through Expo; Notifee only
      // creates local notifications on Android. If Notifee initialized first,
      // Expo otherwise refuses to install its APNs delegate. If it installs
      // afterwards, Notifee forwards non-Notifee notifications to this manager.
      UNUserNotificationCenter.current().delegate = manager
    }
    manager.addDelegate(self)
    // UIKit posts these application-wide notifications for scene-backed apps too.
    for (name, active) in [(UIApplication.didBecomeActiveNotification, true), (UIApplication.willResignActiveNotification, false), (UIApplication.didEnterBackgroundNotification, false)] {
      lifecycleObservers.append(NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { _ in
        ForegroundPresentationEvidence.shared.update(active: active)
      })
    }
    ForegroundPresentationEvidence.shared.update(active: application.applicationState == .active)
    return true
  }
  public func applicationDidBecomeActive(_ application: UIApplication) {
    ForegroundPresentationEvidence.shared.update(active: true)
    queue.async { self.flush() }
  }
  public func applicationWillResignActive(_ application: UIApplication) {
    ForegroundPresentationEvidence.shared.update(active: false)
  }
  public func applicationDidEnterBackground(_ application: UIApplication) {
    ForegroundPresentationEvidence.shared.update(active: false)
  }

  public func willPresent(_ notification: UNNotification, completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) -> Bool {
    guard Bundle.main.object(forInfoDictionaryKey: "ShadoChatNotificationProjects") != nil,
      FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: ScopedNotificationPresentation.group) != nil,
      ForegroundPresentationEvidence.shared.isScoped(notification) else { return false }
    // This native delegate owns the completion even before the JS handler/WebView exists.
    completionHandler([])
    ForegroundPresentationEvidence.shared.record(notification, state: "suppressed")
    return true
  }

  public func didReceive(_ response: UNNotificationResponse, completionHandler: @escaping () -> Void) -> Bool {
    ForegroundPresentationEvidence.shared.record(response.notification, state: "system")
    guard response.actionIdentifier == "mark_read",
      let (binding, data, envelope) = ScopedNotificationPresentation.validated(response.notification.request.content.userInfo),
      binding.quickActionsEnabled, ScopedNotificationPresentation.effectiveMode(binding.previewMode,envelope["privacy"]) != "private",
      let actions = data["richActions"] as? [String], actions.contains("mark_read"),
      let id = envelope["eventId"] as? String, UUID(uuidString:id) != nil else { return false }
    queue.async {
      var pending = UserDefaults.standard.stringArray(forKey:self.key) ?? []
      let item = [binding.projectRef,binding.userId.uuidString,binding.installationKey.uuidString,id].joined(separator:"|")
      if !pending.contains(item) { pending.append(item) }
      UserDefaults.standard.set(Array(pending.suffix(32)),forKey:self.key)
      self.flush()
    }
    // Expo owns the system completion handler; returning true only claims our action.
    return true
  }

  private func stored(_ key:String) -> String? {
    let encoded=Data(key.utf8)
    let query:[String:Any] = [kSecClass as String:kSecClassGenericPassword, kSecAttrService as String:"app:no-auth",
      kSecAttrAccount as String:encoded,kSecAttrGeneric as String:encoded,kSecReturnData as String:true,kSecMatchLimit as String:kSecMatchLimitOne]
    var result:CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary,&result)==errSecSuccess, let data=result as? Data else {return nil}
    return String(data:data,encoding:.utf8)
  }

  private func flush() {
    guard !inFlight, let list=UserDefaults.standard.stringArray(forKey:key), let item=list.first else {return}
    let parts=item.components(separatedBy:"|")
    guard parts.count==4, let binding=ScopedNotificationPresentation.binding(),
      binding.projectRef==parts[0],binding.userId.uuidString==parts[1],binding.installationKey.uuidString==parts[2],
      binding.quickActionsEnabled,binding.previewMode != "private" else { remove(item); flush(); return }
    let prefix="shadowchat-community-v1." + binding.projectRef
    guard let publicKeys=Bundle.main.object(forInfoDictionaryKey:"ShadoChatNotificationProjects") as? [String:String],
      let apiKey=publicKeys[binding.projectRef], let url=URL(string:"https://" + binding.projectRef + ".supabase.co/rest/v1/rpc/mark_notification_read_by_credential_v2"),
      let json=stored(prefix + ".credential"), let identity=ScopedNotificationPresentation.dictionary(json),
      stored(prefix + ".opt-out") != "true", stored(prefix + ".credential.pending-enrollment") == nil,
      UUID(uuidString:identity["userId"] as? String ?? "")==binding.userId,
      UUID(uuidString:identity["installationKey"] as? String ?? "")==binding.installationKey,
      let credential=identity["credential"] as? String, credential.range(of:"^[0-9a-fA-F]{64}$",options:.regularExpression) != nil else {return}
    var request=URLRequest(url:url,timeoutInterval:8)
    request.httpMethod="POST"
    request.setValue(apiKey,forHTTPHeaderField:"apikey")
    if !apiKey.hasPrefix("sb_publishable_") { request.setValue("Bearer " + apiKey,forHTTPHeaderField:"Authorization") }
    request.setValue("application/json",forHTTPHeaderField:"Content-Type")
    request.httpBody=try? JSONSerialization.data(withJSONObject:["target_installation_key":binding.installationKey.uuidString,"target_credential":credential,"target_event_id":parts[3]])
    inFlight=true
    DispatchQueue.main.async {
      let taskID=UIApplication.shared.beginBackgroundTask(withName:"Mark notification read", expirationHandler:nil)
      URLSession.shared.dataTask(with:request) { data,response,_ in
        self.queue.async {
          self.inFlight=false
          if let response=response as? HTTPURLResponse, (200..<300).contains(response.statusCode), let data,
            let ack=String(data:data,encoding:.utf8)?.trimmingCharacters(in:.whitespacesAndNewlines), ["true","false"].contains(ack) {
            // false is terminal for a revoked, disabled or no-longer-visible event.
            self.remove(item)
            self.flush()
          }
          DispatchQueue.main.async { if taskID != .invalid { UIApplication.shared.endBackgroundTask(taskID) } }
        }
      }.resume()
    }
  }
  private func remove(_ item:String) {
    UserDefaults.standard.set((UserDefaults.standard.stringArray(forKey:key) ?? []).filter{$0 != item},forKey:key)
  }
}
