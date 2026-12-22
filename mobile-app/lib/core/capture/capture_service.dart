import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:drift/drift.dart';
import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../database/app_database.dart';
import '../field/job_package_store.dart';
import '../field/local_evidence.dart';
import '../field/models/job_package.dart';
import '../field/rules/job_view.dart';
import '../field/user_scope.dart';
import '../logging/app_logger.dart';
import '../sync/network_status.dart';
import '../sync/queue_kinds.dart';
import '../sync/sync_queue.dart';
import '../time/server_clock.dart';
import '../time/site_time.dart';
import 'barcode_gateway.dart';
import 'camera_gateway.dart';
import 'jpeg_info.dart';
import 'local_work_store.dart';
import 'location_gateway.dart';
import 'location_policy.dart';
import 'originals_vault.dart';
import 'serial_rules.dart';
import 'storage_gateway.dart';

/// What is being photographed: one slot of one task in a downloaded package.
@immutable
class CaptureTarget {
  const CaptureTarget({required this.package, required this.task, required this.slot});

  final JobPackage package;
  final PackageTask task;
  final TaskSlot slot;

  /// Asset kind of the field API for this evidence type.
  String get kind => switch (task.evidenceType) {
        EvidenceTypes.selfie => 'selfie',
        EvidenceTypes.labelPhoto => 'label',
        EvidenceTypes.serialScan => 'serial_frame',
        _ => 'photo',
      };

  CameraFacing get defaultFacing => CameraFacing.parse(task.cameraDefault);

  String get label => slot.label.isNotEmpty ? slot.label : task.label;

  /// Set when the office returned this slot: the capture then belongs to the
  /// resubmission of that correction. The user's own note goes with M16.
  CorrectionContext? get correction {
    final issue = package.openCorrection(task.taskId);
    return issue == null || !issue.returns(slot.slotId)
        ? null
        : CorrectionContext(issueId: issue.issueId, reasonText: 'New capture for ${issue.reference}.');
  }
}

/// The correction answered by a capture.
@immutable
class CorrectionContext {
  const CorrectionContext({required this.issueId, required this.reasonText});

  final String issueId;
  final String reasonText;
}

/// Why a draft was not kept (`reason` of the capture event).
enum DiscardReason {
  retake('retake'),
  rescan('rescan'),
  noCodeFound('no_code_found'),
  duplicateAbandoned('duplicate_abandoned'),
  other('other');

  const DiscardReason(this.wire);

  final String wire;
}

enum CaptureFailure {
  /// Less than `StorageLimits.blockBelowBytes` is free.
  storageFull,

  /// The original could not be encrypted or recorded; nothing was saved.
  notSaved,
}

class CaptureException implements Exception {
  const CaptureException(this.failure);

  final CaptureFailure failure;

  @override
  String toString() => 'CaptureException(${failure.name})';
}

/// Capture pipeline of §0.7: shutter, frozen metadata, encrypted original,
/// draft, then "use" or "retake". Works the same online and offline; nothing
/// here talks to the server.
class CaptureService {
  CaptureService({
    required this._scope,
    required this._db,
    required this._queue,
    required this._vault,
    required this._storage,
    required this._serverClock,
    required this._network,
    required this._clock,
    required this._appVersion,
  })  : _evidence = LocalEvidenceStore(_db),
        _packages = JobPackageStore(_db),
        _work = LocalWorkStore(_db, clock: _clock);

  static final AppLogger _log = AppLogger('capture');
  static const Uuid _uuid = Uuid();

  final UserScope _scope;
  final AppDatabase _db;
  final SyncQueue _queue;
  final OriginalsVault _vault;
  final StorageGateway _storage;
  final ServerClock _serverClock;
  final NetworkStatus _network;
  final DateTime Function() _clock;
  final String _appVersion;
  final LocalEvidenceStore _evidence;
  final JobPackageStore _packages;
  final LocalWorkStore _work;

  Future<StorageLevel> storageLevel() async => StorageLimits.levelOf(await _storage.freeBytes());

  /// Takes the photo and stores it as an encrypted draft.
  ///
  /// Time, position, distance and drift are frozen when this is called, before
  /// the sensor is read. [location] is the latest snapshot shown on screen; a
  /// missing fix is recorded as missing. [onStill] runs while the camera's
  /// temporary file still exists (barcode decoding); the file is deleted
  /// before this method returns.
  Future<CaptureRecord> capture({
    required CaptureTarget target,
    required CameraSession camera,
    required LocationSnapshot? location,
    Future<void> Function(CameraStill still)? onStill,
  }) async {
    if (await storageLevel() == StorageLevel.full) throw const CaptureException(CaptureFailure.storageFull);
    final at = _clock();
    final drift = _serverClock.driftSeconds;
    final site = target.package.job.site;
    final evaluation = location == null
        ? null
        : evaluateLocation(location: location, pin: site?.pin, policy: target.task.locationPolicy, now: at);

    final still = await camera.takePicture();
    try {
      if (onStill != null) await onStill(still);
      final online = await _network.isOnline();
      final id = _uuid.v4();
      final digest = sha256.convert(still.bytes).toString();
      final size = jpegSize(still.bytes);
      final attempt = await _work.openAttempt(_scope, _queue, target, correction: target.correction);
      final metadata = <String, Object?>{
        'clientAssetId': id,
        'clientAttemptId': attempt.id,
        'slotId': target.slot.slotId,
        'kind': target.kind,
        'captureSource': target.task.isSerialScan ? 'scanner' : 'in_app_camera',
        'sha256': digest,
        'deviceCapturedAt': isoWithOffset(at),
        'siteTimezone': ?site?.timezone,
        'fix': location?.reading?.toWire(at),
        'locationPermission': ?location?.access.wire,
        'distanceMDevice': ?evaluation?.distanceM,
        'sitePinVersion': ?site?.pin?.versionNo,
        'jobVersion': target.package.materialVersion,
        'templateVersionId': ?target.package.job.template?.templateVersionId,
        'connectivity': online ? 'online' : 'offline',
        'cameraFacing': camera.facing.name,
        'width': ?size?.width,
        'height': ?size?.height,
        'mimeType': still.mimeType,
        'clockDriftS': ?drift,
        'appVersion': _appVersion,
      };
      final fileName = await _vault.write(id, still.bytes);
      try {
        await _db.into(_db.localCaptures).insert(LocalCapturesCompanion.insert(
              id: id,
              userId: _scope.userId,
              companyId: _scope.companyId,
              jobId: target.package.job.jobId,
              jobNumber: target.package.job.jobNumber,
              taskId: target.task.taskId,
              taskCode: target.task.code,
              slotId: target.slot.slotId,
              label: target.label,
              attemptId: attempt.id,
              kind: target.kind,
              state: LocalCaptureState.draft,
              fileName: Value(fileName),
              metadataJson: jsonEncode(metadata),
              sha256: digest,
              sizeBytes: still.bytes.length,
              mimeType: still.mimeType,
              capturedAt: at.toUtc(),
              siteTimezone: site?.timezone ?? '',
              updatedAt: at.toUtc(),
            ));
      } catch (_) {
        await _vault.delete(fileName);
        rethrow;
      }
      return (await _evidence.findCapture(_scope, id))!;
    } on CaptureException {
      rethrow;
    } catch (error, stackTrace) {
      _log.error('Original could not be stored', error.runtimeType, stackTrace);
      throw const CaptureException(CaptureFailure.notSaved);
    } finally {
      still.discardTemp();
    }
  }

  /// "Use photo": queues the upload. The attempt is submitted automatically
  /// once every required slot of the task has evidence.
  Future<void> accept(String captureId) => _db.transaction(() async {
        final capture = await _draft(captureId);
        await _queueCapture(capture);
        await _work.joinSubmission(_queue, capture);
        await _submitWhenCovered(capture.jobId, capture.taskId, capture.attemptId);
      });

  /// "Send again" for an item the server refused. The evidence counts as
  /// recorded again, which may complete its task.
  Future<void> resend(String itemId) => _db.transaction(() async {
        await _queue.requeueHeld(itemId);
        final serial = await (_db.select(_db.localSerials)..where((s) => s.id.equals(itemId))).getSingleOrNull();
        final capture = await _evidence.findCapture(_scope, serial?.sourceCaptureId ?? itemId);
        if (capture == null) return;
        await _submitWhenCovered(capture.row.jobId, capture.row.taskId, capture.row.attemptId);
      });

  /// "Retake" / "Rescan": deletes the draft original and queues the
  /// metadata-only event.
  Future<void> discard(String captureId, DiscardReason reason) async {
    final capture = await _draft(captureId);
    await _db.transaction(() => _markDiscarded(capture, reason));
    if (capture.fileName != null) await _vault.delete(capture.fileName!);
  }

  /// Decrypted original of this user, or null when it is no longer on the device.
  Future<Uint8List?> readOriginal(String captureId) async {
    final record = await _evidence.findCapture(_scope, captureId);
    final fileName = record?.row.fileName;
    if (fileName == null || !await _vault.exists(fileName)) return null;
    return _vault.read(fileName);
  }

  /// Saves a serial read from the draft frame [captureId] and queues both.
  /// [value] is normalised; pass [code] for a decoded value and
  /// [correctionReason] when the user typed it.
  Future<SerialRecord> saveSerial({
    required CaptureTarget target,
    required String captureId,
    required String value,
    DecodedCode? code,
    String? correctionReason,
    String? note,
  }) async {
    final id = _uuid.v4();
    final normalised = normaliseSerial(value);
    if (normalised.isEmpty) throw ArgumentError.value(value, 'value', 'serial is empty');
    final manual = code == null || normaliseSerial(code.value) != normalised;
    final lineId = target.slot.equipmentLineId ?? target.task.equipmentLineId;
    await _db.transaction(() async {
      final capture = await _draft(captureId);
      final capturedAt = (jsonDecode(capture.metadataJson) as Map<String, Object?>)['deviceCapturedAt']! as String;
      await _queueCapture(capture);
      await _db.into(_db.localSerials).insert(LocalSerialsCompanion.insert(
            id: id,
            userId: _scope.userId,
            companyId: _scope.companyId,
            jobId: capture.jobId,
            taskId: capture.taskId,
            slotId: capture.slotId,
            equipmentLineId: Value(lineId),
            value: normalised,
            decodedValue: Value(code?.value),
            symbology: Value(code?.symbology),
            decodeMethod: manual ? 'manual_correction' : code.decodeMethod,
            sourceCaptureId: capture.id,
            correctionReason: Value(manual ? correctionReason : null),
            note: Value(note),
            state: LocalSerialState.queued,
            capturedAt: capture.capturedAt,
            updatedAt: _clock().toUtc(),
          ));
      await _queue.enqueue(
        userId: _scope.userId,
        companyId: _scope.companyId,
        draft: QueueItemDraft(
          id: id,
          kind: QueueKinds.serial,
          label: capture.label,
          method: 'POST',
          path: '/field/tasks/${capture.taskId}/serials',
          payload: {
            'clientSerialId': id,
            'slotId': capture.slotId,
            'equipmentLineId': ?lineId,
            'value': normalised,
            'decodedValue': ?code?.value,
            'symbology': ?code?.symbology,
            'decodeMethod': manual ? 'manual_correction' : code.decodeMethod,
            'sourceClientAssetId': capture.id,
            if (manual) 'correctionReason': ?correctionReason,
            'note': ?note,
            'capturedAt': capturedAt,
          },
          jobId: capture.jobId,
          jobNumber: capture.jobNumber,
          taskId: capture.taskId,
          after: [QueueAfter(capture.id)],
          capturedAt: capture.capturedAt,
          priority: QueuePriority.serial,
        ),
      );
      await _work.joinSubmission(_queue, capture, serialId: id);
      await _submitWhenCovered(capture.jobId, capture.taskId, capture.attemptId);
    });
    final evidence = await _evidence.loadJob(_scope, target.package.job.jobId);
    return evidence.serials.firstWhere((s) => s.id == id);
  }

  /// "Rescan this panel" before the record was sent. Returns false, changing
  /// nothing, once it is on its way or on the server: from then on only a new
  /// scan that supersedes it is possible, and the old record is kept.
  Future<bool> withdrawSerial(String serialId) async {
    LocalCapture? discarded;
    final done = await _db.transaction(() async {
      final serial = await (_db.select(_db.localSerials)
            ..where((s) =>
                s.id.equals(serialId) & s.userId.equals(_scope.userId) & s.companyId.equals(_scope.companyId)))
          .getSingleOrNull();
      if (serial == null || serial.serverSerialId != null) return false;
      final frame = await _evidence.findCapture(_scope, serial.sourceCaptureId);
      if (frame?.queueItem?.state == QueueItemState.uploading) return false;
      if (!await _queue.cancelUnsent(serialId)) return false;
      await (_db.update(_db.localSerials)..where((s) => s.id.equals(serialId))).write(
        LocalSerialsCompanion(state: const Value(LocalSerialState.withdrawn), updatedAt: Value(_clock().toUtc())),
      );
      if (frame != null) {
        await _work.reopenAttempt(_queue, frame.row.attemptId);
        // A frame the server already has stays on record there.
        if (frame.row.serverAssetId == null && await _queue.cancelUnsent(frame.id)) {
          await _markDiscarded(frame.row, DiscardReason.rescan);
          discarded = frame.row;
        }
      }
      return true;
    });
    final fileName = discarded?.fileName;
    if (fileName != null) await _vault.delete(fileName);
    return done;
  }

  Future<LocalCapture> _draft(String captureId) async {
    final record = await _evidence.findCapture(_scope, captureId);
    if (record == null || record.row.state != LocalCaptureState.draft) {
      throw StateError('Capture is not a draft of this user');
    }
    return record.row;
  }

  Future<void> _queueCapture(LocalCapture capture) async {
    final attempt = await _work.ensureAttemptQueued(_scope, _queue, capture);
    await (_db.update(_db.localCaptures)..where((c) => c.id.equals(capture.id))).write(
      LocalCapturesCompanion(state: const Value(LocalCaptureState.queued), updatedAt: Value(_clock().toUtc())),
    );
    await _queue.enqueue(
      userId: _scope.userId,
      companyId: _scope.companyId,
      draft: QueueItemDraft(
        id: capture.id,
        kind: QueueKinds.asset,
        label: capture.label,
        method: 'POST',
        path: '/field/tasks/${capture.taskId}/assets',
        jobId: capture.jobId,
        jobNumber: capture.jobNumber,
        taskId: capture.taskId,
        after: [
          // A correction must be opened with its reason before anything is added to it.
          attempt.issueId == null ? QueueAfter.soft(attempt.id) : QueueAfter(attempt.id),
          for (final id in await _work.pendingArrivalIds(_scope, capture.jobId)) QueueAfter.soft(id),
        ],
        filePath: capture.fileName,
        sha256: capture.sha256,
        sizeBytes: capture.sizeBytes,
        capturedAt: capture.capturedAt,
        priority: QueuePriority.asset,
      ),
    );
  }

  Future<void> _markDiscarded(LocalCapture capture, DiscardReason reason) async {
    final metadata = jsonDecode(capture.metadataJson) as Map<String, Object?>;
    await (_db.update(_db.localCaptures)..where((c) => c.id.equals(capture.id))).write(
      LocalCapturesCompanion(
        state: const Value(LocalCaptureState.discarded),
        fileName: const Value(null),
        updatedAt: Value(_clock().toUtc()),
      ),
    );
    await _queue.enqueue(
      userId: _scope.userId,
      companyId: _scope.companyId,
      draft: QueueItemDraft(
        kind: QueueKinds.captureEvent,
        label: '${capture.label} (not used)',
        method: 'POST',
        path: '/field/tasks/${capture.taskId}/capture-events',
        payload: {
          'clientAssetId': capture.id,
          'type': 'discarded',
          'reason': reason.wire,
          'kind': capture.kind,
          'slotId': capture.slotId,
          'clientAttemptId': capture.attemptId,
          'sha256': capture.sha256,
          'deviceTime': isoWithOffset(_clock()),
          'deviceCapturedAt': metadata['deviceCapturedAt'],
          'fix': metadata['fix'],
          'appVersion': _appVersion,
        },
        jobId: capture.jobId,
        jobNumber: capture.jobNumber,
        taskId: capture.taskId,
        capturedAt: capture.capturedAt,
        priority: QueuePriority.captureEvent,
      ),
    );
  }

  Future<void> _submitWhenCovered(String jobId, String taskId, String attemptId) async {
    // A correction is sent by its resubmission, with the note that explains it.
    if ((await _work.attempt(attemptId))?.issueId != null) return;
    final stored = await _packages.load(_scope, jobId);
    if (stored == null) return;
    final view = buildJobView(stored, await _evidence.loadJob(_scope, jobId));
    if (view.task(taskId)?.isCoveredLocally ?? false) await _work.queueSubmission(_scope, _queue, attemptId);
  }
}
