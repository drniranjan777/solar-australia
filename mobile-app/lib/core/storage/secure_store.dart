import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Key/value store backed by the iOS Keychain / Android Keystore.
///
/// Everything that identifies a session or unlocks local data lives here:
/// tokens, the cached profile, the installation id and the database key.
abstract interface class SecureStore {
  Future<String?> read(String key);

  Future<void> write(String key, String value);

  Future<void> delete(String key);

  /// Removes every entry written by this app.
  Future<void> deleteAll();
}

/// Thrown when the platform keystore cannot be used (for example the device
/// was restored from a backup and the hardware-bound key is gone).
class SecureStoreException implements Exception {
  const SecureStoreException(this.operation, this.cause);

  final String operation;
  final Object cause;

  @override
  String toString() => 'SecureStoreException($operation): $cause';
}

/// Production [SecureStore].
///
/// * iOS: `first_unlock_this_device` — readable by background sync after the
///   first unlock, never migrated to another device or included in backups.
/// * Android: AES-GCM with a Keystore-wrapped key. `resetOnError` is off so a
///   transient keystore failure never silently wipes the database key.
class PlatformSecureStore implements SecureStore {
  PlatformSecureStore({FlutterSecureStorage? storage})
      : _storage = storage ??
            const FlutterSecureStorage(
              aOptions: AndroidOptions(resetOnError: false, storageNamespace: 'au.com.solara.field'),
              iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock_this_device),
            );

  final FlutterSecureStorage _storage;

  @override
  Future<String?> read(String key) async {
    try {
      return await _storage.read(key: key);
    } catch (error) {
      throw SecureStoreException('read', error);
    }
  }

  @override
  Future<void> write(String key, String value) async {
    try {
      await _storage.write(key: key, value: value);
    } catch (error) {
      throw SecureStoreException('write', error);
    }
  }

  @override
  Future<void> delete(String key) async {
    try {
      await _storage.delete(key: key);
    } catch (error) {
      throw SecureStoreException('delete', error);
    }
  }

  @override
  Future<void> deleteAll() async {
    try {
      await _storage.deleteAll();
    } catch (error) {
      throw SecureStoreException('deleteAll', error);
    }
  }
}
