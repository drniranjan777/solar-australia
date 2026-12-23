import 'dart:async';
import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import 'app.dart';
import 'core/capture/camera_gateway.dart';
import 'core/capture/originals_vault.dart';
import 'core/capture/storage_gateway.dart';
import 'core/config/app_config.dart';
import 'core/config/app_info.dart';
import 'core/database/app_database.dart';
import 'core/database/database_opener.dart';
import 'core/documents/document_picker.dart';
import 'core/logging/app_logger.dart';
import 'core/notifications/push_gateway.dart';
import 'core/providers.dart';
import 'core/storage/device_stores.dart';
import 'core/storage/secure_store.dart';
import 'core/sync/background_sync.dart';
import 'core/theme/app_theme.dart';
import 'core/theme/solara_tokens.dart';
import 'core/widgets/widgets.dart';

final AppLogger _log = AppLogger('bootstrap');

/// Starts the app: validated configuration, device details, secure storage,
/// the encrypted offline store, then the widget tree. Any failure shows a
/// start-up error screen instead of running in an unknown state.
Future<void> bootstrap() async {
  WidgetsFlutterBinding.ensureInitialized();
  FlutterError.onError = (details) {
    _log.error('Flutter error', details.exception, details.stack);
    FlutterError.presentError(details);
  };

  final AppConfig config;
  try {
    config = AppConfig.fromEnvironment();
  } on AppConfigException catch (error) {
    runApp(StartupErrorApp(title: 'This build is not configured', message: error.message));
    return;
  }

  try {
    final services = await openAppServices(config);
    await services.vault.sweep();
    await _sweepTemporaryFiles();
    await WorkmanagerSyncScheduler.initialise();
    final push = await openPushGateway();
    void start() => runApp(
          ProviderScope(
            retry: (_, _) => null,
            overrides: [...services.overrides, pushGatewayProvider.overrideWithValue(push)],
            child: const SolaraFieldApp(),
          ),
        );
    if (!services.storeWasReplaced) return start();
    runApp(StartupErrorApp(
      title: "Saved work couldn't be opened",
      message: 'The key that protects the work saved on this device is no longer available, so items that were not '
          "uploaded can't be read. They were kept and not deleted. Tell your company administrator before you take "
          'any evidence again. New work is saved as usual.',
      actionLabel: 'Continue',
      onRetry: () async => start(),
    ));
  } on UnsupportedDeviceException catch (error) {
    runApp(StartupErrorApp(title: 'This device is not supported', message: error.toString()));
  } on DatabaseEncryptionException catch (error, stackTrace) {
    _log.error('Encrypted store unavailable', error, stackTrace);
    runApp(const StartupErrorApp(
      title: "Secure storage isn't available",
      message: "Solara Field couldn't open its encrypted storage, so it won't run on this device. Saved work stays "
          'protected. Restart the device and try again. If this keeps happening, contact your company administrator.',
      onRetry: bootstrap,
    ));
  } catch (error, stackTrace) {
    _log.error('Start-up failed', error, stackTrace);
    runApp(const StartupErrorApp(
      title: "Solara Field couldn't start",
      message: 'Something went wrong while starting the app. Try again.',
      onRetry: bootstrap,
    ));
  }
}

Future<void> _sweepTemporaryFiles() async {
  final temporary = await getTemporaryDirectory();
  final documents = await getApplicationDocumentsDirectory();
  await sweepCameraTemps([
    temporary,
    // The iOS plugin writes below one of these.
    for (final root in [temporary, documents]) Directory(p.join(root.path, 'camera', 'pictures')),
  ]);
  await sweepDocumentTemps(temporary);
}

/// Device services created before the widget tree, shared with the background
/// sync task.
class AppServices {
  const AppServices({
    required this.config,
    required this.appInfo,
    required this.secureStore,
    required this.database,
    required this.vault,
    this.storeWasReplaced = false,
  });

  final AppConfig config;
  final AppInfo appInfo;
  final SecureStore secureStore;
  final AppDatabase database;
  final OriginalsVault vault;

  /// The previous offline store could not be decrypted and was set aside.
  final bool storeWasReplaced;

  List<Override> get overrides => [
        appConfigProvider.overrideWithValue(config),
        appInfoProvider.overrideWithValue(appInfo),
        secureStoreProvider.overrideWithValue(secureStore),
        appDatabaseProvider.overrideWithValue(database),
        originalsVaultProvider.overrideWithValue(vault),
      ];
}

/// Opens secure storage, the encrypted store and the originals vault.
Future<AppServices> openAppServices([AppConfig? config]) async {
  final appInfo = await AppInfo.load();
  final secureStore = PlatformSecureStore();
  final supportDirectory = await getApplicationSupportDirectory();
  await clearSecretsAfterReinstall(secureStore, supportDirectory);
  final dataDirectory = Directory(p.join(supportDirectory.path, 'data'));
  final originalsDirectory = Directory(p.join(supportDirectory.path, 'originals'));
  const storage = PlatformStorageGateway();
  for (final directory in [dataDirectory, originalsDirectory]) {
    await directory.create(recursive: true);
    await storage.excludeFromBackup(directory.path);
  }
  final opener = EncryptedDatabaseOpener(keys: DatabaseKeyStore(secureStore), directory: dataDirectory);
  final database = await opener.open();
  return AppServices(
    config: config ?? AppConfig.fromEnvironment(),
    appInfo: appInfo,
    secureStore: secureStore,
    database: database,
    vault: EncryptedOriginalsVault(directory: originalsDirectory, keys: VaultKeyStore(secureStore)),
    storeWasReplaced: opener.replacedUnreadableStore,
  );
}

/// iOS keeps Keychain items after an app is deleted. A marker file in the app
/// sandbox (removed on uninstall) tells a fresh install apart, so tokens and
/// keys from a previous installation are never reused.
Future<void> clearSecretsAfterReinstall(SecureStore secureStore, Directory supportDirectory) async {
  final marker = File(p.join(supportDirectory.path, '.installation'));
  if (marker.existsSync()) return;
  await secureStore.deleteAll();
  await supportDirectory.create(recursive: true);
  await marker.writeAsString(DateTime.now().toUtc().toIso8601String(), flush: true);
}

/// Minimal app shown when start-up fails.
class StartupErrorApp extends StatelessWidget {
  const StartupErrorApp({super.key, required this.title, required this.message, this.onRetry, this.actionLabel = 'Try again'});

  final String title;
  final String message;
  final Future<void> Function()? onRetry;
  final String actionLabel;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Solara Field',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light(),
      home: ScreenScaffold(
        header: const BrandHeader(),
        body: ScreenBody(
          content: [
            const Align(
              alignment: Alignment.centerLeft,
              child: Mark(icon: LucideIcons.shieldAlert, tone: Tone.red),
            ),
            ScreenTitle(title: title, subtitle: message),
          ],
          bottom: [
            if (onRetry != null)
              PrimaryButton(label: actionLabel, icon: LucideIcons.refreshCw, onPressed: () => unawaited(onRetry!())),
          ],
        ),
      ),
    );
  }
}
