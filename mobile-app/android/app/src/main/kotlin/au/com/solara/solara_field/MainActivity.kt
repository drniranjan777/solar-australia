package au.com.solara.solara_field

import android.os.StatFs
import android.view.WindowManager
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

/** A fragment activity: the system's unlock prompt (local_auth) needs one. */
class MainActivity : FlutterFragmentActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // Counterpart of PlatformStorageGateway (lib/core/capture/storage_gateway.dart).
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "au.com.solara.field/storage")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "freeBytes" -> result.success(StatFs(filesDir.absolutePath).availableBytes)
                    // Backups are switched off for the whole app in the manifest.
                    "excludeFromBackup" -> result.success(null)
                    else -> result.notImplemented()
                }
            }
        // Counterpart of PlatformScreenProtection (lib/core/platform/device_auth.dart).
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "au.com.solara.field/screen")
            .setMethodCallHandler { call, result ->
                if (call.method != "protect") return@setMethodCallHandler result.notImplemented()
                if (call.arguments == true) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
                }
                result.success(null)
            }
    }
}
