import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/theme/solara_tokens.dart';
import '../../../core/widgets/widgets.dart';

/// Terminal states of M32 that replace the form.
enum ActivationBlock { unusable, alreadyActive, webOnly }

class InvitationSkeleton extends StatelessWidget {
  const InvitationSkeleton({super.key});

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    Widget bar(double width) => Container(
          height: 14,
          width: width,
          decoration: BoxDecoration(color: tokens.photoPlaceholder, borderRadius: BorderRadius.circular(6)),
        );
    return Semantics(
      label: 'Loading your invitation',
      liveRegion: true,
      child: ExcludeSemantics(
        child: Panel(
          title: 'Your account',
          children: [bar(180), bar(140), bar(110)],
        ),
      ),
    );
  }
}

class BlockedActivation extends StatelessWidget {
  const BlockedActivation({super.key, required this.block, required this.companyName, required this.onBackToSignIn});

  final ActivationBlock block;
  final String? companyName;
  final VoidCallback onBackToSignIn;

  @override
  Widget build(BuildContext context) {
    final children = switch (block) {
      ActivationBlock.unusable => <Widget>[
          const Align(alignment: Alignment.centerLeft, child: Mark(icon: LucideIcons.clock4, tone: Tone.neutral)),
          ScreenTitle(
            title: "This invitation can't be used",
            subtitle: 'Ask ${companyName ?? 'your company administrator'} to send a new invitation.',
          ),
        ],
      ActivationBlock.alreadyActive => const <Widget>[
          AlertBox(
            key: Key('activate.alreadyActive'),
            tone: Tone.green,
            icon: LucideIcons.circleCheck,
            title: 'Your account is already active',
            message: 'Sign in with your password.',
            liveRegion: true,
          ),
        ],
      ActivationBlock.webOnly => const <Widget>[
          AlertBox(
            key: Key('activate.webOnly'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            title: 'This invitation is for the web portal',
            message: 'Sign in on a computer.',
            liveRegion: true,
          ),
        ],
    };
    return ScreenScaffold(
      header: AppHeader(title: 'Activate account', onBack: onBackToSignIn, backTooltip: 'Back to sign in'),
      body: ScreenBody(
        content: children,
        bottom: [
          PrimaryButton(
            key: const Key('activate.backToSignIn'),
            label: block == ActivationBlock.alreadyActive ? 'Sign in' : 'Back to sign in',
            icon: block == ActivationBlock.alreadyActive ? LucideIcons.arrowRight : LucideIcons.arrowLeft,
            onPressed: onBackToSignIn,
          ),
        ],
      ),
    );
  }
}
