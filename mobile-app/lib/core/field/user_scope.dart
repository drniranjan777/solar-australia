import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../features/auth/application/auth_controller.dart';

/// Owner of local data. Every read and write of offline data names its scope,
/// so another user or company on the same phone is never visible.
@immutable
class UserScope {
  const UserScope({required this.userId, required this.companyId});

  final String userId;
  final String companyId;

  @override
  bool operator ==(Object other) => other is UserScope && other.userId == userId && other.companyId == companyId;

  @override
  int get hashCode => Object.hash(userId, companyId);
}

/// Scope of the signed-in user; null while signed out or without a company.
final userScopeProvider = Provider<UserScope?>((ref) {
  final auth = ref.watch(authControllerProvider);
  if (auth is! AuthSignedIn) return null;
  final company = auth.me.company;
  return company == null ? null : UserScope(userId: auth.me.user.id, companyId: company.id);
});

/// Raised when offline data is used without a signed-in user.
class NoUserScopeException implements Exception {
  const NoUserScopeException();

  @override
  String toString() => 'NoUserScopeException: sign in first';
}
