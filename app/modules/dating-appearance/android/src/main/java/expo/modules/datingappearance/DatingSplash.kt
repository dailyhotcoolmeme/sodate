package expo.modules.datingappearance

import android.app.Activity
import android.content.res.Configuration
import android.graphics.Color
import android.view.Gravity
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView

/** Native launch cover sized for a horizontal wordmark, without Android's icon mask. */
object DatingSplash {
  private const val TAG = "dating-native-splash"

  fun show(activity: Activity, resource: Int) {
    val dark = activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    val overlay = FrameLayout(activity).apply {
      tag = TAG
      setBackgroundColor(Color.parseColor(if (dark) "#0F0F0F" else "#F5F5F5"))
      importantForAccessibility = android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    }
    val width = (activity.resources.displayMetrics.widthPixels * 0.5f).toInt()
    val logo = ImageView(activity).apply {
      setImageResource(resource)
      scaleType = ImageView.ScaleType.FIT_CENTER
    }
    overlay.addView(logo, FrameLayout.LayoutParams(width, (width * 231f / 1042f).toInt(), Gravity.CENTER))
    // React installs its content view after onCreate; attach above that content
    // so the launch cover is not replaced before JavaScript is ready.
    (activity.window.decorView as ViewGroup).addView(overlay, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
  }

  fun hide(activity: Activity) {
    val root = activity.window.decorView as ViewGroup
    val cover = root.findViewWithTag<android.view.View>(TAG) ?: return
    (cover.parent as? ViewGroup)?.removeView(cover)
  }
}
