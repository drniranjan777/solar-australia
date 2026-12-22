import '../logging/app_logger.dart';
import '../network/session.dart';
import 'sync_queue.dart';

/// Locks of the session, kept in the encrypted store, which the app and the
/// background task share.
class QueueRefreshLock implements RefreshLock {
  /// Held for one refresh: longer than its connect and answer limits together.
  QueueRefreshLock(this._queue, this._owner)
      : _key = 'session-refresh',
        _duration = const Duration(minutes: 1);

  /// Held only while the stored session is compared and changed.
  QueueRefreshLock.store(this._queue, this._owner)
      : _key = 'session-store',
        _duration = const Duration(seconds: 10);

  static final AppLogger _log = AppLogger('refresh-lock');

  final SyncQueue _queue;
  final String _owner;
  final String _key;
  final Duration _duration;

  @override
  Future<bool> acquire() async {
    try {
      return await _queue.acquireLease(_key, _owner, _duration);
    } catch (error) {
      // Better an unprotected refresh than a user locked out by the lock itself.
      _log.warning('Refresh lock not available', error.runtimeType);
      return true;
    }
  }

  @override
  Future<void> release() async {
    try {
      await _queue.releaseLease(_key, _owner);
    } catch (error) {
      _log.warning('Refresh lock not released', error.runtimeType);
    }
  }
}
