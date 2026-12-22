import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:dio/io.dart';
import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path/path.dart' as p;
import 'package:uuid/uuid.dart';
import 'package:solara_field/core/capture/barcode_gateway.dart';
import 'package:solara_field/core/capture/camera_gateway.dart';
import 'package:solara_field/core/capture/location_gateway.dart';
import 'package:solara_field/core/capture/originals_vault.dart';
import 'package:solara_field/core/capture/storage_gateway.dart';
import 'package:solara_field/core/config/app_config.dart';
import 'package:solara_field/core/config/app_info.dart';
import 'package:solara_field/core/database/app_database.dart';
import 'package:solara_field/core/database/database_opener.dart';
import 'package:solara_field/core/documents/document_picker.dart';
import 'package:solara_field/core/documents/renderer_copies.dart';
import 'package:solara_field/core/providers.dart';
import 'package:solara_field/core/storage/device_stores.dart';
import 'package:solara_field/core/storage/secure_store.dart';
import 'package:solara_field/features/auth/application/auth_controller.dart';
import 'package:solara_field/features/auth/data/auth_repository.dart';
import 'package:solara_field/features/auth/domain/auth_models.dart';

import 'package:solara_field/features/permissions/application/device_setup_service.dart';
import 'package:solara_field/features/permissions/domain/device_permission.dart';

import '../test/support/fakes.dart';
import '../test/support/field_fakes.dart';

/// Where the live API is; the suite is skipped when [baseUrl] is empty.
abstract final class LiveConfig {
  static const String baseUrl = String.fromEnvironment('LIVE_API_BASE_URL');

  /// Password shared by the demo users of the seeded database.
  static const String password = String.fromEnvironment('LIVE_PASSWORD');

  /// `backend/` of this repository: authenticator codes come from its `dev:otp`.
  static const String backendDir = String.fromEnvironment('LIVE_BACKEND_DIR');

  /// `MAIL_FILE_DIR` of the API (started with `MAIL_DRIVER=file`).
  static const String mailDir = String.fromEnvironment('LIVE_MAIL_DIR');

  static String? get skipReason {
    if (baseUrl.isEmpty) return 'needs a running API: pass --dart-define=LIVE_API_BASE_URL (see README)';
    final host = Uri.parse(baseUrl).host;
    if (host != 'localhost' && host != '127.0.0.1') return 'the live test writes demo data: local servers only';
    return null;
  }
}

Future<String> currentOtp(String email) async {
  final result = await Process.run(
    'npm',
    ['run', '--silent', 'dev:otp', '--', email],
    workingDirectory: LiveConfig.backendDir,
    runInShell: true,
  );
  final code = RegExp(r'^\d{6}$', multiLine: true).firstMatch('${result.stdout}')?.group(0);
  if (code == null) throw StateError('dev:otp gave no code for a demo user (exit ${result.exitCode})');
  return code;
}

/// Keychain stand-in that survives a restart, like the real one.
class FileSecureStore implements SecureStore {
  FileSecureStore(this._file);

  final File _file;

  Map<String, String> _read() =>
      _file.existsSync() ? (jsonDecode(_file.readAsStringSync()) as Map).cast<String, String>() : {};

  void _change(void Function(Map<String, String>) edit) {
    final values = _read();
    edit(values);
    _file.writeAsStringSync(jsonEncode(values), flush: true);
  }

  @override
  Future<String?> read(String key) async => _read()[key];

  @override
  Future<void> write(String key, String value) async => _change((v) => v[key] = value);

  @override
  Future<void> delete(String key) async => _change((v) => v.remove(key));

  @override
  Future<void> deleteAll() async => _change((v) => v.clear());
}

/// Real HTTP with a plug that can be pulled.
class SwitchableAdapter implements HttpClientAdapter {
  final IOHttpClientAdapter _real = IOHttpClientAdapter();
  bool connected = true;

  /// Replaces the idempotency keys, as if the server had forgotten them.
  bool freshKeys = false;

  /// Requests that tried to leave while [connected] was false.
  int blocked = 0;
  final List<String> sent = [];

  /// A POST to a path ending with this arrives, but its answer never does.
  String? loseAnswerTo;

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? body, Future<void>? cancel) async {
    if (!connected) {
      blocked++;
      throw const SocketException('Network is unreachable');
    }
    if (freshKeys && options.headers.containsKey('Idempotency-Key')) {
      options.headers['Idempotency-Key'] = const Uuid().v4();
    }
    sent.add('${options.method} ${options.uri.path}');
    final answer = await _real.fetch(options, body, cancel);
    final lost = loseAnswerTo;
    if (lost != null && options.method == 'POST' && options.uri.path.endsWith(lost)) {
      await answer.stream.drain<void>();
      throw const SocketException('Connection reset by peer');
    }
    return answer;
  }

  // Kept open: the app's clients share this adapter.
  @override
  void close({bool force = false}) {}
}

/// One installed app: its private directory plus the running process. Only the
/// camera, GPS, code reader, permissions and connectivity plugins are fakes.
class LivePhone {
  LivePhone._(this.root);

  static Future<LivePhone> install(Directory root) async {
    driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
    final phone = LivePhone._(root..createSync(recursive: true));
    await phone.start();
    return phone;
  }

  final Directory root;
  final SwitchableAdapter http = SwitchableAdapter();
  final FakeNetworkStatus network = FakeNetworkStatus();
  final FakeCameraGateway camera = FakeCameraGateway();
  final FakeBarcodeGateway barcodes = FakeBarcodeGateway();
  final FakeDocumentPicker files = FakeDocumentPicker();

  late AppDatabase db;
  late ProviderContainer app;

  Directory get originals => Directory(p.join(root.path, 'originals'));

  Future<void> start() async {
    final secure = FileSecureStore(File(p.join(root.path, 'secure.json')));
    db = await EncryptedDatabaseOpener(
      keys: DatabaseKeyStore(secure),
      directory: Directory(p.join(root.path, 'data')),
      tempDirectory: () async => root.path,
    ).open();
    app = ProviderContainer(
      retry: (_, _) => null,
      overrides: [
        appConfigProvider.overrideWithValue(
          AppConfig.validated(
            environment: AppEnvironment.development,
            apiBaseUrl: LiveConfig.baseUrl,
            requireHttps: false,
          ),
        ),
        appInfoProvider.overrideWithValue(
          const AppInfo(
            version: '1.0.0',
            buildNumber: '1',
            platform: DevicePlatform.android,
            model: 'Host live test',
            osVersion: 'host',
          ),
        ),
        secureStoreProvider.overrideWithValue(secure),
        appDatabaseProvider.overrideWithValue(db),
        originalsVaultProvider.overrideWithValue(
          EncryptedOriginalsVault(directory: originals, keys: VaultKeyStore(secure)),
        ),
        httpClientAdapterProvider.overrideWithValue(http),
        networkStatusProvider.overrideWithValue(network),
        cameraGatewayProvider.overrideWithValue(camera),
        barcodeGatewayProvider.overrideWithValue(barcodes),
        documentPickerProvider.overrideWithValue(files),
        rendererCopiesProvider.overrideWithValue(RendererCopies(cache: () async => root)),
        storageGatewayProvider.overrideWithValue(FakeStorageGateway()),
        devicePermissionsGatewayProvider.overrideWithValue(
          FakePermissionsGateway(const {
            DevicePermission.camera: PermissionAccess.allowed,
            DevicePermission.location: PermissionAccess.allowed,
            DevicePermission.notifications: PermissionAccess.allowed,
          }),
        ),
      ],
    )..listen(authControllerProvider, (_, _) {});
    await settled();
  }

  /// Ends the process: nothing in memory survives.
  Future<void> kill() async {
    app.dispose();
    await db.close();
  }

  void goOffline() {
    http.connected = false;
    network.online = false;
  }

  void goOnline() {
    http.connected = true;
    network.online = true;
  }

  Future<AuthState> settled() async {
    final deadline = DateTime.now().add(const Duration(seconds: 20));
    while (app.read(authControllerProvider) is! AuthSignedIn && app.read(authControllerProvider) is! AuthSignedOut) {
      if (DateTime.now().isAfter(deadline)) throw StateError('the session was not restored');
      await Future<void>.delayed(const Duration(milliseconds: 20));
    }
    return app.read(authControllerProvider);
  }

  Future<Me> signIn(String email) async {
    final auth = app.read(authControllerProvider.notifier);
    var step = await auth.signIn(login: email, password: LiveConfig.password, rememberMe: true);
    if (step case SignInNeedsMfa(:final challengeToken)) {
      step = await auth.verifyMfa(challengeToken: challengeToken, code: await currentOtp(email), rememberMe: true);
    }
    return (step as SignInComplete).me;
  }
}

/// Another picture every time, so the server's reuse check stays meaningful:
/// the fixture JPEG with a random comment segment.
Uint8List uniqueJpeg() {
  final random = Random.secure();
  return Uint8List.fromList([
    ...testJpeg.take(2),
    0xFF, 0xFE, 0x00, 0x12, // COM, 18 bytes with the length
    for (var i = 0; i < 16; i++) random.nextInt(256),
    ...testJpeg.skip(2),
  ]);
}

/// Fake GPS reading [metres] north of a pin.
LocationReading fixNorthOf(double lat, double lng, {required double metres, double accuracyM = 6}) => LocationReading(
  lat: lat + metres / 111000,
  lng: lng,
  accuracyM: accuracyM,
  fixAt: DateTime.now().toUtc(),
  provider: 'fused',
);

/// The web portal, as a company admin uses it.
class OfficeSession {
  OfficeSession._(this._dio);

  final Dio _dio;

  static Future<OfficeSession> signIn(String email) async {
    final dio = Dio(BaseOptions(baseUrl: LiveConfig.baseUrl, validateStatus: (_) => true));
    final office = OfficeSession._(dio);
    var answer = await office.post('/auth/login', {
      'login': email,
      'password': LiveConfig.password,
      'surface': 'company',
      'rememberMe': false,
    });
    final challenge = answer['challengeToken'];
    if (challenge != null) {
      answer = await office.post('/auth/mfa/verify', {'challengeToken': challenge, 'code': await currentOtp(email)});
    }
    dio.options.headers['Authorization'] = 'Bearer ${answer['accessToken']! as String}';
    return office;
  }

  Future<Map<String, Object?>> get(String path, [Map<String, Object?>? query]) =>
      _read(_dio.get<Object?>(path, queryParameters: query));

  Future<Map<String, Object?>> post(String path, Map<String, Object?> body) => _write('POST', path, body);

  Future<Map<String, Object?>> patch(String path, Map<String, Object?> body) => _write('PATCH', path, body);

  Future<Map<String, Object?>> _write(String method, String path, Map<String, Object?> body) => _read(
    _dio.request<Object?>(
      path,
      data: body,
      options: Options(method: method, headers: {'Idempotency-Key': const Uuid().v4()}),
    ),
  );

  Future<Map<String, Object?>> _read(Future<Response<Object?>> request) async {
    final response = await request;
    if (response.statusCode! >= 300) {
      final body = response.data;
      throw StateError(
        '${response.requestOptions.method} ${response.requestOptions.path} → ${response.statusCode} '
        '${body is Map ? '${body['code']} ${body['message'] ?? ''} ${body['fieldErrors'] ?? ''}' : ''}',
      );
    }
    final data = response.data;
    return data is Map ? data.cast<String, Object?>() : {'items': data};
  }

  void close() => _dio.close();
}

extension Json on Map<String, Object?> {
  Map<String, Object?> object(String key) => (this[key]! as Map).cast<String, Object?>();

  List<Map<String, Object?>> objects(String key) => [
    for (final o in this[key]! as List) (o as Map).cast<String, Object?>(),
  ];
}

/// An installer of another company, who may use every part of the field app
/// this test asks for, accepts an invitation on [phone].
Future<Me> joinOtherCompany(LivePhone phone) async {
  final priya = await OfficeSession.signIn('priya@example.test');
  final installer = (await priya.get('/team/invite-options'))
      .objects('roles')
      .firstWhere((r) => r['code'] == 'installer');
  final email = 'live-${DateTime.now().millisecondsSinceEpoch}@example.test';
  await priya.post('/team/invitations', {
    'firstName': 'Live',
    'lastName': 'Tester',
    'email': email,
    'roleIds': [installer['id'] ?? installer['roleId']],
    'loginAccess': 'mobile',
    'credentials': [
      {
        'type': 'cec_installer',
        'number': 'LIVE-0001',
        'scope': 'pv',
        'expiresOn': DateTime.now().add(const Duration(days: 365)).toIso8601String().substring(0, 10),
        'status': 'pending',
      },
    ],
  });
  priya.close();
  final joined = await phone.app
      .read(authControllerProvider.notifier)
      .acceptInvitation(
        login: email,
        code: await _activationCode(email),
        password: LiveConfig.password,
        existingAccount: false,
      );
  return (joined as SignInComplete).me;
}

/// The code of the invitation e-mail the API wrote to its mail directory.
Future<String> _activationCode(String email) async {
  final deadline = DateTime.now().add(const Duration(seconds: 30));
  while (DateTime.now().isBefore(deadline)) {
    final directory = Directory(LiveConfig.mailDir);
    for (final file in directory.existsSync() ? directory.listSync().whereType<File>() : const <File>[]) {
      if (!file.path.endsWith('.eml') || !file.readAsStringSync().contains(email)) continue;
      final html = File(file.path.replaceAll(RegExp(r'\.eml$'), '.html')).readAsStringSync();
      final code = RegExp(r'activation code is\s*(?:<[^>]+>\s*)*(\d{6})').firstMatch(html)?.group(1);
      if (code != null) return code;
    }
    await Future<void>.delayed(const Duration(milliseconds: 500));
  }
  throw StateError('no invitation e-mail arrived');
}
