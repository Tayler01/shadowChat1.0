package online.shadochat.feedback

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import android.view.HapticFeedbackConstants
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ShadoChatFeedbackModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ShadoChatFeedback")

    Function("soundChannelVariant") { baseId: String, id: String, name: String, vibrate: Boolean ->
      if (Build.VERSION.SDK_INT < 26) return@Function baseId
      val manager = appContext.reactContext?.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        ?: return@Function baseId
      val base = manager.getNotificationChannel(baseId) ?: return@Function baseId
      // A per-sound channel the user blocked must stay blocked for every vibration choice.
      if (base.importance == NotificationManager.IMPORTANCE_NONE) return@Function baseId
      if (manager.getNotificationChannel(id) == null) {
        // The default silent channel is LOW. A vibration-only notification needs DEFAULT.
        val userSetImportance = Build.VERSION.SDK_INT >= 29 && base.hasUserSetImportance()
        val importance = if (vibrate && !userSetImportance && base.importance == NotificationManager.IMPORTANCE_LOW) {
          NotificationManager.IMPORTANCE_DEFAULT
        } else base.importance
        val variant = NotificationChannel(id, name, importance)
        variant.group = base.group
        variant.description = base.description
        variant.setShowBadge(base.canShowBadge())
        variant.lockscreenVisibility = base.lockscreenVisibility
        variant.setSound(if (vibrate) null else base.sound, base.audioAttributes)
        variant.enableLights(base.shouldShowLights())
        variant.lightColor = base.lightColor
        if (vibrate) variant.vibrationPattern = longArrayOf(0L, 180L, 90L, 180L)
        variant.enableVibration(vibrate)
        manager.createNotificationChannel(variant)
      }
      id
    }

    AsyncFunction("play") { cue: String, style: String ->
      val view = appContext.currentActivity?.window?.decorView
      if (view == null || !view.hasWindowFocus() || !view.isShown || !view.isAttachedToWindow) {
        return@AsyncFunction false
      }
      if (style !in setOf("light", "standard")) return@AsyncFunction false
      val effect = when (cue) {
        "selection" -> HapticFeedbackConstants.CLOCK_TICK
        "confirmation", "celebration" -> if (Build.VERSION.SDK_INT >= 30) {
          HapticFeedbackConstants.CONFIRM
        } else {
          HapticFeedbackConstants.VIRTUAL_KEY
        }
        "warning" -> if (Build.VERSION.SDK_INT >= 30) {
          HapticFeedbackConstants.REJECT
        } else {
          HapticFeedbackConstants.LONG_PRESS
        }
        else -> return@AsyncFunction false
      }
      view.performHapticFeedback(if (style == "light") HapticFeedbackConstants.CLOCK_TICK else effect)
    }.runOnQueue(Queues.MAIN)
  }
}
