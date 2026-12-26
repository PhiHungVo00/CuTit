package vn.edu.uit.becutit.rn.live

import android.view.TextureView
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext

class LiveCameraViewManager : SimpleViewManager<TextureView>() {
    override fun getName() = "CuTitLiveCameraView"

    override fun createViewInstance(reactContext: ThemedReactContext): TextureView {
        return TextureView(reactContext).also { view ->
            LiveMediaModule.previewHolder = view
        }
    }

    override fun onDropViewInstance(view: TextureView) {
        if (LiveMediaModule.previewHolder === view) {
            LiveMediaModule.previewHolder = null
        }
        super.onDropViewInstance(view)
    }
}
