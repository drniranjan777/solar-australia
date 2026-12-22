import '../../../core/network/api_client.dart';
import '../../../core/network/api_error.dart';
import '../../../core/network/session.dart';
import '../../../core/network/token_refresh.dart';
import '../domain/auth_models.dart';
import '../domain/terms_document.dart';

/// HTTP calls of `docs/contracts/auth.md` used by the field app (base `/auth`).
class AuthApi {
  AuthApi(this._client);

  static const String surface = 'field';

  final ApiClient _client;

  Future<AuthResult> login({
    required String login,
    required String password,
    required bool rememberMe,
    required DevicePayload device,
    String? companyId,
  }) async {
    final json = await _client.postJson(
      '/auth/login',
      authenticated: false,
      body: {
        'login': login,
        'password': password,
        'surface': surface,
        'rememberMe': rememberMe,
        'companyId': ?companyId,
        'device': device.toJson(),
      },
    );
    return _parse(() => AuthResult.fromJson(json));
  }

  Future<AuthResult> verifyMfa({required String challengeToken, String? code, String? recoveryCode}) async {
    final json = await _client.postJson(
      '/auth/mfa/verify',
      authenticated: false,
      body: {'challengeToken': challengeToken, 'code': ?code, 'recoveryCode': ?recoveryCode},
    );
    return _parse(() => AuthResult.fromJson(json));
  }

  Future<AuthResult> selectCompany({required String selectionToken, required String companyId}) async {
    final json = await _client.postJson(
      '/auth/select-company',
      authenticated: false,
      body: {'selectionToken': selectionToken, 'companyId': companyId},
    );
    return _parse(() => AuthResult.fromJson(json));
  }

  /// `POST /auth/refresh {refreshToken}` → rotated tokens.
  Future<RefreshedTokens> refresh(String refreshToken) => requestTokenRefresh(_client, refreshToken);

  /// Revokes the current session. [accessToken] overrides the stored session
  /// (used to revoke a session that was signed out while offline).
  Future<void> logout({String? accessToken}) => _client.postNoContent(
        '/auth/logout',
        authenticated: accessToken == null,
        headers: accessToken == null ? null : {'Authorization': 'Bearer $accessToken'},
      );

  Future<Me> me() async {
    final json = await _client.getJson('/auth/me');
    return _parse(() => Me.fromJson(json));
  }

  /// Always answers 202, whether or not the account exists.
  Future<void> forgotPassword({required String login}) => _client.postNoContent(
        '/auth/password/forgot',
        authenticated: false,
        body: {'login': login, 'delivery': 'code'},
      );

  Future<void> resetPassword({String? token, String? login, String? code, required String newPassword}) =>
      _client.postNoContent(
        '/auth/password/reset',
        authenticated: false,
        body: token != null
            ? {'token': token, 'newPassword': newPassword}
            : {'login': login, 'code': code, 'newPassword': newPassword},
      );

  Future<InvitationSummary> invitation(String token) async {
    final json = await _client.getJson('/auth/invitations/${Uri.encodeComponent(token)}', authenticated: false);
    return _parse(() => InvitationSummary.fromJson(json));
  }

  /// Link mode sends [token]; manual mode sends [login]. `mode: accept` is for
  /// existing Solara accounts and checks their current password, and
  /// [mfaCode] when that account uses two-step verification.
  Future<AuthResult> acceptInvitation({
    String? token,
    String? login,
    required String code,
    required String password,
    required bool existingAccount,
    required DevicePayload device,
    String? mfaCode,
    List<TermsDocument> acceptedTerms = const [],
  }) async {
    final json = await _client.postJson(
      '/auth/invitations/accept',
      authenticated: false,
      body: {
        'token': ?token,
        'login': ?login,
        'code': code,
        'mode': existingAccount ? 'accept' : 'activate',
        'password': password,
        if (mfaCode != null) 'mfa': {'code': mfaCode},
        if (acceptedTerms.isNotEmpty) 'acceptTerms': [for (final d in acceptedTerms) d.toAcceptance()],
        'surface': surface,
        'device': device.toJson(),
      },
    );
    return _parse(() => AuthResult.fromJson(json));
  }

  /// Current terms of this session, accepted ones included.
  Future<List<TermsDocument>> terms() async {
    final json = await _client.getJson('/auth/terms');
    return _parse(() => TermsDocument.listOf(json));
  }

  /// Repeating it is harmless: an accepted version is skipped.
  Future<List<TermsDocument>> acceptTerms(
    List<TermsDocument> documents, {
    required String clientRequestId,
    required DateTime recordedAt,
  }) async {
    final json = await _client.postJson('/auth/terms/accept', body: {
      'documents': [for (final d in documents) d.toAcceptance()],
      'clientRecordedAt': recordedAt.toUtc().toIso8601String(),
      'clientRequestId': clientRequestId,
    });
    return _parse(() => TermsDocument.listOf(json));
  }

  static T _parse<T>(T Function() read) {
    try {
      return read();
    } on FormatException catch (error) {
      throw ApiError.invalidResponse(error.message);
    } on TypeError {
      throw ApiError.invalidResponse();
    }
  }
}
