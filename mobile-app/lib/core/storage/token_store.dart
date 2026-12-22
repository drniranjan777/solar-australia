import 'dart:convert';

import 'package:flutter/foundation.dart';

import 'secure_store.dart';

/// The field session kept in secure storage (contract: field refresh tokens
/// are returned in the body and stored by the app).
@immutable
class StoredSession {
  const StoredSession({
    required this.accessToken,
    required this.accessTokenExpiresAt,
    required this.refreshToken,
    required this.userId,
    required this.rememberMe,
    required this.lastRefreshedAt,
    this.companyId,
  });

  factory StoredSession.fromJson(Map<String, Object?> json) {
    String text(String key) {
      final value = json[key];
      if (value is String && value.isNotEmpty) return value;
      throw FormatException('Stored session is missing "$key".');
    }

    return StoredSession(
      accessToken: text('accessToken'),
      accessTokenExpiresAt: DateTime.parse(text('accessTokenExpiresAt')).toUtc(),
      refreshToken: text('refreshToken'),
      userId: text('userId'),
      companyId: json['companyId'] as String?,
      rememberMe: json['rememberMe'] == true,
      lastRefreshedAt: DateTime.parse(text('lastRefreshedAt')).toUtc(),
    );
  }

  final String accessToken;

  /// UTC instant the access JWT expires (`now + expiresIn` at receipt).
  final DateTime accessTokenExpiresAt;

  /// Opaque, single-use refresh token; rotated on every refresh.
  final String refreshToken;
  final String userId;
  final String? companyId;
  final bool rememberMe;

  /// Last time the server confirmed this session (sign-in or refresh). The
  /// offline allowance (`OFFLINE_SESSION_MAX_HOURS`) is measured from here.
  final DateTime lastRefreshedAt;

  /// True when the access token expires within [leeway] of [now].
  bool accessTokenExpiresSoon(DateTime now, {Duration leeway = const Duration(seconds: 30)}) =>
      !now.toUtc().isBefore(accessTokenExpiresAt.subtract(leeway));

  StoredSession copyWith({
    String? accessToken,
    DateTime? accessTokenExpiresAt,
    String? refreshToken,
    DateTime? lastRefreshedAt,
  }) {
    return StoredSession(
      accessToken: accessToken ?? this.accessToken,
      accessTokenExpiresAt: accessTokenExpiresAt ?? this.accessTokenExpiresAt,
      refreshToken: refreshToken ?? this.refreshToken,
      userId: userId,
      companyId: companyId,
      rememberMe: rememberMe,
      lastRefreshedAt: lastRefreshedAt ?? this.lastRefreshedAt,
    );
  }

  Map<String, Object?> toJson() => {
        'accessToken': accessToken,
        'accessTokenExpiresAt': accessTokenExpiresAt.toUtc().toIso8601String(),
        'refreshToken': refreshToken,
        'userId': userId,
        'companyId': companyId,
        'rememberMe': rememberMe,
        'lastRefreshedAt': lastRefreshedAt.toUtc().toIso8601String(),
      };
}

/// Reads and writes the [StoredSession] as one atomic secure-storage entry,
/// with an in-memory copy so each request does not hit the keystore.
class TokenStore {
  TokenStore(this._store);

  static const String storageKey = 'auth.session.v1';

  final SecureStore _store;
  StoredSession? _cached;
  bool _loaded = false;

  Future<StoredSession?> read() async => _loaded ? _cached : reload();

  /// Reads secure storage again. The app and the background task each have
  /// their own copy in memory, and either may have rotated the tokens.
  Future<StoredSession?> reload() async {
    final raw = await _store.read(storageKey);
    StoredSession? session;
    if (raw != null) {
      try {
        session = StoredSession.fromJson(jsonDecode(raw) as Map<String, Object?>);
      } on Object {
        // A corrupt entry cannot be used to authenticate; drop it.
        await _store.delete(storageKey);
      }
    }
    _cached = session;
    _loaded = true;
    return session;
  }

  Future<void> write(StoredSession session) async {
    await _store.write(storageKey, jsonEncode(session.toJson()));
    _cached = session;
    _loaded = true;
  }

  Future<void> clear() async {
    _cached = null;
    _loaded = true;
    await _store.delete(storageKey);
  }
}
