package expo.modules.datingappearance

import android.content.Context
import android.app.UiModeManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class DatingAppearanceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DatingAppearance")
    Function("saveTheme") { theme: String ->
      require(theme == "dark" || theme == "light")
      appContext.reactContext?.let { context ->
        val preferences = context.getSharedPreferences("sodate_appearance", Context.MODE_PRIVATE)
        preferences.edit().putString("theme", theme).apply()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          val manager = context.getSystemService(Context.UI_MODE_SERVICE) as UiModeManager
          val mode = if (theme == "dark") UiModeManager.MODE_NIGHT_YES else UiModeManager.MODE_NIGHT_NO
          manager.setApplicationNightMode(mode)
        }
      }
    }
    AsyncFunction("hideSplash") {
      appContext.currentActivity?.let { DatingSplash.hide(it) }
    }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)
  }
}
