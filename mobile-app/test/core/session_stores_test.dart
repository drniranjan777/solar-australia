import 'dart:async';

import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/database/app_database.dart';
import 'package:solara_field/core/network/api_client.dart';
import 'package:solara_field/core/network/api_error.dart';
import 'package:solara_field/core/network/session.dart';
import 'package:solara_field/core/network/token_refresh.dart';
import 'package:solara_field/core/storage/token_store.dart';
import 'package:solara_field/core/sync/queue_refresh_lock.dart';
import 'package:solara_field/core/sync/sync_queue.dart';

import '../support/fakes.dart';

/// Secure storage whose next write waits, as a busy keystore does.
class _SlowStore extends InMemorySecureStore {
  Completer<void>? writing;
  final Completer<void> finish = Completer<void>();

  @override
  Future<void> write(String key, String value) async {
    final started = writing;
    if (started != null && !started.isCompleted) {
      started.complete();
      await finish.future;
    }
    await super.write(key, value);
  }
}

/// The app and the background task: two token stores over one secure storage,
/// and one API that accepts every refresh token only once.
void main() {
  late _SlowStore secure;
  late AppDatabase db;
  late String validRefresh;
  late int refreshes;
  final now = DateTime.utc(2026, 12, 17, 9);

  setUp(() {
    secure = _SlowStore();
    db = AppDatabase(NativeDatabase.memory());
    validRefresh = 'refresh-0';
    refreshes = 0;
  });
  tearDown(() => db.close());

  Future<RefreshedTokens> refresh(String token) async {
    await Future<void>.delayed(const Duration(milliseconds: 20));
    if (token != validRefresh) {
      throw ApiError.fromResponse(401, {'code': 'REFRESH_INVALID', 'requestId': 'r'});
    }
    refreshes++;
    validRefresh = 'refresh-$refreshes';
    return RefreshedTokens(accessToken: 'access-$refreshes', expiresIn: 900, refreshToken: validRefresh);
  }

  SessionManager manager(String owner) => SessionManager(
        tokenStore: TokenStore(secure),
        refresh: refresh,
        lock: QueueRefreshLock(SyncQueue(db, clock: () => now), owner),
        storeLock: QueueRefreshLock.store(SyncQueue(db, clock: () => now), owner),
        clock: () => now,
      );

  Future<void> signIn(SessionManager sessions, {String user = 'user-1', int expiresIn = 900}) => sessions.start(
        accessToken: 'access-0',
        expiresIn: expiresIn,
        refreshToken: 'refresh-0',
        userId: user,
        rememberMe: true,
      );

  test('the app takes over tokens that the background task rotated', () async {
    final app = manager('foreground');
    await signIn(app);
    final background = manager('background');
    await background.refresh();

    final ended = <SessionEndReason>[];
    app.onSessionEnded.listen(ended.add);
    expect((await app.refresh()).accessToken, 'access-1');
    expect(refreshes, 1, reason: 'the stored tokens are used, the spent one is not sent again');
    await pumpEventQueue();
    expect(ended, isEmpty);
  });

  test('both refreshing at once spend each token once and stay signed in', () async {
    final app = manager('foreground');
    await signIn(app, expiresIn: 1);
    final background = manager('background');
    await background.current();

    final results = await Future.wait([app.refresh(), background.refresh()]);
    expect(refreshes, 1);
    expect(results.map((s) => s.refreshToken).toSet(), {'refresh-1'});
  });

  group('a background refresh that is answered late', () {
    Future<(SessionManager, Future<StoredSession>)> refreshing() async {
      final app = manager('foreground');
      await signIn(app);
      final background = manager('background');
      await background.current();
      final pending = background.refresh();
      await Future<void>.delayed(const Duration(milliseconds: 10));
      expect(refreshes, 0, reason: 'the answer is still on its way');
      return (app, pending);
    }

    test('does not bring back a session that was signed out', () async {
      final (app, pending) = await refreshing();
      final answered = expectLater(pending, throwsA(isA<SessionEndedException>()));
      await app.end(SessionEndReason.signedOut);
      await answered;
      expect(await TokenStore(secure).read(), isNull);
    });

    test('does not replace the session of the next user', () async {
      final (app, pending) = await refreshing();
      await app.end(SessionEndReason.signedOut);
      await app.start(
        accessToken: 'access-b',
        expiresIn: 900,
        refreshToken: 'refresh-b',
        userId: 'user-2',
        rememberMe: true,
      );
      expect((await pending).userId, 'user-2');
      expect((await TokenStore(secure).read())!.refreshToken, 'refresh-b');
    });

    test('does not write over a sign-out that comes while it is being stored', () async {
      final app = manager('foreground');
      await signIn(app);
      final background = manager('background');
      final storing = secure.writing = Completer<void>();
      final pending = background.refresh();
      await storing.future;
      final signedOut = app.end(SessionEndReason.signedOut);
      await Future<void>.delayed(const Duration(milliseconds: 50));
      secure.finish.complete();
      await pending;
      await signedOut;
      expect(await TokenStore(secure).read(), isNull);
    });
  });

  test('coming back to the app reads the stored session again', () async {
    final app = manager('foreground');
    await signIn(app);
    await manager('background').refresh();
    await app.syncWithStore();
    expect((await app.current())!.accessToken, 'access-1');
  });

  test('a session that the background task found revoked ends in the app too', () async {
    final app = manager('foreground');
    await signIn(app);
    await manager('background').end(SessionEndReason.deviceRevoked);
    final ended = expectLater(app.onSessionEnded, emits(SessionEndReason.sessionExpired));
    expect(await app.syncWithStore(), isNull);
    await ended;
  });

  test('a late 401 of the previous user does not end the new session', () async {
    final sessions = manager('foreground');
    await signIn(sessions);
    final adapter = FakeHttpAdapter();
    final client = ApiClient(createApiDio(
      config: testConfig,
      appInfo: testAppInfo,
      installationId: () async => 'install-1',
      sessions: sessions,
      adapter: adapter,
    ));
    adapter.handler = (_) async {
      await sessions.start(
        accessToken: 'access-b',
        expiresIn: 900,
        refreshToken: 'refresh-b',
        userId: 'user-2',
        rememberMe: true,
      );
      return FakeResponse.error(401, 'SESSION_REVOKED');
    };
    await expectLater(client.getJson('/x'), throwsA(isA<ApiError>()));
    expect((await sessions.current())?.userId, 'user-2');
  });

  test('a 401 page of a public network does not end the session', () async {
    final sessions = manager('foreground');
    await signIn(sessions);
    final client = ApiClient(createApiDio(
      config: testConfig,
      appInfo: testAppInfo,
      installationId: () async => 'install-1',
      sessions: sessions,
      adapter: FakeHttpAdapter((_) => const FakeResponse(401, 'Sign in to the hotel network')),
    ));
    await expectLater(client.getJson('/x'), throwsA(isA<ApiError>()));
    expect(await sessions.current(), isNotNull);
    expect(await probeApiHealth(client, const Duration(seconds: 1)), isFalse);
  });
}
