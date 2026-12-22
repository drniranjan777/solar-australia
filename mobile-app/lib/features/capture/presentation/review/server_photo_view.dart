import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/models/server_asset.dart';
import '../../../../core/network/api_error.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/utils/field_formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../application/capture_support.dart';
import '../widgets/capture_widgets.dart';

/// View mode for an original that only the server holds, e.g. taken on
/// another device. Needs a connection; nothing is kept on this device.
class ServerPhotoView extends ConsumerWidget {
  const ServerPhotoView({super.key, required this.assetId, required this.onDone});

  final String assetId;
  final VoidCallback onDone;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final asset = ref.watch(serverAssetProvider(assetId));
    final error = asset.error;
    final data = asset.isLoading ? null : asset.value;
    return ScreenBody(
      content: [
        if (asset.isLoading)
          const SkeletonPanel(lines: 4, semanticLabel: 'Opening the photo')
        else if (error is ApiError && error.statusCode == 404)
          const EmptyPanel(
            title: 'This photo is not available',
            message: 'It is not on this device, and the server did not find it for you.',
            icon: LucideIcons.imageOff,
          )
        else if (data == null)
          FeedProblem(
            error: error is ApiError ? error : ApiError.invalidResponse(),
            failureTitle: "This photo couldn't be opened.",
            onRetry: () => ref.invalidate(serverAssetProvider(assetId)),
          )
        else ...[
          if (data.previewUrl == null) const _NoPreview() else _Preview(url: data.previewUrl!, asset: data),
          HeadingWithPill(
            title: 'Capture details',
            pill: data.restrictedReason == null
                ? const Pill(label: 'On the server', tone: Tone.green, icon: LucideIcons.circleCheck)
                : const Pill(label: 'Held for review', tone: Tone.yellow, icon: LucideIcons.shieldAlert),
          ),
          Panel(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 7),
            divided: true,
            children: [
              ReadingRow(
                label: 'Distance from site',
                value: data.distanceM == null ? 'Not available' : FieldFormatters.distance(data.distanceM!),
                tone: data.withinRadius == false ? Tone.red : null,
                icon: data.withinRadius == false ? 'alert-circle' : null,
              ),
              ReadingRow(
                label: 'GPS accuracy',
                value: data.accuracyM == null ? 'Not available' : FieldFormatters.accuracy(data.accuracyM!),
              ),
              ReadingRow(label: 'Time', value: data.capturedAtLocal),
              ReadingRow(label: 'Uploaded', value: data.serverReceivedAtLocal),
            ],
          ),
        ],
      ],
      bottom: [PrimaryButton(key: const Key('review.done'), label: 'Done', onPressed: onDone)],
    );
  }
}

class _Preview extends StatefulWidget {
  const _Preview({required this.url, required this.asset});

  final String url;
  final ServerAsset asset;

  @override
  State<_Preview> createState() => _PreviewState();
}

class _PreviewState extends State<_Preview> {
  late final NetworkImage _image = NetworkImage(widget.url);

  @override
  void dispose() {
    // Evidence does not stay in the global image cache.
    _image.evict().ignore();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ClipRRect(
        borderRadius: BorderRadius.circular(11),
        child: Image(
          image: _image,
          height: 220,
          width: double.infinity,
          fit: BoxFit.cover,
          semanticLabel: 'Photo for ${widget.asset.slotLabel ?? widget.asset.caption}',
          errorBuilder: (context, error, stackTrace) => const _NoPreview(),
        ),
      );
}

class _NoPreview extends StatelessWidget {
  const _NoPreview();

  @override
  Widget build(BuildContext context) => const AlertBox(
        tone: Tone.neutral,
        icon: LucideIcons.imageOff,
        message: 'The preview is not available right now. The original is stored with the job.',
      );
}
