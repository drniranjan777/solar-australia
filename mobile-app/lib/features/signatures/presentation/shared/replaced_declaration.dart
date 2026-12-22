import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/routing/routes.dart';
import '../../../../core/signing/signing_models.dart';
import '../../../../core/signing/signing_providers.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../domain/signature_text.dart';
import 'signature_navigation.dart';

/// A material change replaced this declaration by a new one with its own
/// request. Leads there, so the signer reads the version they will sign.
class ReplacedDeclarationAlert extends ConsumerWidget {
  const ReplacedDeclarationAlert({super.key, required this.request});

  final SignatureRequest request;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final feed = ref.watch(jobSignaturesProvider(request.jobId)).value;
    final signatures = feed?.data;
    // The saved list may still name the replaced request.
    final current = feed == null || feed.refreshing
        ? null
        : signatures?.signers
            .where((s) =>
                s.isCurrentUser &&
                s.role == request.role &&
                s.requestId != null &&
                s.requestId != request.requestId &&
                isOpenRequest(s.status))
            .firstOrNull;
    final version = signatures?.declarationVersion;
    return AlertBox(
      key: const Key('declaration.invalidated'),
      tone: Tone.red,
      icon: LucideIcons.circleAlert,
      title: 'Re-sign required',
      message: current == null
          ? 'The job changed, so v${request.declarationVersion} can no longer be signed.'
          : 'Declaration updated${version == null ? '' : ' to v$version'}. Review the new version before signing.',
      liveRegion: true,
      action: Align(
        alignment: Alignment.centerLeft,
        child: current == null
            ? LinkButton(label: 'See all signatures', onPressed: () => backToSignatures(context, request.jobId))
            : LinkButton(
                key: const Key('declaration.openCurrent'),
                label: 'Open the new declaration',
                icon: LucideIcons.arrowRight,
                onPressed: () => context.pushReplacement(
                  current.role == SignerRole.designer
                      ? Routes.designReview(request.jobId)
                      : Routes.declaration(request.jobId, current.requestId!),
                ),
              ),
      ),
    );
  }
}
