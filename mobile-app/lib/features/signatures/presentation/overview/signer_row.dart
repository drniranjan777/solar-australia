import 'dart:async';

import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/signing/signing_models.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../jobs/presentation/shared/app_sheet.dart';
import '../../domain/signature_text.dart';

/// One signer on M17. Other people's rows show their status only, never the
/// content of their declaration.
class SignerRow extends StatelessWidget {
  const SignerRow({super.key, required this.signer, required this.time, required this.now, this.onOpenOwn});

  final JobSigner signer;
  final SiteTime time;
  final DateTime now;

  /// Opens the signed-in user's own request; null for everybody else's row.
  final VoidCallback? onOpenOwn;

  static IconData _icon(SignerRole role) => switch (role) {
        SignerRole.installer => LucideIcons.hardHat,
        SignerRole.designer => LucideIcons.pencilRuler,
        SignerRole.electrician => LucideIcons.zap,
        SignerRole.customer || SignerRole.unknown => LucideIcons.userRound,
      };

  Widget _pill() {
    final pill = signerPill(signer.status);
    return Pill(label: pill.label, tone: pill.tone, icon: lucideIcon(pill.icon));
  }

  @override
  Widget build(BuildContext context) => ListItemRow(
        leading: Mark(icon: _icon(signer.role), tone: signerPill(signer.status).tone),
        title: signer.roleLabel,
        subtitle: signerSubtitle(signer, time, now),
        trailing: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 130), child: _pill()),
        onTap: onOpenOwn ?? () => unawaited(_showStatus(context)),
      );

  Future<void> _showStatus(BuildContext context) {
    final channel = switch (signer.channel) {
      'app' || 'in_app' => 'Solara field app',
      'in_person' => 'In person',
      'email' => 'Email link',
      'sms' => 'SMS link',
      'email_and_sms' => 'Email and SMS link',
      _ => null,
    };
    return showAppSheet<void>(
      context,
      title: signer.roleLabel,
      children: (_) => [
        Align(alignment: Alignment.centerLeft, child: _pill()),
        Panel(
          key: const Key('signer.status'),
          divided: true,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          children: [
            KeyValueRow(label: 'Name', value: signer.signerName ?? 'Not available'),
            if (signer.signedAt case final at?) KeyValueRow(label: 'Signed', value: time.dateTime(at)),
            if (signer.status == SignatureStatus.linkSent)
              if (signer.linkExpiresAt case final at?) KeyValueRow(label: 'Link expires', value: time.dateTime(at)),
            if (channel != null) KeyValueRow(label: 'Channel', value: channel),
            if (signer.reason case final reason?) KeyValueRow(label: 'Reason', value: reason),
          ],
        ),
      ],
    );
  }
}
