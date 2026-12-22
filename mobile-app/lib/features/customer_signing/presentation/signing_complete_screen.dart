import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/theme/solara_tokens.dart';
import '../../../core/time/site_time.dart';
import '../../../core/widgets/widgets.dart';
import '../application/customer_flow.dart';
import 'customer_page.dart';

/// M21: the server has the signature.
class SigningCompleteScreen extends ConsumerWidget {
  const SigningCompleteScreen({super.key, required this.signed});

  final FlowSigned signed;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final receipt = signed.receipt;
    final name = signed.firstName;
    return CustomerPage(
      content: [
        const SizedBox(height: 9),
        const Align(alignment: Alignment.centerLeft, child: Mark(icon: LucideIcons.circleCheck, tone: Tone.green)),
        ScreenTitle(
          title: name == null ? 'Thank you' : 'Thank you, $name',
          subtitle: 'Your signed installation record has been saved.',
        ),
        Panel(
          title: 'Confirmation',
          divided: true,
          children: receipt == null
              ? const [
                  Text(
                    "Your signature was received, but the confirmation details couldn't be shown. "
                    'Ask your installer for a copy.',
                    key: Key('customer.noReceipt'),
                  ),
                ]
              : [
                  KeyValueRow(label: 'Reference', value: receipt.reference),
                  KeyValueRow(label: 'Signed at', value: SiteTime(signed.timezone).timeWithZone(receipt.signedAt)),
                  KeyValueRow(label: 'Declaration', value: 'v${receipt.declarationVersion}'),
                  KeyValueRow(label: 'Copy sent to', value: receipt.copySentToMasked ?? 'Ask your installer for a copy'),
                ],
        ),
        const AlertBox(
          tone: Tone.green,
          icon: LucideIcons.circleCheck,
          title: 'This session has ended',
          message: "The signing link can no longer be used. If you are on the installer's device, please return it now.",
        ),
      ],
      bottom: [
        SecondaryButton(
          key: const Key('customer.close'),
          label: 'Close session',
          icon: LucideIcons.lockKeyhole,
          onPressed: () => ref.read(customerFlowProvider.notifier).close(),
        ),
      ],
    );
  }
}
