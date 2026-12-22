import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../network/api_error.dart';
import '../providers.dart';
import '../theme/solara_tokens.dart';
import '../widgets/widgets.dart';
import 'document_picker.dart' show documentMimeType;
import 'document_providers.dart';
import 'pdf_view.dart';

/// A server document inside the app. It is downloaded for this view and cannot
/// be saved or shared. Copies the PDF renderer writes go when it is closed.
class DocumentScreen extends ConsumerWidget {
  const DocumentScreen({super.key, required this.documentId, required this.fileName, required this.versionLabel});

  final String documentId;
  final String fileName;
  final String versionLabel;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final provider = documentBytesProvider(documentId);
    ref.listen(onlineProvider, (before, now) {
      if (now.value == true && before?.value == false) ref.invalidate(provider);
    });
    final content = ref.watch(provider);
    final bytes = content.value;
    final error = content.error;
    return ScreenScaffold(
      header: AppHeader(title: fileName, onBack: () => Navigator.of(context).pop()),
      body: bytes != null
          ? _pages(bytes, '$fileName $versionLabel')
          : ScreenBody(
              content: [
                if (error == null || content.isLoading)
                  const SkeletonPanel(semanticLabel: 'Opening document')
                else if (error is ApiError && error.isNetworkProblem)
                  AlertBox(
                    key: const Key('document.offline'),
                    tone: Tone.yellow,
                    icon: LucideIcons.wifiOff,
                    title: "You're offline",
                    message: 'Connect to open the document. It is not kept on this device.',
                    action: Align(
                      alignment: Alignment.centerLeft,
                      child: LinkButton(
                        label: 'Retry',
                        icon: LucideIcons.refreshCw,
                        onPressed: () => ref.invalidate(provider),
                      ),
                    ),
                  )
                else
                  FeedProblem(
                    error: error is ApiError ? error : ApiError.invalidResponse(),
                    failureTitle: "We couldn't open the document",
                    onRetry: () => ref.invalidate(provider),
                  ),
              ],
            ),
    );
  }

  static Widget _pages(Uint8List bytes, String title) => (documentMimeType(bytes) ?? '').startsWith('image/')
      ? InteractiveViewer(
          maxScale: 5,
          child: Center(
            child: Image.memory(bytes, semanticLabel: title, errorBuilder: (_, _, _) => const _Unreadable()),
          ),
        )
      : PdfPagesView(bytes: bytes, title: title);
}

class _Unreadable extends StatelessWidget {
  const _Unreadable();

  @override
  Widget build(BuildContext context) => const Padding(
        padding: EdgeInsets.all(18),
        child: AlertBox(
          tone: Tone.red,
          icon: LucideIcons.circleAlert,
          title: "This document can't be shown",
          message: 'Ask the office to upload it again.',
        ),
      );
}
