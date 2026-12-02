import Foundation
import Intents
import UniformTypeIdentifiers
import UserNotifications

final class NotificationService: UNNotificationServiceExtension, URLSessionTaskDelegate {
  private let lock = NSLock()
  private var handler: ((UNNotificationContent) -> Void)?
  private var fallback: UNNotificationContent?
  private var textBeforeMedia: (UNNotificationContent, ScopedNotificationPresentation.Binding)?
  private var work: Task<Void, Never>?

  override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
    let safe = UNMutableNotificationContent()
    safe.title = ScopedNotificationPresentation.genericTitle
    safe.body = ScopedNotificationPresentation.genericBody
    safe.userInfo = request.content.userInfo
    // An unmatched installation never inherits a different community's badge or thread.
    if ScopedNotificationPresentation.validated(safe.userInfo) != nil {
      safe.badge = request.content.badge
      safe.sound = request.content.sound
      safe.interruptionLevel = request.content.interruptionLevel
    }
    lock.lock()
    fallback = safe
    textBeforeMedia = nil
    handler = contentHandler
    lock.unlock()
    work = Task { [weak self] in await self?.present(safe) }
  }

  override func serviceExtensionTimeWillExpire() {
    work?.cancel()
    lock.lock()
    let available = textBeforeMedia
    lock.unlock()
    finish(available?.0, binding: available?.1)
  }

  private func finish(_ rich: UNNotificationContent?, binding: ScopedNotificationPresentation.Binding?) {
    lock.lock()
    let callback = handler
    handler = nil
    textBeforeMedia = nil
    var result = binding != nil && ScopedNotificationPresentation.binding() == binding ? rich ?? fallback : fallback
    if let safe = fallback, ScopedNotificationPresentation.validated(safe.userInfo) == nil,
      let redacted = safe.mutableCopy() as? UNMutableNotificationContent {
      redacted.badge = nil
      redacted.sound = nil
      redacted.interruptionLevel = .passive
      result = redacted
    }
    lock.unlock()
    if let callback, let result { callback(result) }
  }

  private func retainTextBeforeMedia(_ content: UNNotificationContent, binding: ScopedNotificationPresentation.Binding) {
    lock.lock()
    defer { lock.unlock() }
    if handler != nil, let snapshot = content.copy() as? UNNotificationContent {
      textBeforeMedia = (snapshot, binding)
    }
  }

  private func present(_ safe: UNMutableNotificationContent) async {
    guard let (binding, transport, envelope) = ScopedNotificationPresentation.validated(safe.userInfo),
      let content = safe.mutableCopy() as? UNMutableNotificationContent,
      let created = envelope["expiresAt"] as? String, let expiry = Self.date(created), expiry > Date(),
      let category = envelope["category"] as? String,
      let text = envelope["content"] as? [String: Any],
      let groupKey = envelope["groupKey"] as? String, groupKey.range(of: "^[a-z0-9_:-]{1,160}$", options: .regularExpression) != nil else {
      finish(nil, binding: nil); return
    }
    let mode = ScopedNotificationPresentation.effectiveMode(binding.previewMode, envelope["privacy"])
    guard mode != "private" else { finish(nil, binding: nil); return }
    let actor = envelope["actor"] as? [String: Any]
    let actorID = actor?["id"] as? String
    let name = (actor?["label"] as? String).map { String($0.prefix(80)) }
    let richActions = transport["richActions"] as? [String] ?? []
    let message = ["dm", "general_chat", "mentions_replies"].contains(category)
    let replyable = message && ["dm_message", "group_message", "mention", "reply"].contains(envelope["type"] as? String ?? "")
    let markRead = binding.quickActionsEnabled && richActions.contains("mark_read")
    let reply = markRead && replyable && mode == "full" && richActions.contains("reply")
    let showMedia = mode == "full" && binding.mediaEnabled
    content.title = mode == "full" ? String((text["title"] as? String ?? name ?? safe.title).prefix(160)) : name ?? safe.title
    content.body = mode == "full" ? String((text["body"] as? String ?? safe.body).prefix(512)) : safe.body
    content.subtitle = mode != "full" || category == "dm" ? "" : String((text["eyebrow"] as? String ?? "").prefix(64))
    let thread = binding.projectRef + ":" + binding.userId.uuidString + ":" + groupKey
    content.threadIdentifier = thread
    content.categoryIdentifier = reply ? "shadowchat_scoped_reply_read_v1" : markRead ? "shadowchat_scoped_read_v1" : "shadowchat_scoped_view_v1"
    content.userInfo["shadochatPresentation"] = ["previewMode":mode, "mediaEnabled":showMedia, "quickActionsEnabled":markRead]
    retainTextBeforeMedia(content, binding: binding)
    let avatar = showMedia && actorID != nil ? ScopedNotificationPresentation.assetURL(actor?["avatarUrl"], binding: binding, actorId: actorID) : nil
    let media = showMedia ? ScopedNotificationPresentation.assetURL((envelope["media"] as? [String: Any])?["thumbnailUrl"], binding: binding) : nil
    if Task.isCancelled || ScopedNotificationPresentation.binding() != binding { finish(nil, binding: nil); return }
    async let avatarFile = download(avatar, limit: 1_500_000)
    async let mediaFile = download(media, limit: 4_000_000)
    let (profile, preview) = await (avatarFile, mediaFile)
    var attachedFiles = Set<URL>()
    defer {
      // The system may finish importing attachments after the callback returns.
      // Leave handed-off files available; prune any unclaimed files on a later delivery.
      for file in [profile, preview].compactMap({ $0 }) where !attachedFiles.contains(file) {
        try? FileManager.default.removeItem(at: file)
      }
    }
    guard !Task.isCancelled, ScopedNotificationPresentation.binding() == binding else { finish(nil, binding: nil); return }
    if let preview, let attachment = try? UNNotificationAttachment(identifier: "shadowchat-media", url: preview) {
      attachedFiles.insert(preview)
      content.attachments = [attachment]
    }
    let profileImage = profile.flatMap { try? Data(contentsOf: $0) }.map { INImage(imageData: $0) }
    if let profile, let attachment = try? UNNotificationAttachment(identifier: "shadowchat-actor", url: profile, options: [UNNotificationAttachmentOptionsThumbnailHiddenKey: true]) {
      attachedFiles.insert(profile)
      content.attachments.append(attachment)
    }
    guard message, let actorID, let name, !name.isEmpty,
      let uuid = UUID(uuidString: actorID), uuid != binding.userId else { finish(content, binding: binding); return }
    let sender = INPerson(personHandle: INPersonHandle(value: binding.projectRef + ":" + actorID, type: .unknown), nameComponents:nil, displayName:name, image:profileImage, contactIdentifier:nil, customIdentifier:binding.projectRef + ":" + actorID, isMe:false, suggestionType:.none)
    let group = mode != "full" || category == "dm" ? nil : INSpeakableString(spokenPhrase: "General Chat")
    let intent = INSendMessageIntent(recipients:nil, outgoingMessageType:.outgoingMessageText, content:content.body, speakableGroupName:group, conversationIdentifier:thread, serviceName:"ShadoChat", sender:sender, attachments:nil)
    let interaction = INInteraction(intent:intent, response:nil)
    interaction.direction = .incoming
    interaction.groupIdentifier = binding.projectRef + ":" + binding.userId.uuidString
    // Publish the sanitized content even when Contacts, Focus or Siri cannot donate.
    guard !Task.isCancelled, ScopedNotificationPresentation.binding() == binding else { finish(nil, binding:nil); return }
    interaction.donate(completion:nil)
    guard let updated = try? content.updating(from:intent),
          let result = updated.mutableCopy() as? UNMutableNotificationContent else { finish(content, binding:binding); return }
    // Keep the communication intent's sender identity and system portrait,
    // but retain the preview already filtered by the device and server.
    result.title = content.title
    result.subtitle = content.subtitle
    result.body = content.body
    result.sound = content.sound
    result.categoryIdentifier = content.categoryIdentifier
    result.attachments = content.attachments
    result.userInfo = content.userInfo
    result.threadIdentifier = thread
    finish(result, binding:binding)
  }

  private static func date(_ value: String) -> Date? {
    let parser = ISO8601DateFormatter()
    parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return parser.date(from:value) ?? ISO8601DateFormatter().date(from:value)
  }

  private func download(_ url: URL?, limit: Int) async -> URL? {
    guard let url else { return nil }
    let config = URLSessionConfiguration.ephemeral
    config.httpShouldSetCookies = false
    config.timeoutIntervalForRequest = 4
    config.timeoutIntervalForResource = 6
    let session = URLSession(configuration: config, delegate:self, delegateQueue:nil)
    defer { session.invalidateAndCancel() }
    do {
      let (bytes, result) = try await session.bytes(from:url)
      guard let response = result as? HTTPURLResponse, response.statusCode == 200, response.url == url,
        response.expectedContentLength <= limit, let mime = response.mimeType?.lowercased(),
        ["image/jpeg","image/png","image/webp","image/gif","image/heic","image/heif"].contains(mime),
        let ext = UTType(mimeType:mime)?.preferredFilenameExtension else { return nil }
      var data = Data()
      for try await byte in bytes {
        if Task.isCancelled || data.count >= limit { return nil }
        data.append(byte)
      }
      guard !data.isEmpty else { return nil }
      let directory = FileManager.default.temporaryDirectory.appendingPathComponent("shadochat-notification-assets-v1", isDirectory: true)
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: [.contentModificationDateKey])) ?? []
      for old in files {
        if let modified = try? old.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate,
           modified.timeIntervalSinceNow < -3600 { try? FileManager.default.removeItem(at: old) }
      }
      let file = directory.appendingPathComponent(UUID().uuidString).appendingPathExtension(ext)
      try data.write(to:file, options:.atomic)
      return file
    } catch { return nil }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    completionHandler(nil)
  }
}
