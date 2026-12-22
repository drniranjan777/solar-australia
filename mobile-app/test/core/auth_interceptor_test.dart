import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/network/api_client.dart';
import 'package:solara_field/core/network/api_error.dart';
import 'package:solara_field/core/network/session.dart';
import 'package:solara_field/core/network/token_refresh.dart';
import 'package:solara_field/core/storage/token_store.dart';

import '../support/fakes.dart';

/// Real Dio stack (device headers + auth interceptor + session manager) over a
/// fake HTTP adapter.
class _Harness {
  _Harness() {
    sessions = SessionManager(
      tokenStore: tokens,
      refresh: (refreshToken) => requestTokenRefresh(client, refreshToken),
      clock: () => now,
    );
    final dio = createApiDio(
      config: testConfig,
      appInfo: testAppInfo,
      installationId: () async => 'install-1',
      sessions: sessions,
      adapter: adapter,
    );
    client = ApiClient(dio);
  }

  final secure = InMemorySecureStore();
  late final TokenStore tokens = TokenStore(secure);
  final adapter = FakeHttpAdapter();
  late final SessionManager sessions;
  late final ApiClient client;
  DateTime now = DateTime.utc(2026, 12, 17, 9);

  Future<void> signIn({Duration expiresIn = const Duration(minutes: 15)}) => sessions.start(
        accessToken: 'access-1',
        expiresIn: expiresIn.inSeconds,
        refreshToken: 'refresh-1',
        userId: 'user-1',
        rememberMe: true,
      );
}

FakeResponse _refreshed(String access, String refresh) =>
    FakeResponse(200, {'accessToken': access, 'expiresIn': 900, 'refreshToken': refresh});

void main() {
  test('adds the bearer token, device id and app headers', () async {
    final h = _Harness();
    await h.signIn();
    h.adapter.handler = (request) => FakeResponse(200, meJson());

    await h.client.getJson('/auth/me');

    final request = h.adapter.requests.single;
    expect(request.authorization, 'Bearer access-1');
    expect(request.headers['X-Device-Id'], 'install-1');
    expect(request.headers['X-App-Version'], '1.0.0+7');
    expect(request.headers['X-Requested-With'], 'solara');
  });

  test('public endpoints are sent without a token', () async {
    final h = _Harness();
    await h.signIn();
    h.adapter.handler = (request) => const FakeResponse(202);

    await h.client.postNoContent('/auth/password/forgot', authenticated: false, body: {'login': 'x'});

    expect(h.adapter.requests.single.authorization, isNull);
    expect(h.adapter.requests.single.headers['Idempotency-Key'], isNotNull);
  });

  test('authenticated calls without a session fail without a request', () async {
    final h = _Harness();
    await expectLater(
      h.client.getJson('/auth/me'),
      throwsA(isA<ApiError>().having((e) => e.kind, 'kind', ApiErrorKind.unauthorised)),
    );
    expect(h.adapter.requests, isEmpty);
  });

  test('concurrent TOKEN_EXPIRED responses share one refresh and each retry once', () async {
    final h = _Harness();
    await h.signIn();
    final refreshGate = Completer<void>();
    h.adapter.handler = (request) async {
      if (request.path == '/auth/refresh') {
        await refreshGate.future;
        return _refreshed('access-2', 'refresh-2');
      }
      if (request.authorization == 'Bearer access-1') return FakeResponse.error(401, 'TOKEN_EXPIRED');
      return FakeResponse(200, {'path': request.path});
    };

    final first = h.client.getJson('/field/home');
    final second = h.client.getJson('/field/jobs');
    final third = h.client.getJson('/field/notifications');
    // Let all three fail with 401 and queue behind the single refresh.
    await Future<void>.delayed(const Duration(milliseconds: 20));
    refreshGate.complete();

    final results = await Future.wait([first, second, third]);
    expect(results.map((r) => r['path']), ['/field/home', '/field/jobs', '/field/notifications']);
    expect(h.adapter.to('/auth/refresh'), hasLength(1));
    expect(h.adapter.to('/auth/refresh').single.json['refreshToken'], 'refresh-1');
    for (final path in ['/field/home', '/field/jobs', '/field/notifications']) {
      final attempts = h.adapter.to(path);
      expect(attempts, hasLength(2), reason: path);
      expect(attempts.last.authorization, 'Bearer access-2');
    }

    final stored = await h.tokens.read();
    expect(stored!.accessToken, 'access-2');
    expect(stored.refreshToken, 'refresh-2', reason: 'rotated refresh token is saved');
  });

  test('a second TOKEN_EXPIRED after the retry ends the session', () async {
    final h = _Harness();
    await h.signIn();
    final ended = <SessionEndReason>[];
    h.sessions.onSessionEnded.listen(ended.add);
    h.adapter.handler = (request) =>
        request.path == '/auth/refresh' ? _refreshed('access-2', 'refresh-2') : FakeResponse.error(401, 'TOKEN_EXPIRED');

    await expectLater(h.client.getJson('/auth/me'), throwsA(isA<ApiError>()));
    expect(h.adapter.to('/auth/me'), hasLength(2), reason: 'retried exactly once');
    expect(await h.tokens.read(), isNull);
    await Future<void>.delayed(Duration.zero);
    expect(ended, [SessionEndReason.sessionExpired]);
  });

  test('a rejected refresh token ends the session and reports REFRESH_INVALID', () async {
    final h = _Harness();
    await h.signIn();
    final ended = <SessionEndReason>[];
    h.sessions.onSessionEnded.listen(ended.add);
    h.adapter.handler = (request) => request.path == '/auth/refresh'
        ? FakeResponse.error(401, 'REFRESH_INVALID')
        : FakeResponse.error(401, 'TOKEN_EXPIRED');

    await expectLater(
      Future.wait([h.client.getJson('/auth/me'), h.client.getJson('/field/home')]),
      throwsA(isA<ApiError>().having((e) => e.code, 'code', 'REFRESH_INVALID')),
    );
    expect(h.adapter.to('/auth/refresh'), hasLength(1));
    expect(await h.tokens.read(), isNull);
    await Future<void>.delayed(Duration.zero);
    expect(ended, [SessionEndReason.refreshInvalid], reason: 'broadcast once per session');
  });

  test('DEVICE_REVOKED signs the device out without refreshing', () async {
    final h = _Harness();
    await h.signIn();
    final ended = <SessionEndReason>[];
    h.sessions.onSessionEnded.listen(ended.add);
    h.adapter.handler = (request) => FakeResponse.error(401, 'DEVICE_REVOKED');

    await expectLater(
      h.client.getJson('/field/home'),
      throwsA(isA<ApiError>().having((e) => e.code, 'code', 'DEVICE_REVOKED')),
    );
    expect(h.adapter.to('/auth/refresh'), isEmpty);
    expect(await h.tokens.read(), isNull);
    await Future<void>.delayed(Duration.zero);
    expect(ended, [SessionEndReason.deviceRevoked]);
  });

  test('tokens about to expire are refreshed before the request', () async {
    final h = _Harness();
    await h.signIn(expiresIn: const Duration(seconds: 20));
    h.adapter.handler = (request) =>
        request.path == '/auth/refresh' ? _refreshed('access-2', 'refresh-2') : FakeResponse(200, meJson());

    await h.client.getJson('/auth/me');

    expect(h.adapter.requests.map((r) => r.path), ['/auth/refresh', '/auth/me']);
    expect(h.adapter.to('/auth/me').single.authorization, 'Bearer access-2');
  });

  test('an offline refresh keeps the session and reports the network problem', () async {
    final h = _Harness();
    await h.signIn();
    h.adapter.handler = (request) =>
        request.path == '/auth/refresh' ? const FakeResponse.offline() : FakeResponse.error(401, 'TOKEN_EXPIRED');

    await expectLater(
      h.client.getJson('/auth/me'),
      throwsA(isA<ApiError>().having((e) => e.isNetworkProblem, 'network problem', isTrue)),
    );
    expect(await h.tokens.read(), isNotNull, reason: 'offline is not a reason to sign out');
  });

  test('network failures map to offline errors', () async {
    final h = _Harness();
    await h.signIn();
    h.adapter.handler = (request) => const FakeResponse.offline();
    await expectLater(
      h.client.getJson('/auth/me'),
      throwsA(isA<ApiError>().having((e) => e.kind, 'kind', ApiErrorKind.offline)),
    );
  });

  test('a TOKEN_EXPIRED retry keeps a JSON body intact', () async {
    final h = _Harness();
    await h.signIn();
    h.adapter.handler = (request) {
      if (request.path == '/auth/refresh') return _refreshed('access-2', 'refresh-2');
      if (request.authorization == 'Bearer access-1') return FakeResponse.error(401, 'TOKEN_EXPIRED');
      return const FakeResponse(201);
    };

    await h.client.postNoContent('/auth/consents', body: {'type': 'location_notice', 'version': '1', 'outcome': 'accepted'});

    final attempts = h.adapter.to('/auth/consents');
    expect(attempts, hasLength(2));
    expect(attempts.last.json, {'type': 'location_notice', 'version': '1', 'outcome': 'accepted'});
    expect(attempts.last.headers['Idempotency-Key'], attempts.first.headers['Idempotency-Key']);
  });

  test('Dio is configured with the API base URL', () async {
    final h = _Harness();
    expect(h.client.dio.options.baseUrl, 'https://api.solara.test/api/v1');
    expect(h.client.dio.options.headers['Accept-Language'], 'en-AU');
    expect(h.client.dio, isA<Dio>());
  });
}
