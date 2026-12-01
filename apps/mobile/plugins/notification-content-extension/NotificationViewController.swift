import ImageIO
import UIKit
import UniformTypeIdentifiers
import UserNotifications
import UserNotificationsUI

/// Expanded (long-press) presentation for ShadoChat notifications.
///
/// This view draws only what the system already holds for the notification:
/// the final title, subtitle and body of `UNNotificationContent`, plus an image
/// the service extension attached locally. It never reads the raw payload,
/// never touches the network and never draws action buttons; iOS owns the
/// compact banner, the header and the category actions (View, Mark Read, Reply).
///
/// Each delivery is checked with `ScopedNotificationPresentation.canExpand`.
/// When that is false the view shows generic copy and no image.
public final class NotificationViewController: UIViewController, UNNotificationContentExtension {
  // Identifiers set by the notification service extension.
  private static let mediaAttachmentIdentifier = "shadowchat-media"
  private static let actorAttachmentIdentifier = "shadowchat-actor"

  private static let maximumAttachmentBytes = 12_000_000
  private static let maximumSourceDimension = 16_384
  private static let maximumSourcePixels = 64_000_000
  private static let maximumMediaPixelSize: CGFloat = 1_600
  private static let portraitPointSize: CGFloat = 40
  private static let maximumTitleCharacters = 160
  private static let maximumSubtitleCharacters = 120
  private static let maximumBodyCharacters = 600
  private static let allowedImageTypes: [UTType] = [.jpeg, .png, .heic, .heif, .gif, .webP]

  /// Warm gold on dark, deep bronze on light; plain label colour when the
  /// person has asked for increased contrast. Used for the subtitle only.
  private static let accentColor = UIColor { traits in
    if traits.accessibilityContrast == .high { return .label }
    return traits.userInterfaceStyle == .dark
      ? UIColor(red: 0.945, green: 0.827, blue: 0.541, alpha: 1)
      : UIColor(red: 0.42, green: 0.30, blue: 0.04, alpha: 1)
  }

  private let contentStack = UIStackView()
  private let headerStack = UIStackView()
  private let textStack = UIStackView()
  private let portraitView = UIImageView()
  private let titleLabel = UILabel()
  private let subtitleLabel = UILabel()
  private let bodyLabel = UILabel()
  private let mediaView = UIImageView()
  private var mediaAspectConstraint: NSLayoutConstraint?
  private var renderGeneration = 0
  private var displayedNotification: UNNotification?

  // MARK: - View lifecycle

  public override func loadView() {
    let root = UIView()
    // Match semantic label colours even while the extension host is transitioning.
    root.backgroundColor = .systemBackground
    root.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 12, leading: 16, bottom: 14, trailing: 16)
    view = root
  }

  public override func viewDidLoad() {
    super.viewDidLoad()
    configureViews()
    applyLayoutForContentSize()
    // The host can show and size this view before delivering didReceive.
    // Its default content is hidden, so provide a readable first frame.
    renderGeneric()
  }

  public override func viewWillAppear(_ animated: Bool) {
    super.viewWillAppear(animated)
    if let displayedNotification, !ScopedNotificationPresentation.canExpand(displayedNotification) {
      renderGeneration += 1
      self.displayedNotification = nil
      renderGeneric()
    }
  }

  public override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    renderGeneration += 1
    displayedNotification = nil
    renderGeneric()
  }

  public override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    updatePreferredContentSize()
  }

  public override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
    super.traitCollectionDidChange(previousTraitCollection)
    if previousTraitCollection?.preferredContentSizeCategory != traitCollection.preferredContentSizeCategory {
      applyLayoutForContentSize()
    }
    applyDynamicLayerColors()
    view.setNeedsLayout()
  }

  // MARK: - UNNotificationContentExtension

  public func didReceive(_ notification: UNNotification) {
    loadViewIfNeeded()
    renderGeneration += 1
    let generation = renderGeneration
    displayedNotification = nil

    guard ScopedNotificationPresentation.canExpand(notification) else {
      renderGeneric()
      return
    }

    let content = notification.request.content
    let title = Self.displayText(content.title, limit: Self.maximumTitleCharacters)
    let subtitle = Self.displayText(content.subtitle, limit: Self.maximumSubtitleCharacters)
    let body = Self.displayText(content.body, limit: Self.maximumBodyCharacters)
    guard title != nil || subtitle != nil || body != nil else {
      renderGeneric()
      return
    }

    displayedNotification = notification
    render(title: title, subtitle: subtitle, body: body)

    let media = content.attachments.first { $0.identifier == Self.mediaAttachmentIdentifier }
    let actor = content.attachments.first { $0.identifier == Self.actorAttachmentIdentifier }
    guard media != nil || actor != nil else { return }

    let scale = max(1, view.window?.screen.scale ?? traitCollection.displayScale)
    let mediaPixels = min(Self.maximumMediaPixelSize, ceil(max(view.bounds.width, 320) * scale))
    let portraitPixels = ceil(Self.portraitPointSize * scale)

    DispatchQueue.global(qos: .userInitiated).async { [weak self] in
      let mediaImage = media.flatMap { Self.downsampledImage(from: $0, maximumPixelSize: mediaPixels) }
      let portraitImage = media == nil
        ? actor.flatMap { Self.downsampledImage(from: $0, maximumPixelSize: portraitPixels) }
        : nil
      DispatchQueue.main.async {
        guard let self, self.renderGeneration == generation else { return }
        guard ScopedNotificationPresentation.canExpand(notification) else {
          self.displayedNotification = nil
          self.renderGeneric()
          return
        }
        self.show(media: mediaImage, portrait: portraitImage)
      }
    }
  }

  // MARK: - Rendering

  private func configureViews() {
    titleLabel.font = UIFont.preferredFont(forTextStyle: .headline)
    titleLabel.textColor = .label
    titleLabel.accessibilityTraits = .header

    subtitleLabel.font = UIFontMetrics(forTextStyle: .footnote)
      .scaledFont(for: UIFont.systemFont(ofSize: 13, weight: .semibold))
    subtitleLabel.textColor = Self.accentColor

    bodyLabel.font = UIFont.preferredFont(forTextStyle: .body)
    bodyLabel.textColor = .label

    for label in [titleLabel, subtitleLabel, bodyLabel] {
      label.numberOfLines = 0
      label.adjustsFontForContentSizeCategory = true
      label.lineBreakMode = .byWordWrapping
      label.setContentCompressionResistancePriority(.required, for: .vertical)
      label.isHidden = true
    }

    portraitView.contentMode = .scaleAspectFill
    portraitView.clipsToBounds = true
    portraitView.layer.cornerRadius = Self.portraitPointSize / 2
    portraitView.layer.borderWidth = 1 / max(1, traitCollection.displayScale)
    portraitView.backgroundColor = .secondarySystemFill
    portraitView.isAccessibilityElement = false
    portraitView.isHidden = true
    portraitView.setContentHuggingPriority(.required, for: .horizontal)

    mediaView.contentMode = .scaleAspectFill
    mediaView.clipsToBounds = true
    mediaView.layer.cornerRadius = 12
    mediaView.layer.cornerCurve = .continuous
    mediaView.layer.borderWidth = 1 / max(1, traitCollection.displayScale)
    mediaView.backgroundColor = .secondarySystemFill
    mediaView.isAccessibilityElement = true
    mediaView.accessibilityTraits = .image
    mediaView.accessibilityLabel = NSLocalizedString(
      "notification.expanded.image",
      value: "Attached image",
      comment: "VoiceOver label for the image shown in an expanded notification"
    )
    mediaView.isHidden = true

    textStack.axis = .vertical
    textStack.alignment = .fill
    textStack.spacing = 2
    textStack.addArrangedSubview(titleLabel)
    textStack.addArrangedSubview(subtitleLabel)

    headerStack.axis = .horizontal
    headerStack.alignment = .center
    headerStack.spacing = 12
    headerStack.addArrangedSubview(portraitView)
    headerStack.addArrangedSubview(textStack)

    contentStack.axis = .vertical
    contentStack.alignment = .fill
    contentStack.spacing = 8
    contentStack.translatesAutoresizingMaskIntoConstraints = false
    contentStack.addArrangedSubview(headerStack)
    contentStack.addArrangedSubview(bodyLabel)
    contentStack.addArrangedSubview(mediaView)
    contentStack.setCustomSpacing(12, after: bodyLabel)
    view.addSubview(contentStack)

    let margins = view.layoutMarginsGuide
    NSLayoutConstraint.activate([
      contentStack.topAnchor.constraint(equalTo: margins.topAnchor),
      contentStack.leadingAnchor.constraint(equalTo: margins.leadingAnchor),
      contentStack.trailingAnchor.constraint(equalTo: margins.trailingAnchor),
      portraitView.widthAnchor.constraint(equalToConstant: Self.portraitPointSize),
      portraitView.heightAnchor.constraint(equalToConstant: Self.portraitPointSize),
    ])
    applyDynamicLayerColors()
  }

  /// At accessibility text sizes the portrait moves above the text so the
  /// sender's name keeps the full width.
  private func applyLayoutForContentSize() {
    let large = traitCollection.preferredContentSizeCategory.isAccessibilityCategory
    headerStack.axis = large ? .vertical : .horizontal
    headerStack.alignment = large ? .leading : .center
    headerStack.spacing = large ? 8 : 12
  }

  private func applyDynamicLayerColors() {
    let border = UIColor.separator.resolvedColor(with: traitCollection).cgColor
    portraitView.layer.borderColor = border
    mediaView.layer.borderColor = border
  }

  private func renderGeneric() {
    render(
      title: NSLocalizedString(
        "notification.expanded.generic.title",
        value: "New notification",
        comment: "Generic title when notification details cannot be shown"
      ),
      subtitle: nil,
      body: NSLocalizedString(
        "notification.expanded.generic.body",
        value: "Open the app to view it.",
        comment: "Generic body when notification details cannot be shown"
      )
    )
  }

  private func render(title: String?, subtitle: String?, body: String?) {
    apply(title, to: titleLabel)
    apply(subtitle, to: subtitleLabel)
    apply(body, to: bodyLabel)
    show(media: nil, portrait: nil)
  }

  private func apply(_ text: String?, to label: UILabel) {
    label.text = text
    label.isHidden = text == nil
  }

  private func show(media: UIImage?, portrait: UIImage?) {
    portraitView.image = portrait
    portraitView.isHidden = portrait == nil

    mediaAspectConstraint?.isActive = false
    mediaAspectConstraint = nil
    mediaView.image = media
    mediaView.isHidden = media == nil
    if let media, media.size.width > 0, media.size.height > 0 {
      // Very tall or very wide images are cropped to a readable card shape.
      let ratio = min(1.25, max(0.4, media.size.height / media.size.width))
      let aspect = mediaView.heightAnchor.constraint(equalTo: mediaView.widthAnchor, multiplier: ratio)
      aspect.priority = UILayoutPriority(999)
      aspect.isActive = true
      mediaAspectConstraint = aspect
    }

    headerStack.isHidden = titleLabel.isHidden && subtitleLabel.isHidden && portraitView.isHidden
    view.accessibilityElements = [titleLabel, subtitleLabel, bodyLabel, mediaView].filter { !$0.isHidden }
    view.setNeedsLayout()
    view.layoutIfNeeded()
    updatePreferredContentSize()
  }

  private func updatePreferredContentSize() {
    // The host can start at zero width or retain the last delivery's height.
    // Measure the content independently of those bounds and fit again once
    // the host supplies its real width.
    let width = view.bounds.width > 0 ? view.bounds.width : max(preferredContentSize.width, 320)
    let margins = view.layoutMargins
    let contentWidth = max(1, width - margins.left - margins.right)
    let fitting = contentStack.systemLayoutSizeFitting(
      CGSize(width: contentWidth, height: UIView.layoutFittingCompressedSize.height),
      withHorizontalFittingPriority: .required,
      verticalFittingPriority: .fittingSizeLevel
    )
    let height = max(72, ceil(fitting.height + margins.top + margins.bottom))
    guard height > 0, abs(preferredContentSize.height - height) > 0.5 || preferredContentSize.width != width else {
      return
    }
    preferredContentSize = CGSize(width: width, height: height)
  }

  // MARK: - Text and image safety

  /// Final notification text only: trimmed, control characters removed, bounded.
  private static func displayText(_ value: String, limit: Int) -> String? {
    let cleanedScalars = value.unicodeScalars.filter { scalar in
      scalar == "\n" || !CharacterSet.controlCharacters.contains(scalar)
    }
    let cleaned = String(String.UnicodeScalarView(cleanedScalars))
      .trimmingCharacters(in: .whitespacesAndNewlines)
    guard !cleaned.isEmpty else { return nil }
    guard cleaned.count > limit else { return cleaned }
    return String(cleaned.prefix(limit - 1)) + "…"
  }

  /// Decodes a local attachment at display size. The file is read inside its
  /// security scope, must be a regular image file of a known type and bounded
  /// size, and is never decoded at full resolution.
  private static func downsampledImage(
    from attachment: UNNotificationAttachment,
    maximumPixelSize: CGFloat
  ) -> UIImage? {
    let url = attachment.url
    guard url.isFileURL else { return nil }
    let scoped = url.startAccessingSecurityScopedResource()
    defer {
      if scoped { url.stopAccessingSecurityScopedResource() }
    }

    guard
      let values = try? url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]),
      values.isRegularFile == true,
      let fileSize = values.fileSize,
      fileSize > 0,
      fileSize <= maximumAttachmentBytes
    else {
      return nil
    }

    let sourceOptions = [kCGImageSourceShouldCache: false] as CFDictionary
    guard
      let source = CGImageSourceCreateWithURL(url as CFURL, sourceOptions),
      CGImageSourceGetCount(source) > 0,
      let typeIdentifier = CGImageSourceGetType(source) as String?,
      let type = UTType(typeIdentifier),
      allowedImageTypes.contains(where: { type.conforms(to: $0) }),
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, sourceOptions) as? [CFString: Any],
      let width = (properties[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue,
      let height = (properties[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue,
      width > 0,
      height > 0,
      width <= maximumSourceDimension,
      height <= maximumSourceDimension,
      width * height <= maximumSourcePixels
    else {
      return nil
    }

    let thumbnailOptions: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: max(1, Int(maximumPixelSize)),
    ]
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbnailOptions as CFDictionary) else {
      return nil
    }
    return UIImage(cgImage: image)
  }
}
