import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../field/field_providers.dart';
import '../theme/solara_tokens.dart';
import 'photo_panel.dart';

/// An original from the encrypted vault. The bytes are decrypted in memory for
/// as long as the photo is shown and are never written to disk.
class OriginalPhoto extends ConsumerStatefulWidget {
  const OriginalPhoto({
    super.key,
    required this.captureId,
    required this.semanticLabel,
    this.height = 202,
    this.overlay,
    this.unavailableMessage = 'The original is no longer on this device. It is stored with the job.',
  });

  final String captureId;
  final String semanticLabel;
  final double height;
  final Widget? overlay;

  /// Shown after the original was removed because the server has it.
  final String unavailableMessage;

  @override
  ConsumerState<OriginalPhoto> createState() => _OriginalPhotoState();
}

class _OriginalPhotoState extends ConsumerState<OriginalPhoto> {
  ImageProvider? _image;

  @override
  void dispose() {
    // Decoded evidence does not stay in the global image cache.
    _image?.evict().ignore();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final bytes = ref.watch(originalBytesProvider(widget.captureId));
    final data = bytes.value;
    if (data != null) {
      // Decoded at display size: sensor originals are too large to show in full.
      final image = _image = ResizeImage(MemoryImage(data), width: 1200, policy: ResizeImagePolicy.fit);
      return PhotoPanel(
        image: image,
        height: widget.height,
        semanticLabel: widget.semanticLabel,
        overlay: widget.overlay,
      );
    }
    final tokens = SolaraTokens.of(context);
    return ClipRRect(
      borderRadius: BorderRadius.circular(11),
      child: Container(
        height: widget.height,
        width: double.infinity,
        color: tokens.photoPlaceholder,
        alignment: Alignment.center,
        padding: const EdgeInsets.all(16),
        child: bytes.isLoading
            ? Semantics(label: 'Opening the photo', child: const CircularProgressIndicator())
            : SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(LucideIcons.imageOff, color: tokens.muted),
                    const SizedBox(height: 8),
                    Text(
                      bytes.hasError ? 'The original could not be opened.' : widget.unavailableMessage,
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 12.5, color: tokens.muted),
                    ),
                  ],
                ),
              ),
      ),
    );
  }
}
