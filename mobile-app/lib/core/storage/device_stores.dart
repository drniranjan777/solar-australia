import 'dart:math';

import 'package:uuid/uuid.dart';

import 'secure_store.dart';

/// Stable per-installation identifier sent as `device.installationId` and the
/// `X-Device-Id` header. Generated once; a reinstall produces a new id.
class InstallationIdStore {
  InstallationIdStore(this._store, {Uuid? uuid}) : _uuid = uuid ?? const Uuid();

  static const String storageKey = 'device.installation_id.v1';
  static final RegExp _uuidPattern =
      RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');

  final SecureStore _store;
  final Uuid _uuid;
  Future<String>? _pending;

  /// Returns the id, creating it on first use. Concurrent callers share one lookup.
  Future<String> get() => _pending ??= _load();

  Future<String> _load() async {
    final existing = await _store.read(storageKey);
    if (existing != null && _uuidPattern.hasMatch(existing)) return existing;
    final created = _uuid.v4();
    await _store.write(storageKey, created);
    return created;
  }
}

/// 256-bit SQLCipher key for the offline store, generated from a CSPRNG and
/// kept only in secure storage.
class DatabaseKeyStore {
  DatabaseKeyStore(this._store, {Random? random}) : _random = random ?? Random.secure();

  static const String storageKey = 'db.key.v1';
  static final RegExp _hexKey = RegExp(r'^[0-9a-f]{64}$');

  final SecureStore _store;
  final Random _random;

  /// The existing key, or null when none has been created yet.
  Future<String?> read() async {
    final value = await _store.read(storageKey);
    return value != null && _hexKey.hasMatch(value) ? value : null;
  }

  /// Returns the key, generating and saving a new one when none exists.
  Future<String> obtain() async {
    final existing = await read();
    if (existing != null) return existing;
    final bytes = List<int>.generate(32, (_) => _random.nextInt(256));
    final key = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
    await _store.write(storageKey, key);
    return key;
  }

  Future<void> delete() => _store.delete(storageKey);

  static bool isValidKey(String key) => _hexKey.hasMatch(key);
}

/// Small non-secret flags (permission review state, requested permissions)
/// kept alongside the other device data in secure storage.
class PreferencesStore {
  PreferencesStore(this._store);

  static const String _prefix = 'pref.';

  final SecureStore _store;

  Future<String?> read(String key) => _store.read('$_prefix$key');

  Future<void> write(String key, String value) => _store.write('$_prefix$key', value);

  Future<void> delete(String key) => _store.delete('$_prefix$key');
}
