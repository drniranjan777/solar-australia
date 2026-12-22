import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/field_providers.dart';
import '../../../../core/network/api_error.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../application/serials_providers.dart';

/// A recorded photo: the encrypted original on this phone, otherwise the
/// server's copy, otherwise a plain statement that it cannot be shown.
class EvidencePhoto extends ConsumerWidget {
  const EvidencePhoto({super.key, this.captureId, this.assetId, required this.semanticLabel, required this.height, this.emptyMessage});

  final String? captureId;
  final String? assetId;
  final String semanticLabel;
  final double height;

  /// Shown when there is neither a capture nor an asset.
  final String? emptyMessage;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final id = captureId;
    final capture = id == null ? null : ref.watch(captureProvider(id));
    if (capture != null && capture.isLoading) return PhotoMessage(height: height, message: null);
    final record = capture?.value;
    if (record != null && record.hasOriginal) {
      return OriginalPhoto(captureId: record.id, semanticLabel: semanticLabel, height: height);
    }
    final remote = record?.row.serverAssetId ?? assetId;
    if (remote != null) return _ServerPhoto(assetId: remote, semanticLabel: semanticLabel, height: height);
    return PhotoMessage(height: height, message: emptyMessage ?? 'Original frame unavailable');
  }
}

class _ServerPhoto extends ConsumerStatefulWidget {
  const _ServerPhoto({required this.assetId, required this.semanticLabel, required this.height});

  final String assetId;
  final String semanticLabel;
  final double height;

  @override
  ConsumerState<_ServerPhoto> createState() => _ServerPhotoState();
}

class _ServerPhotoState extends ConsumerState<_ServerPhoto> {
  ImageProvider? _image;

  @override
  void dispose() {
    // Evidence does not stay in the global image cache.
    _image?.evict().ignore();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final asset = ref.watch(serverAssetProvider(widget.assetId));
    final url = asset.value?.previewUrl;
    if (url != null) {
      return PhotoPanel(
        image: _image = NetworkImage(url),
        semanticLabel: widget.semanticLabel,
        height: widget.height,
      );
    }
    if (asset.isLoading) return PhotoMessage(height: widget.height, message: null);
    final error = asset.error;
    final offline = error is ApiError && error.isNetworkProblem;
    return PhotoMessage(
      height: widget.height,
      message: offline ? 'The photo is stored with the job. Connect to see it.' : 'The photo could not be loaded.',
    );
  }
}

/// Photo area without a photo; a spinner while [message] is null.
class PhotoMessage extends StatelessWidget {
  const PhotoMessage({super.key, required this.height, required this.message});

  final double height;
  final String? message;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    final text = message;
    return Container(
      height: height,
      width: double.infinity,
      alignment: Alignment.center,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: tokens.photoPlaceholder, borderRadius: BorderRadius.circular(11)),
      child: text == null
          ? Semantics(label: 'Opening the photo', child: const CircularProgressIndicator())
          : SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(LucideIcons.imageOff, color: tokens.fieldLabel),
                  const SizedBox(height: 8),
                  Text(text, textAlign: TextAlign.center, style: TextStyle(fontSize: 12.5, color: tokens.fieldLabel)),
                ],
              ),
            ),
    );
  }
}
