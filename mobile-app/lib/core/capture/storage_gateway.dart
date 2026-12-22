import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Free space on the device and OS-backup exclusion.
abstract interface class StorageGateway {
  /// Bytes available to the app, or null when the platform cannot tell.
  Future<int?> freeBytes();

  /// Keeps [path] out of iCloud and iTunes backups. Android backups are off in
  /// the manifest.
  Future<void> excludeFromBackup(String path);
}

/// Channel implemented in MainActivity.kt and AppDelegate.swift.
class PlatformStorageGateway implements StorageGateway {
  const PlatformStorageGateway();

  static const MethodChannel _channel = MethodChannel('au.com.solara.field/storage');

  @override
  Future<int?> freeBytes() async {
    try {
      return await _channel.invokeMethod<int>('freeBytes');
    } on PlatformException {
      return null;
    } on MissingPluginException {
      // Background engine: the channel belongs to the app's own engine.
      return null;
    }
  }

  @override
  Future<void> excludeFromBackup(String path) async {
    try {
      await _channel.invokeMethod<void>('excludeFromBackup', path);
    } on MissingPluginException {
      return;
    }
  }
}

final storageGatewayProvider = Provider<StorageGateway>((ref) => const PlatformStorageGateway());

enum StorageLevel { unknown, ok, low, full }

/// Technical storage limits of §0.7: a photo needs room for its temporary file
/// and its encrypted copy. They protect evidence and are not business policy.
abstract final class StorageLimits {
  static const int warnBelowBytes = 500 * 1000 * 1000;
  static const int blockBelowBytes = 100 * 1000 * 1000;

  static StorageLevel levelOf(int? freeBytes) {
    if (freeBytes == null) return StorageLevel.unknown;
    if (freeBytes < blockBelowBytes) return StorageLevel.full;
    return freeBytes < warnBelowBytes ? StorageLevel.low : StorageLevel.ok;
  }
}

/// Current storage level; invalidate after captures or purges.
final storageLevelProvider = FutureProvider.autoDispose<StorageLevel>(
  (ref) async => StorageLimits.levelOf(await ref.watch(storageGatewayProvider).freeBytes()),
);
