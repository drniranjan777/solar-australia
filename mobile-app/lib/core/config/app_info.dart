import 'package:device_info_plus/device_info_plus.dart';
import 'package:flutter/foundation.dart';
import 'package:package_info_plus/package_info_plus.dart';

/// Mobile platform reported to the API (`device.platform`).
enum DevicePlatform {
  android('android'),
  ios('ios');

  const DevicePlatform(this.wireValue);

  final String wireValue;
}

/// Thrown when the app is started on a platform the field app does not support.
class UnsupportedDeviceException implements Exception {
  const UnsupportedDeviceException(this.platform);

  final TargetPlatform platform;

  @override
  String toString() => 'Solara Field runs on Android and iOS (this device: ${platform.name}).';
}

/// Version and device facts sent with every request (`X-App-Version`) and with
/// the device payload of sign-in and activation.
@immutable
class AppInfo {
  const AppInfo({
    required this.version,
    required this.buildNumber,
    required this.platform,
    this.model,
    this.osVersion,
  });

  /// Marketing version, e.g. `1.0.0`.
  final String version;

  /// Store build number, e.g. `123`.
  final String buildNumber;

  final DevicePlatform platform;

  /// Device model, e.g. `samsung SM-S911B` or `iPhone 15 Pro`.
  final String? model;

  /// OS version, e.g. `14` (Android) or `17.4` (iOS).
  final String? osVersion;

  /// `1.0.0 (123)` — shown on M01 (non-production) and M24.
  String get displayVersion => buildNumber.isEmpty ? version : '$version ($buildNumber)';

  /// `1.0.0+123` — sent in `X-App-Version` and `device.appVersion`.
  String get wireVersion => buildNumber.isEmpty ? version : '$version+$buildNumber';

  /// Loads the package and device details from the platform plugins.
  static Future<AppInfo> load({
    DeviceInfoPlugin? deviceInfo,
    TargetPlatform? platform,
  }) async {
    final target = platform ?? defaultTargetPlatform;
    final package = await PackageInfo.fromPlatform();
    final plugin = deviceInfo ?? DeviceInfoPlugin();
    switch (target) {
      case TargetPlatform.android:
        final info = await plugin.androidInfo;
        final manufacturer = info.manufacturer.trim();
        final model = info.model.trim();
        return AppInfo(
          version: package.version,
          buildNumber: package.buildNumber,
          platform: DevicePlatform.android,
          model: model.toLowerCase().startsWith(manufacturer.toLowerCase())
              ? model
              : '$manufacturer $model'.trim(),
          osVersion: info.version.release,
        );
      case TargetPlatform.iOS:
        final info = await plugin.iosInfo;
        return AppInfo(
          version: package.version,
          buildNumber: package.buildNumber,
          platform: DevicePlatform.ios,
          model: info.modelName.isNotEmpty ? info.modelName : info.utsname.machine,
          osVersion: info.systemVersion,
        );
      default:
        throw UnsupportedDeviceException(target);
    }
  }
}
