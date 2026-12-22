import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/theme/solara_tokens.dart';
import '../../../core/widgets/widgets.dart';
import '../application/customer_flow.dart';
import 'customer_page.dart';
import 'return_to_app.dart';

/// M54 on the installer's phone. It names no job, person or address. A new
/// session starts from M17, so "Return to app" replaces "Request a new link".
class SigningUnavailableScreen extends ConsumerWidget {
  const SigningUnavailableScreen({super.key, required this.reason});

  final UnavailableReason reason;

  @override
  Widget build(BuildContext context, WidgetRef ref) => CustomerPage(
        content: [
          const Align(
            alignment: Alignment.centerLeft,
            child: Mark(icon: LucideIcons.clock4, tone: Tone.yellow),
          ),
          switch (reason) {
            UnavailableReason.expired => const ScreenTitle(
                title: 'This session has expired',
                subtitle: 'Hand the device back to your installer to start again.',
              ),
            UnavailableReason.changed => const ScreenTitle(
                title: 'This record has changed',
                subtitle: 'Nothing was signed. Hand the device back to your installer to start again.',
              ),
            UnavailableReason.unconfirmed => const ScreenTitle(
                title: 'We could not confirm whether your signature was received',
                subtitle: 'Check the connection and try again. You do not need to sign again now.',
              ),
          },
        ],
        bottom: [
          if (reason == UnavailableReason.unconfirmed)
            PrimaryButton(
              key: const Key('customer.checkAgain'),
              label: 'Check again',
              icon: LucideIcons.refreshCw,
              onPressed: () => unawaited(ref.read(customerFlowProvider.notifier).retry()),
            ),
          const ReturnToApp(),
        ],
      );
}
