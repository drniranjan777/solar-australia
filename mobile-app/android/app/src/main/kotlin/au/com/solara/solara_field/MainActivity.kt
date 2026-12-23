package au.com.solara.solara_field

import android.app.NotificationChannel
import android.app.NotificationManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.os.Bundle
import android.os.StatFs
import android.view.WindowManager
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

/** A fragment activity: the system's unlock prompt (local_auth) needs one. */
class MainActivity : FlutterFragmentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Named in AndroidManifest.xml as the channel of push messages.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java)
            val channel = NotificationChannel("work_alerts", "Work alerts", NotificationManager.IMPORTANCE_HIGH)
            channel.description = "Assignments, returned work and other job news"
            channel.setSound(
                RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
            )
            channel.enableVibration(true)
            channel.vibrationPattern = longArrayOf(0, 300, 200, 300)
            channel.enableLights(true)
            manager.createNotificationChannel(channel)
            // Android keeps a channel's first settings, so sound and vibration needed a new one.
            manager.deleteNotificationChannel("work_updates")
        }
    }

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
