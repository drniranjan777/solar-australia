import 'package:drift/drift.dart' show Value, driftRuntimeOptions;
import 'package:drift_dev/api/migrations_native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/database/app_database.dart';
import 'package:solara_field/core/sync/sync_queue.dart';

import 'generated/schema.dart';
import 'generated/schema_v1.dart' as v1;
import 'generated/schema_v2.dart' as v2;

void main() {
  driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
  late SchemaVerifier verifier;
  setUpAll(() => verifier = SchemaVerifier(GeneratedHelper()));

  for (final from in [1, 2]) {
    test('v$from upgrades to the exported v3 schema', () async {
      final db = AppDatabase(await verifier.startAt(from));
      await verifier.migrateAndValidate(db, 3);
      await db.close();
    });
  }

  test('a new installation has the exported schema', () async {
    final db = AppDatabase(await verifier.startAt(3));
    await verifier.migrateAndValidate(db, 3);
    await db.close();
  });

  test('items waiting in a v1 outbox survive the upgrade and can be sent', () async {
    final schema = await verifier.schemaAt(1);
    final old = v1.DatabaseAtV1(schema.newConnection());
    final at = DateTime.utc(2026, 12).toIso8601String();
    await old.customStatement(
      'INSERT INTO capture_queue_items (id, user_id, kind, label, method, path, payload_json, state, priority, attempts, progress, created_at, updated_at) '
      "VALUES ('q1', 'user-1', 'device.update', 'Device permissions', 'PUT', '/auth/device', '{\"a\":1}', 'queued', 20, 2, 0, '$at', '$at')",
    );
    await old.close();

    final db = AppDatabase(schema.newConnection());
    final queue = SyncQueue(db);
    final item = (await queue.dueItems(userId: 'user-1', companyId: 'company-1')).single;
    expect((item.id, item.payloadJson, item.attempts, item.reviewReason), ('q1', '{"a":1}', 2, null));

    // The immutability triggers exist after an upgrade too.
    await db.into(db.localCheckIns).insert(LocalCheckInsCompanion.insert(
          id: 'c',
          userId: 'user-1',
          companyId: 'company-1',
          jobId: 'j',
          deviceCode: 'ok',
          deviceAccepted: true,
          payloadJson: '{}',
          capturedAt: DateTime.utc(2026),
        ));
    await expectLater(
      db.update(db.localCheckIns).write(const LocalCheckInsCompanion(payloadJson: Value('{"x":1}'))),
      throwsA(anything),
    );
    await db.close();
  });

  test('evidence saved by v2 is untouched by the upgrade, and documents are frozen after it', () async {
    final schema = await verifier.schemaAt(2);
    final old = v2.DatabaseAtV2(schema.newConnection());
    final at = DateTime.utc(2026, 12).toIso8601String();
    await old.customStatement(
      'INSERT INTO local_check_ins (id, user_id, company_id, job_id, device_code, device_accepted, payload_json, captured_at) '
      "VALUES ('c1', 'user-1', 'company-1', 'j', 'ok', 1, '{\"a\":1}', '$at')",
    );
    await old.close();

    final db = AppDatabase(schema.newConnection());
    expect((await db.select(db.localCheckIns).getSingle()).payloadJson, '{"a":1}');
    final now = DateTime.utc(2026, 12, 17);
    await db.into(db.localDocuments).insert(LocalDocumentsCompanion.insert(
          id: 'd',
          userId: 'user-1',
          companyId: 'company-1',
          jobId: 'j',
          jobNumber: 'SL-1',
          state: LocalDocumentState.draft,
          fileName: 'COES.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 4,
          sha256: 'aa',
          createdAt: now,
          updatedAt: now,
        ));
    await expectLater(
      db.update(db.localDocuments).write(const LocalDocumentsCompanion(sha256: Value('bb'))),
      throwsA(anything),
    );
    await db.close();
  });
}
