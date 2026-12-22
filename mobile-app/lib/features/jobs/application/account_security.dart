import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/json_reader.dart';
import '../../../core/providers.dart';

/// Account security calls of the auth contract. They are never queued: a
/// password must not be stored on the device.
class AccountSecurity {
  const AccountSecurity(this._client);

  final ApiClient _client;

  /// The server signs out the user's other sessions.
  Future<void> changePassword({required String current, required String next}) =>
      _client.postNoContent('/auth/password/change', body: {'currentPassword': current, 'newPassword': next});

  /// Number of sessions that were signed out.
  Future<int> signOutOtherDevices() async =>
      (await _client.postJson('/auth/sessions/revoke-others')).optInt('revoked') ?? 0;
}

final accountSecurityProvider = Provider<AccountSecurity>((ref) => AccountSecurity(ref.watch(apiClientProvider)));
