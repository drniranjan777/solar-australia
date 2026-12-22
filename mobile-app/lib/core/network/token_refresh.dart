import 'api_client.dart';
import 'api_error.dart';
import 'json_reader.dart';
import 'session.dart';

/// `POST /auth/refresh {refreshToken}` (field surface) → rotated tokens.
Future<RefreshedTokens> requestTokenRefresh(ApiClient client, String refreshToken) async {
  final json = await client.postJson('/auth/refresh', authenticated: false, body: {'refreshToken': refreshToken});
  try {
    return RefreshedTokens(
      accessToken: json.requireString('accessToken'),
      expiresIn: json.requireInt('expiresIn'),
      refreshToken: json.optString('refreshToken'),
    );
  } on FormatException catch (error) {
    throw ApiError.invalidResponse(error.message);
  }
}

/// True when `GET /health` answers within [timeout].
Future<bool> probeApiHealth(ApiClient client, Duration timeout) async {
  try {
    await client.send('GET', '/health', authenticated: false, timeout: timeout);
    return true;
  } on ApiError {
    return false;
  }
}
