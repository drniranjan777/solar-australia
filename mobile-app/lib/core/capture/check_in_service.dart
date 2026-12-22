import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:uuid/uuid.dart';

import '../database/app_database.dart';
import '../field/local_evidence.dart';
import '../field/models/job_package.dart';
import '../field/user_scope.dart';
import '../sync/network_status.dart';
import '../sync/queue_kinds.dart';
import '../sync/sync_queue.dart';
import '../time/server_clock.dart';
import '../time/site_time.dart';
import 'location_gateway.dart';
import 'location_policy.dart';

enum SiteReviewReason {
  pinIncorrect('pin_incorrect'),
  gpsUnreliable('gps_unreliable'),
  other('other');

  const SiteReviewReason(this.wire);

  final String wire;
}

/// The job has no confirmed pin, so an arrival cannot be recorded.
class NoSitePinException implements Exception {
  const NoSitePinException();

  @override
  String toString() => 'NoSitePinException';
}

/// Site check-in (M06) and site review requests (M09).
///
/// One arrival has one client id ([newArrivalId]) shared by its review
/// requests and its check-in. The server links them by that id and needs the
/// request first, so the queue sends it first.
class CheckInService {
  CheckInService({
    required this._scope,
    required this._db,
    required this._queue,
    required this._serverClock,
    required this._network,
    required this._clock,
  });

  /// Length limits of a review note, from the field API.
  static const int noteMinLength = 10;
  static const int noteMaxLength = 500;

  static const Uuid _uuid = Uuid();

  final UserScope _scope;
  final AppDatabase _db;
  final SyncQueue _queue;
  final ServerClock _serverClock;
  final NetworkStatus _network;
  final DateTime Function() _clock;

  String newArrivalId() => _uuid.v4();

  static PackageTask? arrivalTask(JobPackage package) =>
      package.tasks.where((t) => t.isLocationCheck && t.required).firstOrNull;

  /// Limits for the arrival: the CHK-01 task's own, else the package defaults.
  static LocationPolicy policyFor(JobPackage package) =>
      arrivalTask(package)?.locationPolicy ?? package.captureDefaults.location;

  /// Live evaluation for the check-in screen.
  LocationEvaluation evaluate(JobPackage package, LocationSnapshot location) => evaluateLocation(
        location: location,
        pin: package.job.site?.pin,
        policy: policyFor(package),
        now: _clock(),
      );

  /// Site review already raised for [arrivalId], if any.
  Future<LocalSiteReview?> reviewFor(String arrivalId) => (_db.select(_db.localSiteReviews)
        ..where((r) =>
            r.checkInId.equals(arrivalId) & r.userId.equals(_scope.userId) & r.companyId.equals(_scope.companyId))
        ..limit(1))
      .getSingleOrNull();

  /// Records the arrival exactly as measured, passing or not, and queues it.
  Future<CheckInRecord> checkIn({
    required JobPackage package,
    required String arrivalId,
    required LocationSnapshot location,
  }) async {
    final job = package.job;
    final pin = job.site?.pin;
    if (pin == null) throw const NoSitePinException();
    final at = _clock();
    final drift = _serverClock.driftSeconds;
    final evaluation = evaluate(package, location);
    final online = await _network.isOnline();
    final payload = {
      'clientCheckInId': arrivalId,
      'fix': location.reading?.toWire(at),
      'locationPermission': location.access.wire,
      'deviceTime': isoWithOffset(at),
      'distanceMDevice': ?evaluation.distanceM,
      'sitePinVersionId': pin.pinVersionId,
      'jobVersion': package.materialVersion,
      'connectivity': online ? 'online' : 'offline',
      'clockDriftS': ?drift,
      'visitId': ?job.visit?.visitId,
    };
    return _db.transaction(() async {
      final review = await reviewFor(arrivalId);
      // As on the server: a review request rescues poor or distant readings, never a simulated one.
      final accepted = evaluation.isOk || (review != null && evaluation.code != LocationCode.mockLocation);
      final row = await _db.into(_db.localCheckIns).insertReturning(LocalCheckInsCompanion.insert(
            id: arrivalId,
            userId: _scope.userId,
            companyId: _scope.companyId,
            jobId: job.jobId,
            taskId: Value(arrivalTask(package)?.taskId),
            deviceCode: evaluation.code.name,
            deviceAccepted: accepted,
            distanceM: Value(evaluation.distanceM),
            accuracyM: Value(evaluation.accuracyM),
            payloadJson: jsonEncode(payload),
            capturedAt: at.toUtc(),
          ));
      await _queue.enqueue(
        userId: _scope.userId,
        companyId: _scope.companyId,
        draft: QueueItemDraft(
          id: arrivalId,
          kind: QueueKinds.checkIn,
          label: 'Site check-in',
          method: 'POST',
          path: '/field/jobs/${job.jobId}/check-ins',
          payload: payload,
          jobId: job.jobId,
          jobNumber: job.jobNumber,
          taskId: arrivalTask(package)?.taskId,
          after: [if (review != null) QueueAfter.soft(review.id)],
          capturedAt: at,
          priority: QueuePriority.checkIn,
        ),
      );
      return CheckInRecord(row: row, review: review, queueItem: await _queue.findById(arrivalId));
    });
  }

  /// "Request site review" for an arrival that is not checked in yet.
  Future<LocalSiteReview> requestSiteReview({
    required JobPackage package,
    required String arrivalId,
    required SiteReviewReason reason,
    required String note,
    required LocationSnapshot location,
  }) async {
    final text = note.trim();
    if (text.length < noteMinLength || text.length > noteMaxLength) {
      throw ArgumentError.value(note.length, 'note', 'must have $noteMinLength to $noteMaxLength characters');
    }
    final id = _uuid.v4();
    final at = _clock();
    final job = package.job;
    final evaluation = evaluate(package, location);
    final online = await _network.isOnline();
    return _db.transaction(() async {
      final row = await _db.into(_db.localSiteReviews).insertReturning(LocalSiteReviewsCompanion.insert(
            id: id,
            userId: _scope.userId,
            companyId: _scope.companyId,
            jobId: job.jobId,
            checkInId: Value(arrivalId),
            reason: reason.wire,
            createdAt: at.toUtc(),
          ));
      await _queue.enqueue(
        userId: _scope.userId,
        companyId: _scope.companyId,
        draft: QueueItemDraft(
          id: id,
          kind: QueueKinds.siteReview,
          label: 'Site review request',
          method: 'POST',
          path: '/field/jobs/${job.jobId}/site-review-requests',
          payload: {
            'clientRequestId': id,
            'reason': reason.wire,
            'note': text,
            'fix': location.reading?.toWire(at),
            'distanceMDevice': ?evaluation.distanceM,
            'sitePinVersionId': ?job.site?.pin?.pinVersionId,
            'deviceTime': isoWithOffset(at),
            'checkInClientId': arrivalId,
            'connectivity': online ? 'online' : 'offline',
          },
          jobId: job.jobId,
          jobNumber: job.jobNumber,
          capturedAt: at,
          priority: QueuePriority.siteReview,
        ),
      );
      return row;
    });
  }
}
