import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/signing/customer_mode.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/widgets/widgets.dart';
import 'customer_page.dart';
import 'return_to_app.dart';

/// M41: nothing about the job is left on screen. Only the installer gets
/// further, with "Return to app".
class SessionClosedScreen extends ConsumerWidget {
  const SessionClosedScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final requestSent = ref.watch(
      customerModeProvider.select((mode) => mode is CustomerModeLocked && mode.requestSent),
    );
    return CustomerPage(
      content: [
        const Align(alignment: Alignment.centerLeft, child: Mark(icon: LucideIcons.lockKeyhole)),
        const ScreenTitle(title: 'Session closed', subtitle: 'Your information is no longer displayed.'),
        const Text("You may close this page. If you are using the installer's device, return it to them."),
        if (requestSent)
          const AlertBox(
            key: Key('closed.requestSent'),
            tone: Tone.green,
            icon: LucideIcons.circleCheck,
            title: 'Request sent',
            message: 'Your installer will review the details and send a new link if needed.',
          ),
      ],
      bottom: const [ReturnToApp()],
    );
  }
}
