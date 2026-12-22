import 'package:flutter/foundation.dart';

/// Deployment environment, selected at build time with `--dart-define=APP_ENV=...`.
enum AppEnvironment {
  development('Development'),
  staging('Staging'),
  production('Production');

  const AppEnvironment(this.label);

  /// Human-readable name shown in non-production builds (M01 footer, M24).
  final String label;

  bool get isProduction => this == AppEnvironment.production;

  static AppEnvironment parse(String raw) {
    switch (raw.trim().toLowerCase()) {
      case 'development':
      case 'dev':
        return AppEnvironment.development;
      case 'staging':
      case 'stage':
        return AppEnvironment.staging;
      case 'production':
      case 'prod':
        return AppEnvironment.production;
    }
    throw AppConfigException(
      'APP_ENV must be development, staging or production (received "$raw").',
    );
  }
}

/// Thrown when the build-time configuration is unusable. The app shows a
/// start-up error instead of running against an unknown server.
class AppConfigException implements Exception {
  const AppConfigException(this.message);

  final String message;

  @override
  String toString() => 'AppConfigException: $message';
}

/// Build-time configuration for the field app.
///
/// Values come from `--dart-define` (see README):
/// * `API_BASE_URL` — REST base including the `/api/v1` prefix.
/// * `APP_ENV` — `development` (default), `staging` or `production`.
/// * `OFFLINE_SESSION_MAX_HOURS` — how long the app keeps working on a cached
///   session without a successful refresh (spec Q5, default 72).
/// * `APP_LINK_SCHEME` — custom scheme of invitation/reset links (default `solara`).
@immutable
class AppConfig {
  const AppConfig({
    required this.environment,
    required this.apiBaseUrl,
    this.offlineSessionMaxAge = const Duration(hours: 72),
    this.appLinkScheme = 'solara',
    this.connectTimeout = const Duration(seconds: 15),
    this.receiveTimeout = const Duration(seconds: 30),
    this.probeTimeout = const Duration(seconds: 5),
  });

  static const String _apiBaseUrlDefine = String.fromEnvironment('API_BASE_URL');
  static const String _environmentDefine = String.fromEnvironment(
    'APP_ENV',
    defaultValue: 'development',
  );
  static const int _offlineHoursDefine = int.fromEnvironment(
    'OFFLINE_SESSION_MAX_HOURS',
    defaultValue: 72,
  );
  static const String _appLinkSchemeDefine = String.fromEnvironment(
    'APP_LINK_SCHEME',
    defaultValue: 'solara',
  );

  /// Android emulators reach the host machine through 10.0.2.2; the iOS
  /// simulator shares the host network, so `localhost` works there.
  static String defaultDevelopmentBaseUrl(TargetPlatform platform) =>
      platform == TargetPlatform.android
          ? 'http://10.0.2.2:3000/api/v1'
          : 'http://localhost:3000/api/v1';

  /// Reads the `--dart-define` values and validates them.
  factory AppConfig.fromEnvironment({TargetPlatform? platform}) {
    final environment = AppEnvironment.parse(_environmentDefine);
    final explicitUrl = _apiBaseUrlDefine.trim();
    final url = explicitUrl.isNotEmpty
        ? explicitUrl
        : environment == AppEnvironment.development
            ? defaultDevelopmentBaseUrl(platform ?? defaultTargetPlatform)
            : '';
    return AppConfig.validated(
      environment: environment,
      apiBaseUrl: url,
      offlineSessionMaxHours: _offlineHoursDefine,
      appLinkScheme: _appLinkSchemeDefine,
      requireHttps: environment != AppEnvironment.development || kReleaseMode,
    );
  }

  /// Validates raw values. Non-development environments and release builds
  /// must use HTTPS so tokens never travel in clear text.
  factory AppConfig.validated({
    required AppEnvironment environment,
    required String apiBaseUrl,
    int offlineSessionMaxHours = 72,
    String appLinkScheme = 'solara',
    bool requireHttps = true,
  }) {
    final trimmed = apiBaseUrl.trim();
    if (trimmed.isEmpty) {
      throw AppConfigException(
        'API_BASE_URL is required for the ${environment.label.toLowerCase()} environment.',
      );
    }
    final uri = Uri.tryParse(trimmed);
    if (uri == null || !uri.hasScheme || uri.host.isEmpty) {
      throw AppConfigException('API_BASE_URL "$trimmed" is not an absolute URL.');
    }
    if (uri.scheme != 'https' && uri.scheme != 'http') {
      throw AppConfigException('API_BASE_URL must use http or https.');
    }
    if (requireHttps && uri.scheme != 'https') {
      throw AppConfigException(
        'API_BASE_URL must use https for ${environment.label.toLowerCase()} and release builds.',
      );
    }
    if (offlineSessionMaxHours < 1 || offlineSessionMaxHours > 720) {
      throw const AppConfigException(
        'OFFLINE_SESSION_MAX_HOURS must be between 1 and 720.',
      );
    }
    final scheme = appLinkScheme.trim().toLowerCase().replaceAll('://', '');
    if (!RegExp(r'^[a-z][a-z0-9+.-]*$').hasMatch(scheme)) {
      throw AppConfigException('APP_LINK_SCHEME "$appLinkScheme" is not a valid URI scheme.');
    }
    final normalised = trimmed.endsWith('/')
        ? trimmed.substring(0, trimmed.length - 1)
        : trimmed;
    return AppConfig(
      environment: environment,
      apiBaseUrl: normalised,
      offlineSessionMaxAge: Duration(hours: offlineSessionMaxHours),
      appLinkScheme: scheme,
    );
  }

  final AppEnvironment environment;

  /// Base URL including `/api/v1`, without a trailing slash.
  final String apiBaseUrl;

  /// How long a cached session may be used without a successful refresh.
  final Duration offlineSessionMaxAge;

  /// Custom URI scheme handled by the app (`solara://activate?token=...`).
  final String appLinkScheme;

  final Duration connectTimeout;
  final Duration receiveTimeout;

  /// Timeout of the reachability probe (`GET /health`).
  final Duration probeTimeout;
}
