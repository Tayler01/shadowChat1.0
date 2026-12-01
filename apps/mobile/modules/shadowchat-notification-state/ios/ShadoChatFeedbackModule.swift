import ExpoModulesCore
import UIKit

public final class ShadoChatFeedbackModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ShadoChatFeedback")

    AsyncFunction("play") { (cue: String, style: String) async -> Bool in
      await Self.play(cue: cue, style: style)
    }
  }

  @MainActor
  private static func play(cue: String, style: String) -> Bool {
    guard UIApplication.shared.applicationState == .active,
          ["selection", "confirmation", "warning", "celebration"].contains(cue),
          style == "light" || style == "standard" else { return false }

    if style == "light" {
      UIImpactFeedbackGenerator(style: .soft).impactOccurred(intensity: 0.45)
      return true
    }
    switch cue {
    case "selection": UISelectionFeedbackGenerator().selectionChanged()
    case "confirmation": UIImpactFeedbackGenerator(style: .light).impactOccurred()
    case "warning": UINotificationFeedbackGenerator().notificationOccurred(.warning)
    default: UINotificationFeedbackGenerator().notificationOccurred(.success)
    }
    return true
  }
}
