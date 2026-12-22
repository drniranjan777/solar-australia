import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';
import 'package:permission_handler/permission_handler.dart';

import '../../../core/logging/app_logger.dart';
import '../../../core/storage/device_stores.dart';
import '../domain/device_permission.dart';

/// Reads and requests OS permissions.
abstract interface class DevicePermissionsGateway {
  Future<PermissionAccess> status(DevicePermission permission);

  /// Shows the OS prompt (or the precise-location upgrade) and returns the result.
  Future<PermissionAccess> request(DevicePermission permission);

  /// Opens this app's page in the OS settings.
  Future<bool> openSettings();
}

/// [DevicePermissionsGateway] using `permission_handler` and `geolocator`.
///
/// Android cannot tell "never asked" from "denied" through the status API, so
/// the gateway remembers which permissions it has already requested.
class PlatformPermissionsGateway implements DevicePermissionsGateway {
  PlatformPermissionsGateway(this._prefs);

  /// iOS `NSLocationTemporaryUsageDescriptionDictionary` key (Info.plist).
  static const String preciseLocationPurposeKey = 'EvidenceCapture';

  static final AppLogger _log = AppLogger('permissions');

  final PreferencesStore _prefs;

  static Permission _platformPermission(DevicePermission permission) => switch (permission) {
        DevicePermission.camera => Permission.camera,
        // When-in-use only. Background location is removed from the manifest.
        DevicePermission.location => Permission.locationWhenInUse,
        DevicePermission.notifications => Permission.notification,
      };

  String _requestedKey(DevicePermission permission) => 'permission_requested.${permission.name}';

  @override
  Future<PermissionAccess> status(DevicePermission permission) async {
    final status = await _platformPermission(permission).status;
    return _map(permission, status, requestedBefore: await _prefs.read(_requestedKey(permission)) != null);
  }

  @override
  Future<PermissionAccess> request(DevicePermission permission) async {
    await _prefs.write(_requestedKey(permission), DateTime.now().toUtc().toIso8601String());
    final platformPermission = _platformPermission(permission);
    var status = await platformPermission.status;
    if (!status.isGranted && !status.isLimited && !status.isProvisional) {
      status = await platformPermission.request();
    }
    var access = await _map(permission, status, requestedBefore: true);
    if (permission == DevicePermission.location && access.isGranted) {
      access = await _upgradeToPrecise();
    }
    return access;
  }

  @override
  Future<bool> openSettings() => openAppSettings();

  Future<PermissionAccess> _map(DevicePermission permission, PermissionStatus status, {required bool requestedBefore}) async {
    if (status.isGranted || status.isLimited || status.isProvisional) {
      if (permission == DevicePermission.location) return _locationAccuracy();
      return PermissionAccess.allowed;
    }
    if (status.isPermanentlyDenied || status.isRestricted) return PermissionAccess.blocked;
    return requestedBefore ? PermissionAccess.denied : PermissionAccess.notRequested;
  }

  Future<PermissionAccess> _locationAccuracy() async {
    try {
      final accuracy = await Geolocator.getLocationAccuracy();
      return accuracy == LocationAccuracyStatus.reduced ? PermissionAccess.approximate : PermissionAccess.allowed;
    } catch (error) {
      _log.warning('Could not read location accuracy', error);
      return PermissionAccess.allowed;
    }
  }

  /// iOS: one-off full-accuracy prompt. Android: asks again for
  /// ACCESS_FINE_LOCATION, which offers the precise upgrade.
  Future<PermissionAccess> _upgradeToPrecise() async {
    final current = await _locationAccuracy();
    if (current != PermissionAccess.approximate) return current;
    try {
      if (defaultTargetPlatform == TargetPlatform.iOS) {
        final result = await Geolocator.requestTemporaryFullAccuracy(purposeKey: preciseLocationPurposeKey);
        return result == LocationAccuracyStatus.precise ? PermissionAccess.allowed : PermissionAccess.approximate;
      }
      await Permission.locationWhenInUse.request();
      return await _locationAccuracy();
    } catch (error) {
      _log.warning('Precise location upgrade failed', error);
      return PermissionAccess.approximate;
    }
  }
}
