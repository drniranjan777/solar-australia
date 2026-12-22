import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:local_auth/local_auth.dart';

import '../logging/app_logger.dart';

enum DeviceAuthResult {
  confirmed,

  /// Not recognised, or closed by the person holding the phone.
  failed,

  /// Too many attempts: the phone refuses for a while.
  lockedOut,

  /// No fingerprint, face or screen lock is set up: ask for the app password.
  unavailable,
}

/// Asks the phone to confirm its owner (fingerprint, face or screen lock).
abstract interface class DeviceAuth {
  Future<DeviceAuthResult> confirm(String reason);
}

class PlatformDeviceAuth implements DeviceAuth {
  const PlatformDeviceAuth();

  @override
  Future<DeviceAuthResult> confirm(String reason) async {
    final auth = LocalAuthentication();
    try {
      if (!await auth.isDeviceSupported()) return DeviceAuthResult.unavailable;
      return await auth.authenticate(localizedReason: reason) ? DeviceAuthResult.confirmed : DeviceAuthResult.failed;
    } on LocalAuthException catch (error) {
      AppLogger('device-auth').info('Not confirmed: ${error.code.name}');
      return switch (error.code) {
        LocalAuthExceptionCode.noCredentialsSet ||
        LocalAuthExceptionCode.noBiometricHardware ||
        LocalAuthExceptionCode.noBiometricsEnrolled ||
        LocalAuthExceptionCode.uiUnavailable =>
          DeviceAuthResult.unavailable,
        LocalAuthExceptionCode.temporaryLockout ||
        LocalAuthExceptionCode.biometricLockout =>
          DeviceAuthResult.lockedOut,
        _ => DeviceAuthResult.failed,
      };
    } on PlatformException {
      return DeviceAuthResult.unavailable;
    }
  }
}

final deviceAuthProvider = Provider<DeviceAuth>((ref) => const PlatformDeviceAuth());

/// Keeps the screen out of screenshots, recordings and the app switcher while
/// a customer reads private details. iOS can only hide the app switcher image.
abstract interface class ScreenProtection {
  Future<void> set({required bool on});
}

class PlatformScreenProtection implements ScreenProtection {
  const PlatformScreenProtection();

  static const MethodChannel _channel = MethodChannel('au.com.solara.field/screen');

  @override
  Future<void> set({required bool on}) async {
    try {
      await _channel.invokeMethod<void>('protect', on);
    } on PlatformException catch (error) {
      AppLogger('screen').warning('Screen protection not changed', error.code);
    } on MissingPluginException {
      AppLogger('screen').warning('Screen protection is not available on this platform');
    }
  }
}

final screenProtectionProvider = Provider<ScreenProtection>((ref) => const PlatformScreenProtection());
