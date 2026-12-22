import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/config/app_info.dart';
import '../../../core/providers.dart';
import '../../../core/storage/device_stores.dart';
import '../../../core/sync/queue_kinds.dart';
import '../../../core/sync/sync_queue.dart';
import '../data/device_permissions_gateway.dart';
import '../domain/device_permission.dart';

/// Location notice shown on M02 (`AlertBox` "You control access").
///
/// The text ships with the app, so its version does too. It is the platform
/// setting `field.locationNoticeVersion` (`GET /field/me` → `locationNotice`);
/// publish a new text and both versions together.
abstract final class LocationNotice {
  static const String version = '1';
  static const String title = 'You control access';
  static const String body = 'Location is recorded for work events. Continuous tracking is off.';
}

/// Tracks whether a user has completed M02 on this device and records the
/// outcome through the offline queue.
class DeviceSetupService {
  DeviceSetupService({
    required this._prefs,
    required this._gateway,
    required this._queue,
    required this._appInfo,
  });

  final PreferencesStore _prefs;
  final DevicePermissionsGateway _gateway;
  final SyncQueue _queue;
  final AppInfo _appInfo;

  String _reviewedKey(String userId) => 'device_setup.$userId';
  String _consentKey(String userId) => 'location_consent.$userId';

  Future<PermissionSnapshot> snapshot() async => PermissionSnapshot({
        for (final permission in DevicePermission.values) permission: await _gateway.status(permission),
      });

  /// M02 is shown on first sign-in, after the notice changes, and whenever a
  /// required permission (camera, location) has never been asked.
  Future<bool> needsSetup(String userId) async {
    if (await _prefs.read(_reviewedKey(userId)) != LocationNotice.version) return true;
    return (await snapshot()).hasUndecidedRequired;
  }

  /// Records the user's decisions: the location notice consent (when new or
  /// changed) and the device permission states. Both are queued, so this
  /// works offline.
  Future<void> complete({required String userId, String? companyId, required PermissionSnapshot snapshot}) async {
    final outcome = snapshot[DevicePermission.location].isGranted ? 'accepted' : 'declined';
    final consentRecord = '${LocationNotice.version}:$outcome';
    if (await _prefs.read(_consentKey(userId)) != consentRecord) {
      await _queue.enqueue(
        userId: userId,
        companyId: companyId,
        draft: QueueItemDraft(
          kind: QueueKinds.locationConsent,
          label: 'Location notice',
          method: 'POST',
          path: '/auth/consents',
          priority: 10,
          capturedAt: DateTime.now(),
          payload: {'type': 'location_notice', 'version': LocationNotice.version, 'outcome': outcome},
        ),
      );
      await _prefs.write(_consentKey(userId), consentRecord);
    }
    await _queue.enqueue(
      userId: userId,
      companyId: companyId,
      replacePending: true,
      draft: QueueItemDraft(
        kind: QueueKinds.deviceUpdate,
        label: 'Device permissions',
        method: 'PUT',
        path: '/auth/device',
        priority: 20,
        capturedAt: DateTime.now(),
        payload: {
          'appVersion': _appInfo.wireVersion,
          'osVersion': ?_appInfo.osVersion,
          'permissions': snapshot.toWire(),
        },
      ),
    );
    await _prefs.write(_reviewedKey(userId), LocationNotice.version);
  }
}

final devicePermissionsGatewayProvider = Provider<DevicePermissionsGateway>(
  (ref) => PlatformPermissionsGateway(ref.watch(preferencesStoreProvider)),
);

final deviceSetupServiceProvider = Provider<DeviceSetupService>(
  (ref) => DeviceSetupService(
    prefs: ref.watch(preferencesStoreProvider),
    gateway: ref.watch(devicePermissionsGatewayProvider),
    queue: ref.watch(syncQueueProvider),
    appInfo: ref.watch(appInfoProvider),
  ),
);
