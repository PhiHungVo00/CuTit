package vn.edu.uit.becutit.rn

import android.app.Application
import android.graphics.Typeface
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.common.assets.ReactFontManager
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import vn.edu.uit.becutit.rn.account.AccountExportPackage
import vn.edu.uit.becutit.rn.auth.GoogleSignInPackage
import vn.edu.uit.becutit.rn.auth.SecureStoragePackage
import vn.edu.uit.becutit.rn.audio.AudioEffectsPackage
import vn.edu.uit.becutit.rn.audio.CallAudioPackage
import vn.edu.uit.becutit.rn.avatar.ChibiAvatarPackage
import vn.edu.uit.becutit.rn.audio.PlaybackPackage
import vn.edu.uit.becutit.rn.live.LiveMediaPackage
import vn.edu.uit.becutit.rn.media.MediaPickerPackage
import vn.edu.uit.becutit.rn.media.OutboxMediaPackage
import vn.edu.uit.becutit.rn.migration.LegacyMigrationPackage
import vn.edu.uit.becutit.rn.push.PushPackage
import vn.edu.uit.becutit.rn.record.PcmRecordPackage
import vn.edu.uit.becutit.rn.study.StudyRemindersPackage
import vn.edu.uit.becutit.rn.update.RnApkUpdatePackage

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          add(SecureStoragePackage())
          add(LegacyMigrationPackage())
          add(GoogleSignInPackage())
          add(AccountExportPackage())
          add(StudyRemindersPackage())
          add(PcmRecordPackage())
          add(PlaybackPackage())
          add(AudioEffectsPackage())
          add(CallAudioPackage())
          add(ChibiAvatarPackage())
          add(MediaPickerPackage())
          add(OutboxMediaPackage())
          add(LiveMediaPackage())
          add(PushPackage())
          add(RnApkUpdatePackage())
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // add(MyReactNativePackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
    registerItalicFonts()
  }

  // Bộ chữ chỉ có bản đứng: không đăng ký thì chữ nghiêng rơi về phông của máy. Để Android tự làm
  // nghiêng đúng phông của app, như trình duyệt làm trên bản web.
  private fun registerItalicFonts() {
    for (name in listOf("BeVietnamPro_400Regular", "BeVietnamPro_600SemiBold")) {
      val upright = Typeface.createFromAsset(assets, "fonts/$name.ttf")
      ReactFontManager.getInstance().setTypeface(name, Typeface.ITALIC, Typeface.create(upright, Typeface.ITALIC))
    }
  }
}
