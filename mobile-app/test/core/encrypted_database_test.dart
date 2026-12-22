import 'dart:io';

import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/database/app_database.dart';
import 'package:solara_field/core/database/database_opener.dart';
import 'package:solara_field/core/storage/device_stores.dart';
import 'package:solara_field/core/sync/queue_kinds.dart';
import 'package:solara_field/core/sync/sync_queue.dart';
import 'package:sqlite3/sqlite3.dart';

import '../support/fakes.dart';

void main() {
  driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;

  late Directory directory;
  late InMemorySecureStore secure;

  setUp(() {
    directory = Directory.systemTemp.createTempSync('solara_db_test');
    secure = InMemorySecureStore();
  });

  tearDown(() {
    if (directory.existsSync()) directory.deleteSync(recursive: true);
  });

  EncryptedDatabaseOpener opener() => EncryptedDatabaseOpener(
        keys: DatabaseKeyStore(secure),
        directory: directory,
        tempDirectory: () async => directory.path,
      );

  Future<void> addItem(AppDatabase db) => SyncQueue(db).enqueue(
        userId: 'user-1',
        draft: const QueueItemDraft(
          kind: QueueKinds.locationConsent,
          label: 'Location notice',
          method: 'POST',
          path: '/auth/consents',
          payload: {'type': 'location_notice', 'version': '1', 'outcome': 'accepted'},
        ),
      );

  test('the linked SQLite is SQLCipher', () {
    final db = sqlite3.openInMemory();
    addTearDown(db.close);
    final version = db.select('PRAGMA cipher_version;');
    expect(version, isNotEmpty);
    expect('${version.first.values.first}', isNotEmpty);
  });

  test('the offline store is encrypted at rest and reopens with its key', () async {
    final first = await opener().open();
    await addItem(first);
    await first.close();

    final file = File(opener().path);
    expect(file.existsSync(), isTrue);
    final header = String.fromCharCodes(file.readAsBytesSync().take(16));
    expect(header, isNot(startsWith('SQLite format 3')), reason: 'plain SQLite files start with this header');

    // Without the key the file cannot be read.
    final raw = sqlite3.open(file.path);
    expect(() => raw.select('SELECT count(*) FROM sqlite_master;'), throwsA(isA<SqliteException>()));
    raw.close();

    final reopened = await opener().open();
    final items = await reopened.select(reopened.captureQueueItems).get();
    expect(items.single.label, 'Location notice');
    await reopened.close();
  });

  test('a store whose key was lost is replaced, never opened unencrypted', () async {
    final first = await opener().open();
    await addItem(first);
    await first.close();

    // Keychain/keystore reset: the old key is gone.
    await DatabaseKeyStore(secure).delete();

    final replaced = await opener().open();
    expect(await replaced.select(replaced.captureQueueItems).get(), isEmpty);
    await replaced.close();
    expect(DatabaseKeyStore.isValidKey((await DatabaseKeyStore(secure).read())!), isTrue);
  });

  test('a key that no longer matches is detected and the store recreated', () async {
    final first = await opener().open();
    await addItem(first);
    await first.close();

    secure.values[DatabaseKeyStore.storageKey] = 'a' * 64;

    final replaced = await opener().open();
    expect(await replaced.select(replaced.captureQueueItems).get(), isEmpty);
    await replaced.close();
  });

  test('applyCipherKey rejects malformed keys', () {
    final db = sqlite3.openInMemory();
    addTearDown(db.close);
    expect(() => applyCipherKey(db, 'not-a-key'), throwsA(isA<DatabaseEncryptionException>()));
  });
}
