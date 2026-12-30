package vn.edu.uit.becutit.rn

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.View
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import vn.edu.uit.becutit.rn.push.NotificationChannels
import vn.edu.uit.becutit.rn.push.PushEventStore
import vn.edu.uit.becutit.rn.push.PushModule

class MainActivity : ReactActivity() {

  override fun onCreate(savedInstanceState: Bundle?) {
    if (savedInstanceState != null) {
      PushModule.dropCallAction(intent)
    } else {
      PushModule.handleLaunchIntent(this, intent)
    }
    NotificationChannels.ensure(this)
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      // Android 15+ (và edge-to-edge trên Android 11+) không tự thu cửa sổ theo adjustResize.
      // Chỉ bù phần bàn phím vượt khỏi thanh điều hướng để tránh hở hoặc chồng padding.
      val content = findViewById<View>(android.R.id.content)
      if (content != null) {
        val baseBottom = content.paddingBottom
        ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
          val bars = insets.getInsets(
            WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
          ).bottom
          val ime = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
          view.setPadding(
            view.paddingLeft,
            view.paddingTop,
            view.paddingRight,
            baseBottom + maxOf(0, ime - bars),
          )
          insets
        }
        ViewCompat.requestApplyInsets(content)
      }
    }
  }

  override fun onNewIntent(intent: Intent) {
    PushModule.handleLaunchIntent(this, intent)
    super.onNewIntent(intent)
  }

  override fun onResume() {
    super.onResume()
    PushEventStore.appVisible = true
  }

  override fun onStop() {
    PushEventStore.appVisible = false
    super.onStop()
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "BeCuTit"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)
}
