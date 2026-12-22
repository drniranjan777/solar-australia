import 'dart:io';

import 'package:drift_flutter/drift_flutter.dart';
import 'package:path/path.dart' as p;
import 'package:sqlite3/common.dart';
import 'package:sqlite3/sqlite3.dart';

import '../logging/app_logger.dart';
import '../storage/device_stores.dart';
import 'app_database.dart';

/// The offline store could not be opened encrypted. The app fails closed and
/// never falls back to an unencrypted database.
class DatabaseEncryptionException implements Exception {
  const DatabaseEncryptionException(this.message);

  final String message;

  @override
  String toString() => 'DatabaseEncryptionException: $message';
}

/// SQLite result code for "file is not a database" (wrong key or corrupt header).
const int _sqliteNotADatabase = 26;

/// Unlocks a SQLCipher database with a raw 256-bit key and verifies it.
///
/// Runs before any other statement on every connection. Throws when the
/// linked SQLite has no cipher support, so a build that accidentally ships
/// plain SQLite cannot write evidence unencrypted.
void applyCipherKey(CommonDatabase database, String hexKey) {
  final cipher = database.select('PRAGMA cipher_version;');
  final version = cipher.isEmpty ? '' : '${cipher.first.values.first ?? ''}';
  if (version.isEmpty) {
    throw const DatabaseEncryptionException('SQLCipher is not linked into this build.');
  }
  if (!DatabaseKeyStore.isValidKey(hexKey)) {
    throw const DatabaseEncryptionException('The database key has an invalid format.');
  }
  // Raw key syntax: no key derivation, the value is the 256-bit key itself.
  database.execute("PRAGMA key = \"x'$hexKey'\";");
  // Keep temporary tables and indices in memory rather than in temp files.
  database.execute('PRAGMA temp_store = MEMORY;');
  // Reading the schema fails with SQLITE_NOTADB if the key does not match.
  database.select('SELECT count(*) FROM sqlite_master;');
}

/// Opens (or creates) the encrypted [AppDatabase] in [directory].
///
/// * Generates the key on first use and stores it in secure storage.
/// * If the key is missing or no longer matches (e.g. the keystore was reset
///   by a device restore), the unreadable file is renamed, never
///   deleted, a new empty store is created and [replacedUnreadableStore] is
///   set, so the user can be told that unsent work may be affected.
class EncryptedDatabaseOpener {
  EncryptedDatabaseOpener({required this._keys, required this._directory, this._tempDirectory});

  static const String fileName = 'solara_field.sqlite';
  static final AppLogger _log = AppLogger('database');

  final DatabaseKeyStore _keys;
  final Directory _directory;

  /// Directory for SQLite temporary files; defaults to the platform cache.
  final Future<String?> Function()? _tempDirectory;

  /// True when [open] set an unreadable store aside.
  bool replacedUnreadableStore = false;

  String get path => p.join(_directory.path, fileName);

  Future<AppDatabase> open() async {
    await _directory.create(recursive: true);
    final file = File(path);
    var key = await _keys.read();
    if (key == null && file.existsSync()) {
      _log.warning('Offline store exists without a key; it cannot be decrypted and is set aside.');
      _setAsideDatabaseFiles();
    }
    key ??= await _keys.obtain();

    if (!_keyMatches(key)) {
      _log.warning('Offline store key mismatch; setting the unreadable store aside.');
      _setAsideDatabaseFiles();
      if (!_keyMatches(key)) {
        throw const DatabaseEncryptionException('A new encrypted store could not be created.');
      }
    }

    return AppDatabase(
      driftDatabase(
        name: 'solara_field',
        native: DriftNativeOptions(
          databasePath: () async => path,
          tempDirectoryPath: _tempDirectory,
          setup: _setup(key),
        ),
      ),
    );
  }

  /// Runs on drift's background isolate, so it is built here to capture the key
  /// only: a closure in [open] would send this object and its key store along.
  static void Function(CommonDatabase) _setup(String hexKey) => (database) {
        applyCipherKey(database, hexKey);
        // The background sync task opens the same file.
        database.execute('PRAGMA journal_mode = WAL;');
        database.execute('PRAGMA busy_timeout = 10000;');
      };

  /// Opens the file on this isolate to check the key before handing it to drift.
  bool _keyMatches(String hexKey) {
    final database = sqlite3.open(path);
    try {
      applyCipherKey(database, hexKey);
      return true;
    } on SqliteException catch (error) {
      if (error.resultCode == _sqliteNotADatabase) return false;
      rethrow;
    } finally {
      database.close();
    }
  }

  void _setAsideDatabaseFiles() {
    final stamp = DateTime.now().toUtc().millisecondsSinceEpoch;
    for (final suffix in const ['', '-wal', '-shm', '-journal']) {
      final file = File('$path$suffix');
      if (file.existsSync()) file.renameSync('$path.unreadable-$stamp$suffix');
    }
    replacedUnreadableStore = true;
  }
}
