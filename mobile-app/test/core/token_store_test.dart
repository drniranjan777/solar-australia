import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/storage/device_stores.dart';
import 'package:solara_field/core/storage/token_store.dart';

import '../support/fakes.dart';

void main() {
  final now = DateTime.utc(2026, 12, 17, 9);

  StoredSession session({String access = 'access-1', Duration expiresIn = const Duration(minutes: 15)}) =>
      StoredSession(
        accessToken: access,
        accessTokenExpiresAt: now.add(expiresIn),
        refreshToken: 'refresh-1',
        userId: 'user-1',
        companyId: 'company-1',
        rememberMe: true,
        lastRefreshedAt: now,
      );

  group('TokenStore', () {
    test('round-trips a session through secure storage', () async {
      final secure = InMemorySecureStore();
      await TokenStore(secure).write(session());

      final restored = await TokenStore(secure).read();
      expect(restored, isNotNull);
      expect(restored!.accessToken, 'access-1');
      expect(restored.refreshToken, 'refresh-1');
      expect(restored.userId, 'user-1');
      expect(restored.companyId, 'company-1');
      expect(restored.rememberMe, isTrue);
      expect(restored.accessTokenExpiresAt, now.add(const Duration(minutes: 15)));
      expect(restored.lastRefreshedAt, now);
    });

    test('clear removes the stored session', () async {
      final secure = InMemorySecureStore();
      final store = TokenStore(secure);
      await store.write(session());
      await store.clear();

      expect(await store.read(), isNull);
      expect(secure.values.containsKey(TokenStore.storageKey), isFalse);
      expect(await TokenStore(secure).read(), isNull);
    });

    test('a corrupt entry is discarded instead of used', () async {
      final secure = InMemorySecureStore()..values[TokenStore.storageKey] = '{"accessToken": 12';
      expect(await TokenStore(secure).read(), isNull);
      expect(secure.values.containsKey(TokenStore.storageKey), isFalse);

      secure.values[TokenStore.storageKey] = '{"accessToken": "a"}';
      expect(await TokenStore(secure).read(), isNull);
    });

    test('access tokens count as expiring 30 seconds early', () {
      final current = session(expiresIn: const Duration(minutes: 1));
      expect(current.accessTokenExpiresSoon(now), isFalse);
      expect(current.accessTokenExpiresSoon(now.add(const Duration(seconds: 29))), isFalse);
      expect(current.accessTokenExpiresSoon(now.add(const Duration(seconds: 30))), isTrue);
      expect(current.accessTokenExpiresSoon(now.add(const Duration(minutes: 2))), isTrue);
    });
  });

  group('device stores', () {
    test('installation id is generated once and kept', () async {
      final secure = InMemorySecureStore();
      final first = await InstallationIdStore(secure).get();
      final second = await InstallationIdStore(secure).get();
      expect(first, isNotEmpty);
      expect(second, first);
    });

    test('database key is 256-bit hex and stable', () async {
      final secure = InMemorySecureStore();
      final keys = DatabaseKeyStore(secure);
      expect(await keys.read(), isNull);
      final key = await keys.obtain();
      expect(DatabaseKeyStore.isValidKey(key), isTrue);
      expect(key, hasLength(64));
      expect(await DatabaseKeyStore(secure).obtain(), key);
    });
  });
}
