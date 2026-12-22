import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/capture/storage_gateway.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';

/// Warning while the device is running out of space; null otherwise.
AlertBox? storageAlert(WidgetRef ref) => switch (ref.watch(storageLevelProvider).value) {
      StorageLevel.low => const AlertBox(
          key: Key('storage.low'),
          tone: Tone.yellow,
          icon: LucideIcons.hardDrive,
          title: 'Storage is low',
          message: 'Free up space on this device so new photos can be saved. Keep the app installed.',
        ),
      StorageLevel.full => const AlertBox(
          key: Key('storage.full'),
          tone: Tone.red,
          icon: LucideIcons.hardDrive,
          title: 'Not enough storage for new photos',
          message: 'Free up space on this device before the next capture. Saved originals are safe.',
        ),
      _ => null,
    };
