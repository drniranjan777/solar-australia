import 'dart:convert';

import 'package:flutter/foundation.dart';

import '../database/app_database.dart';
import '../logging/app_logger.dart';
import '../network/api_client.dart';
import '../network/api_error.dart';
import 'backoff.dart';
import 'sync_queue.dart';

/// Result of sending one queue item.
sealed class QueueItemOutcome {
  const QueueItemOutcome();
}

/// The server acknowledged the item. [reviewReason] is set when it keeps the
/// item for restricted review (HTTP 202); the item then reads "Held for review".
final class ItemSynced extends QueueItemOutcome {
  const ItemSynced({this.reviewReason});

  final String? reviewReason;
}

/// A temporary problem (no connection, server error, expired session); the
/// item is kept and retried.
final class ItemRetryLater extends QueueItemOutcome {
  const ItemRetryLater(this.error);

  final ApiError error;
}

/// The server rejected the item; it is held for review and not retried.
final class ItemRejected extends QueueItemOutcome {
  const ItemRejected({required this.code, required this.message});

  final String code;
  final String message;
}

/// Holds only what the API itself refused. Anything else keeps the item queued:
/// a proxy, a public network or a wrong device date must never end an upload.
/// Errors raised by the app about the item itself have no HTTP status.
QueueItemOutcome outcomeOf(ApiError error) =>
    error.refusedByApi || error.kind == ApiErrorKind.client && error.statusCode == null
        ? ItemRejected(code: error.code, message: error.userMessage)
        : ItemRetryLater(error);

/// Sends one kind of queue item. Implementations must not throw.
abstract interface class QueueItemHandler {
  Future<QueueItemOutcome> send(QueueItem item);
}

/// What a sync run did.
@immutable
class SyncRunReport {
  const SyncRunReport({
    this.attempted = 0,
    this.synced = 0,
    this.failed = 0,
    this.held = 0,
    this.stoppedOffline = false,
    this.sessionEnded = false,
    this.busyElsewhere = false,
    this.syncedJobIds = const {},
  });

  final int attempted;
  final int synced;
  final int failed;
  final int held;

  /// The run stopped because the server could not be reached.
  final bool stoppedOffline;

  /// The run stopped because the session ended or belongs to someone else.
  final bool sessionEnded;

  /// Another engine (the background task) is sending this queue right now.
  final bool busyElsewhere;

  /// Jobs whose package should be refreshed, because the server state changed.
  final Set<String> syncedJobIds;
}

/// Processes the outbox of one user.
abstract interface class QueueProcessor {
  Future<SyncRunReport> run({required String userId, String? companyId, bool ignoreBackoff = false});
}

/// Sends a stored JSON request (`method`, `path`, payload) with the item id as
/// its `Idempotency-Key`, so a retry after a lost response is applied once.
class JsonRequestHandler implements QueueItemHandler {
  JsonRequestHandler(this._client);

  final ApiClient _client;

  @override
  Future<QueueItemOutcome> send(QueueItem item) async {
    try {
      final body = item.payloadJson == null ? null : jsonDecode(item.payloadJson!);
      final answer = await _client
          .forOwner(item.userId, item.companyId)
          .send(item.method, item.path, body: body, headers: {'Idempotency-Key': item.id});
      // A web page with status 200 is not an acknowledgement.
      if (answer is String && answer.isNotEmpty) throw ApiError.invalidResponse('expected JSON');
      return const ItemSynced();
    } on ApiError catch (error) {
      return outcomeOf(error);
    } on FormatException catch (error) {
      return ItemRejected(code: 'INVALID_PAYLOAD', message: 'The saved item could not be read (${error.message}).');
    }
  }
}

/// Runs due items through their handlers, applying exponential backoff to
/// failures. Only one run is active at a time; concurrent callers for the same
/// user and company share it, anyone else waits for it to end.
class SyncEngine implements QueueProcessor {
  SyncEngine({
    required this._queue,
    required this._handlers,
    this._backoff = const ExponentialBackoff(),
    this._owner = 'foreground',
    this._canReachServer,
    this._isSignedIn,
    this._cancelRequests,
    this._repairQueue,
    DateTime Function()? clock,
  }) : _clock = clock ?? DateTime.now;

  static final AppLogger _log = AppLogger('sync');

  final SyncQueue _queue;
  final Map<String, QueueItemHandler> _handlers;
  final ExponentialBackoff _backoff;
  final DateTime Function() _clock;

  /// Name of this engine's lease on the queue.
  final String _owner;

  /// Longer than one 5 MiB part on a slow mobile connection. The foreground
  /// app always gets its own lease back immediately after a restart.
  static const Duration _leaseDuration = Duration(minutes: 3);

  /// Asks the API itself (`/health`), not only the device, for a connection.
  final Future<bool> Function()? _canReachServer;

  /// Whether the stored session is the one this run was started for.
  final Future<bool> Function(String userId, String? companyId)? _isSignedIn;

  /// Breaks off the request under way; its item goes back to the queue.
  final void Function()? _cancelRequests;

  /// Frees items that an earlier version left waiting for nothing.
  final Future<void> Function(String userId)? _repairQueue;

  Future<SyncRunReport>? _running;
  (String, String?)? _runningFor;
  int _stops = 0;

  bool get isRunning => _running != null;

  @override
  Future<SyncRunReport> run({required String userId, String? companyId, bool ignoreBackoff = false}) {
    if (_stops > 0) return Future.value(const SyncRunReport(sessionEnded: true));
    final running = _running;
    if (running != null) {
      if (_runningFor == (userId, companyId)) return running;
      Future<SyncRunReport> next() => run(userId: userId, companyId: companyId, ignoreBackoff: ignoreBackoff);
      return running.then((_) => next(), onError: (Object _) => next());
    }
    late final Future<SyncRunReport> future;
    future = _run(userId, companyId, ignoreBackoff).whenComplete(() {
      _running = null;
      _runningFor = null;
    });
    _running = future;
    _runningFor = (userId, companyId);
    return future;
  }

  /// Ends the current run, waits until nothing is being sent any more, then
  /// performs [action] while no new run can start. Used to change the session.
  Future<T> whileStopped<T>(Future<T> Function() action) async {
    _stops++;
    try {
      final running = _running;
      if (running != null) {
        _cancelRequests?.call();
        try {
          await running;
        } catch (error) {
          _log.warning('Sync run ended with an error', error.runtimeType);
        }
      }
      return await action();
    } finally {
      _stops--;
    }
  }

  Future<bool> _reachable() async {
    try {
      return await _canReachServer?.call() ?? false;
    } catch (error) {
      _log.warning('Reachability check failed', error.runtimeType);
      return false;
    }
  }

  Future<bool> _sessionGone(String userId, String? companyId) async =>
      _stops > 0 || _isSignedIn != null && !await _isSignedIn(userId, companyId);

  Future<SyncRunReport> _run(String userId, String? companyId, bool ignoreBackoff) async {
    if (!await _queue.acquireLease(userId, _owner, _leaseDuration)) return const SyncRunReport(busyElsewhere: true);
    try {
      return await _drain(userId, companyId, ignoreBackoff);
    } finally {
      await _queue.releaseLease(userId, _owner);
    }
  }

  Future<SyncRunReport> _drain(String userId, String? companyId, bool ignoreBackoff) async {
    await _queue.recoverInterrupted(userId);
    await _queue.releaseUnrefused(userId);
    await _repairQueue?.call(userId);
    var synced = 0, failed = 0, held = 0;
    var stoppedOffline = false, sessionEnded = false;
    final tried = <String>{};
    final syncedJobs = <String>{};
    var probed = _canReachServer == null;

    // Ask again after every item: an acknowledgement releases its dependants
    // and new captures may have been queued meanwhile.
    while (!stoppedOffline && !sessionEnded) {
      final due = await _queue.dueItems(
        userId: userId,
        companyId: companyId,
        ignoreBackoff: ignoreBackoff,
        limit: tried.length + 1,
      );
      final item = due.where((i) => !tried.contains(i.id)).firstOrNull;
      if (item == null) break;
      if (await _sessionGone(userId, companyId)) {
        sessionEnded = true;
        break;
      }
      if (!probed) {
        // A network without the API behind it (public Wi-Fi sign-in, a wrong
        // device date) must not touch the items.
        probed = true;
        if (!await _reachable()) {
          stoppedOffline = true;
          break;
        }
      }
      tried.add(item.id);
      await _queue.acquireLease(userId, _owner, _leaseDuration);

      switch (await _send(item)) {
        case ItemSynced(:final reviewReason):
          await _queue.markSynced(item.id, reviewReason: reviewReason);
          synced++;
          if (item.jobId != null) syncedJobs.add(item.jobId!);
        case ItemRejected(:final code, :final message):
          await _queue.markHeld(item.id, code: code, message: message);
          held++;
        case ItemRetryLater(:final error) when _stops > 0:
          await _queue.markDeferred(item.id, code: error.code);
          sessionEnded = true;
        case ItemRetryLater(:final error) when error.serverNotReached:
          if (await _reachable()) {
            // Only this request got stuck: let the others pass.
            await _fail(item, error.code, 'Sending was interrupted. It will be tried again.');
            failed++;
          } else {
            await _queue.markDeferred(item.id, code: error.code);
            stoppedOffline = true;
          }
        case ItemRetryLater(:final error) when error.kind == ApiErrorKind.unauthorised:
          await _queue.markDeferred(item.id, code: error.code);
          sessionEnded = true;
        case ItemRetryLater(:final error):
          await _fail(item, error.code, error.userMessage);
          failed++;
      }
    }

    if (!stoppedOffline && !sessionEnded) {
      // Nothing was sent although something is waiting: not a completed sync.
      if (tried.isNotEmpty || !await _queue.hasUnsent(userId, companyId: companyId)) {
        await _queue.recordRunCompleted(userId, synced: synced, failed: failed, held: held);
      }
      await _queue.purge();
    }
    return SyncRunReport(
      attempted: tried.length,
      synced: synced,
      failed: failed,
      held: held,
      stoppedOffline: stoppedOffline,
      sessionEnded: sessionEnded,
      syncedJobIds: syncedJobs,
    );
  }

  Future<void> _fail(QueueItem item, String code, String message) => _queue.markFailed(
        item.id,
        code: code,
        message: message,
        nextAttemptAt: _clock().toUtc().add(_backoff.delayFor(item.attempts + 1)),
      );

  Future<QueueItemOutcome> _send(QueueItem item) async {
    final handler = _handlers[item.kind];
    if (handler == null) {
      return const ItemRejected(
        code: 'UNSUPPORTED_ITEM',
        message: 'This version of the app cannot send this item. Update the app to continue.',
      );
    }
    await _queue.markUploading(item.id);
    try {
      return await handler.send(item);
    } catch (error, stackTrace) {
      _log.error('Handler for ${item.kind} threw', error, stackTrace);
      return const ItemRetryLater(
        ApiError(kind: ApiErrorKind.invalidResponse, code: 'CLIENT_ERROR', message: 'The item could not be sent. It will be retried.'),
      );
    }
  }
}
