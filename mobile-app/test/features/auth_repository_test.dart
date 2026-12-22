import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:solara_field/core/network/api_error.dart';
import 'package:solara_field/core/network/session.dart';
import 'package:solara_field/core/storage/token_store.dart';
import 'package:solara_field/features/auth/data/auth_api.dart';
import 'package:solara_field/features/auth/data/auth_repository.dart';
import 'package:solara_field/features/auth/domain/auth_models.dart';

import '../support/fakes.dart';

class _MockAuthApi extends Mock implements AuthApi {}

const _device = DevicePayload(
  installationId: 'install-1',
  platform: 'android',
  model: 'Google Pixel 8',
  osVersion: 'Android 15 (API 35)',
  appVersion: '1.0.0+7',
);

void main() {
  setUpAll(() => registerFallbackValue(_device));

  late _MockAuthApi api;
  late InMemorySecureStore secure;
  late TokenStore tokens;
  late SessionManager sessions;
  late MeCache meCache;
  late PendingRevocationStore pending;
  late AuthRepository repository;

  setUp(() {
    api = _MockAuthApi();
    secure = InMemorySecureStore();
    tokens = TokenStore(secure);
    sessions = SessionManager(
      tokenStore: tokens,
      refresh: (_) async => throw ApiError.offline(),
      clock: () => DateTime.utc(2026, 12, 17, 9),
    );
    meCache = MeCache(secure);
    pending = PendingRevocationStore(secure);
    repository = AuthRepository(
      api: api,
      sessions: sessions,
      meCache: meCache,
      pendingRevocations: pending,
      device: () async => _device,
    );
  });

  void stubLogin(AuthResult result) => when(
        () => api.login(
          login: any(named: 'login'),
          password: any(named: 'password'),
          rememberMe: any(named: 'rememberMe'),
          device: any(named: 'device'),
        ),
      ).thenAnswer((_) async => result);

  AuthAuthenticated authenticated({String? refreshToken = 'refresh-1'}) => AuthAuthenticated(
        accessToken: 'access-1',
        expiresIn: 900,
        refreshToken: refreshToken,
        me: Me.fromJson(meJson()),
      );

  Future<void> storeSession() => sessions.start(
        accessToken: 'access-1',
        expiresIn: 900,
        refreshToken: 'refresh-1',
        userId: 'user-1',
        rememberMe: true,
      );

  group('sign in', () {
    test('an authenticated result stores the session and caches the profile', () async {
      stubLogin(authenticated());

      final step = await repository.signIn(login: 'leo.chen@bayline.example', password: 'pw', rememberMe: false);

      expect(step, isA<SignInComplete>());
      expect((step as SignInComplete).me.user.firstName, 'Leo');
      final session = await tokens.read();
      expect(session!.accessToken, 'access-1');
      expect(session.refreshToken, 'refresh-1');
      expect(session.userId, 'user-1');
      expect(session.companyId, 'company-1');
      expect(session.rememberMe, isFalse);
      expect(session.accessTokenExpiresAt, DateTime.utc(2026, 12, 17, 9, 15));
      expect((await repository.cachedMe())!.company!.tradingName, 'Bayline Solar');
      verify(
        () => api.login(login: 'leo.chen@bayline.example', password: 'pw', rememberMe: false, device: _device),
      ).called(1);
    });

    test('a second factor is asked for without storing anything', () async {
      stubLogin(const AuthMfaRequired(challengeToken: 'ct_1'));

      final step = await repository.signIn(login: 'leo', password: 'pw', rememberMe: true);

      expect(step, isA<SignInNeedsMfa>().having((s) => s.challengeToken, 'challengeToken', 'ct_1'));
      expect(await tokens.read(), isNull);
    });

    test('several companies lead to the company picker', () async {
      stubLogin(const AuthSelectCompany(
        selectionToken: 'st_1',
        companies: [
          CompanyChoice(companyId: 'c1', code: 'AU-042', tradingName: 'Bayline Solar', status: 'active'),
          CompanyChoice(companyId: 'c2', code: 'AU-077', tradingName: 'Coastline Energy', status: 'active'),
        ],
      ));

      final step = await repository.signIn(login: 'leo', password: 'pw', rememberMe: true);

      expect(step, isA<SignInNeedsCompany>());
      expect((step as SignInNeedsCompany).companies.map((c) => c.tradingName), ['Bayline Solar', 'Coastline Energy']);
    });

    test('completing the MFA step stores the session', () async {
      when(() => api.verifyMfa(challengeToken: 'ct_1', code: '123456')).thenAnswer((_) async => authenticated());

      final step = await repository.verifyMfa(challengeToken: 'ct_1', code: '123456', rememberMe: true);

      expect(step, isA<SignInComplete>());
      expect((await tokens.read())!.rememberMe, isTrue);
    });

    test('a field sign-in without a refresh token is rejected', () async {
      stubLogin(authenticated(refreshToken: null));

      await expectLater(
        repository.signIn(login: 'leo', password: 'pw', rememberMe: true),
        throwsA(isA<ApiError>().having((e) => e.code, 'code', 'INVALID_RESPONSE')),
      );
      expect(await tokens.read(), isNull);
    });

    test('server errors reach the caller unchanged', () async {
      when(
        () => api.login(
          login: any(named: 'login'),
          password: any(named: 'password'),
          rememberMe: any(named: 'rememberMe'),
          device: any(named: 'device'),
        ),
      ).thenThrow(ApiError.fromResponse(401, {'code': 'INVALID_CREDENTIALS', 'message': 'Invalid'}));

      await expectLater(
        repository.signIn(login: 'leo', password: 'pw', rememberMe: true),
        throwsA(isA<ApiError>().having((e) => e.code, 'code', 'INVALID_CREDENTIALS')),
      );
    });
  });

  group('activation', () {
    test('accepting an invitation signs in with the device payload', () async {
      when(
        () => api.acceptInvitation(
          token: 'tok',
          login: null,
          code: '472039',
          password: 'a-strong-password',
          existingAccount: false,
          device: _device,
        ),
      ).thenAnswer((_) async => authenticated());
      // The invitation is used up: terms that can't be loaded don't lock the user out.
      when(() => api.terms()).thenThrow(const ApiError(kind: ApiErrorKind.server, code: 'INTERNAL', message: 'Down'));

      final step = await repository.acceptInvitation(
        token: 'tok',
        code: '472039',
        password: 'a-strong-password',
        existingAccount: false,
      );

      expect(step, isA<SignInComplete>());
      expect(await tokens.read(), isNotNull);
    });
  });

  group('sign out', () {
    test('online: revokes on the server and clears local identity', () async {
      await storeSession();
      await meCache.write(Me.fromJson(meJson()));
      when(() => api.logout()).thenAnswer((_) async {});

      await repository.signOut();

      verify(() => api.logout()).called(1);
      expect(await tokens.read(), isNull);
      expect(await repository.cachedMe(), isNull);
      expect(await pending.read(), isNull);
    });

    test('offline: signs out locally and remembers the token to revoke later', () async {
      await storeSession();
      when(() => api.logout()).thenThrow(ApiError.offline());

      await repository.signOut();

      expect(await tokens.read(), isNull);
      expect(await pending.read(), 'refresh-1');
    });

    test('a pending revocation is sent once the device is online', () async {
      await pending.write('refresh-1');
      when(() => api.refresh('refresh-1')).thenAnswer(
        (_) async => const RefreshedTokens(accessToken: 'access-9', expiresIn: 900, refreshToken: 'refresh-9'),
      );
      when(() => api.logout(accessToken: 'access-9')).thenAnswer((_) async {});

      await repository.flushPendingRevocation();

      verify(() => api.logout(accessToken: 'access-9')).called(1);
      expect(await pending.read(), isNull);
    });

    test('a pending revocation is kept while offline and dropped once the server rejects it', () async {
      await pending.write('refresh-1');
      when(() => api.refresh('refresh-1')).thenThrow(ApiError.offline());
      await repository.flushPendingRevocation();
      expect(await pending.read(), 'refresh-1');

      when(() => api.refresh('refresh-1'))
          .thenThrow(ApiError.fromResponse(401, {'code': 'REFRESH_INVALID', 'message': 'Invalid'}));
      await repository.flushPendingRevocation();
      expect(await pending.read(), isNull);
    });
  });

  test('fetchMe refreshes the cached profile', () async {
    when(() => api.me()).thenAnswer((_) async => Me.fromJson(meJson(firstName: 'Ava', lastName: 'Cooper')));

    final me = await repository.fetchMe();

    expect(me.user.fullName, 'Ava Cooper');
    expect((await repository.cachedMe())!.user.initials, 'AC');
  });
}
