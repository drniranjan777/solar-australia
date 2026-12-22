import 'dart:async';

import 'package:flutter/foundation.dart';

import '../logging/app_logger.dart';
import '../network/api_error.dart';
import 'field_api.dart';
import 'job_package_store.dart';
import 'models/field_feeds.dart';
import 'models/job_package.dart';
import 'user_scope.dart';

/// Outcome of a package refresh. The stored copy stays usable in every case
/// except [removed].
enum PackageRefresh {
  updated,
  notModified,

  /// No connection; the stored copy is shown as is.
  offline,

  /// The job is no longer assigned to this user (404); the copy was removed.
  /// Captures already taken stay in the sync queue.
  removed,
  failed,
}

@immutable
class PackageRefreshResult {
  const PackageRefreshResult(this.outcome, [this.error]);

  final PackageRefresh outcome;
  final ApiError? error;

  bool get isReady => outcome == PackageRefresh.updated || outcome == PackageRefresh.notModified;
}

enum PrepareState { waiting, downloading, ready, failed }

/// Progress of "Prepare offline jobs" (M42), by job id in request order.
@immutable
class PrepareProgress {
  const PrepareProgress(this.states, [this.errors = const {}]);

  final Map<String, PrepareState> states;
  final Map<String, ApiError> errors;

  int get ready => states.values.where((s) => s == PrepareState.ready).length;

  bool get isFinished => states.values.every((s) => s == PrepareState.ready || s == PrepareState.failed);
}

/// Downloads job packages and keeps them for offline use.
class JobPackageRepository {
  JobPackageRepository({required this._api, required this._store, required this._scope, required this._clock});

  static final AppLogger _log = AppLogger('job-package');

  final FieldApi _api;
  final JobPackageStore _store;
  final UserScope _scope;
  final DateTime Function() _clock;
  final Map<String, Future<PackageRefreshResult>> _inflight = {};

  Stream<StoredPackage?> watch(String jobId) => _store.watch(_scope, jobId);

  Future<StoredPackage?> load(String jobId) => _store.load(_scope, jobId);

  Stream<Map<String, SavedPackageInfo>> watchSaved() => _store.watchSaved(_scope);

  /// Ids of the jobs saved on this device.
  Future<Set<String>> savedIds() => _store.savedIds(_scope);

  /// Conditional download with `If-None-Match`. Concurrent calls for one job share a request.
  Future<PackageRefreshResult> refresh(String jobId, {required PackageTrigger trigger}) =>
      _inflight[jobId] ??= _refresh(jobId, trigger).whenComplete(() {
        // A block: returning the removed future would make it wait for itself.
        _inflight.remove(jobId);
      });

  Future<PackageRefreshResult> _refresh(String jobId, PackageTrigger trigger) async {
    try {
      final etag = await _store.etag(_scope, jobId);
      final answer = await _api.package(jobId, trigger: trigger, etag: etag);
      switch (answer) {
        case PackageNotModified():
          await _store.markChecked(_scope, jobId, _clock());
          return const PackageRefreshResult(PackageRefresh.notModified);
        case PackageBody(:final json, etag: final newTag):
          // Read it fully before replacing the working copy.
          JobPackage.fromJson(json);
          await _store.save(_scope, json, etag: newTag, now: _clock());
          return const PackageRefreshResult(PackageRefresh.updated);
      }
    } on ApiError catch (error) {
      if (error.statusCode == 404) {
        await _store.remove(_scope, jobId);
        return PackageRefreshResult(PackageRefresh.removed, error);
      }
      return PackageRefreshResult(error.isNetworkProblem ? PackageRefresh.offline : PackageRefresh.failed, error);
    } on FormatException catch (error) {
      _log.warning('Job package could not be read: ${error.message}');
      return PackageRefreshResult(PackageRefresh.failed, ApiError.invalidResponse(error.message));
    }
  }

  /// Marks stored copies stale from the versions in a job list.
  Future<void> noteListVersions(Iterable<JobListItem> items) =>
      _store.recordServerVersions(_scope, {for (final i in items) i.jobId: i.packageVersion});

  /// Downloads several packages, two at a time, reporting progress. The
  /// stream ends when every job is ready or failed; cancelling it stops
  /// further downloads.
  Stream<PrepareProgress> prepareOffline(List<String> jobIds, {int parallel = 2}) {
    late final StreamController<PrepareProgress> out;
    var cancelled = false;
    final states = {for (final id in jobIds) id: PrepareState.waiting};
    final errors = <String, ApiError>{};
    final pending = List.of(states.keys);

    void emit() {
      if (!cancelled) out.add(PrepareProgress(Map.of(states), Map.of(errors)));
    }

    Future<void> worker() async {
      while (pending.isNotEmpty && !cancelled) {
        final id = pending.removeAt(0);
        states[id] = PrepareState.downloading;
        emit();
        final result = await refresh(id, trigger: PackageTrigger.prepareOffline);
        states[id] = result.isReady ? PrepareState.ready : PrepareState.failed;
        if (result.error != null) errors[id] = result.error!;
        emit();
      }
    }

    out = StreamController<PrepareProgress>(
      onListen: () async {
        emit();
        await Future.wait([for (var i = 0; i < parallel; i++) worker()]);
        if (!cancelled) await out.close();
      },
      onCancel: () => cancelled = true,
    );
    return out.stream;
  }
}
