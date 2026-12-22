import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/config/app_config.dart';

void main() {
  test('a build without API_BASE_URL talks to the hosted server over https', () {
    expect(AppConfig.fromEnvironment().apiBaseUrl, 'https://company.solarabridge.com/api/v1');
  });

  test('staging and production refuse plain http', () {
    for (final environment in [AppEnvironment.staging, AppEnvironment.production]) {
      expect(
        () => AppConfig.validated(environment: environment, apiBaseUrl: 'http://company.solarabridge.com/api/v1'),
        throwsA(isA<AppConfigException>()),
      );
      expect(
        AppConfig.validated(environment: environment, apiBaseUrl: AppConfig.defaultApiBaseUrl).apiBaseUrl,
        AppConfig.defaultApiBaseUrl,
      );
    }
  });
}
