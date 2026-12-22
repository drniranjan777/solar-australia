import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/routing/routes.dart';
import '../../../core/signing/customer_mode.dart';
import '../../../core/signing/customer_mode_frame.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/widgets/widgets.dart';
import '../application/customer_flow.dart';
import 'change_request_screen.dart';
import 'customer_page.dart';
import 'review_screen.dart';
import 'session_closed_screen.dart';
import 'sign_screen.dart';
import 'signing_complete_screen.dart';
import 'signing_unavailable_screen.dart';

final _hasSession = Provider.autoDispose<bool>(
  (ref) => ref.watch(customerModeProvider.select((mode) => mode is CustomerModeLocked && mode.session != null)),
);

/// Around all steps: locks the way back, protects the screen and ends an idle
/// session.
class CustomerSigningShell extends ConsumerWidget {
  const CustomerSigningShell({super.key, required this.child});

  final Widget child;

  /// M21 closes by itself after this time (field-app-1 M21).
  static const Duration completeIdle = Duration(minutes: 2);

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final flow = ref.watch(_hasSession) ? ref.watch(customerFlowProvider) : null;
    // Lives as long as the session, so "Review details" keeps the drawing.
    if (flow != null) ref.watch(signatureDraftProvider);
    return CustomerModeFrame(
      idle: switch (flow) {
        FlowReady(:final view) => Duration(minutes: view.idleMinutes),
        FlowSigned() => completeIdle,
        _ => null,
      },
      child: child,
    );
  }
}

/// One step of the customer's session. The state of the session decides what
/// is shown; the address follows it.
class CustomerSigningScreen extends ConsumerWidget {
  const CustomerSigningScreen({super.key, required this.requestId, required this.step});

  final String requestId;
  final CustomerStep step;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (!ref.watch(_hasSession)) return const SessionClosedScreen();

    final flow = ref.watch(customerFlowProvider);
    final shown = stepFor(flow, step);
    if (shown != step) _follow(context, shown);

    return switch (flow) {
      FlowLoading() =>
        const CustomerPage(content: [SkeletonPanel(lines: 8, semanticLabel: 'Loading your installation')]),
      FlowFailed(:final error) => CustomerPage(
          content: [
            AlertBox(
              key: const Key('customer.loadError'),
              tone: Tone.red,
              icon: LucideIcons.circleAlert,
              title: "We couldn't load your installation",
              message: error.isNetworkProblem
                  ? 'No connection. Hand the device back to your installer.'
                  : 'Try again, or hand the device back to your installer.',
              liveRegion: true,
            ),
          ],
          bottom: [
            PrimaryButton(
              key: const Key('customer.retry'),
              label: 'Try again',
              icon: LucideIcons.refreshCw,
              onPressed: () => unawaited(ref.read(customerFlowProvider.notifier).retry()),
            ),
            const CloseSessionLink(),
          ],
        ),
      FlowSigned() => SigningCompleteScreen(signed: flow),
      FlowUnavailable(:final reason) => SigningUnavailableScreen(reason: reason),
      FlowReady(:final view, :final changed) => switch (shown) {
          CustomerStep.sign => CustomerSignScreen(view: view, onReview: () => _go(context, CustomerStep.review)),
          CustomerStep.change =>
            ChangeRequestScreen(view: view, onBack: () => _go(context, CustomerStep.review)),
          _ => CustomerReviewScreen(
              view: view,
              changed: changed,
              onSign: () {
                ref.read(customerFlowProvider.notifier).acknowledgeChange();
                _go(context, CustomerStep.sign);
              },
              onChange: () => _go(context, CustomerStep.change),
            ),
        },
    };
  }

  void _go(BuildContext context, CustomerStep to) =>
      context.go(Routes.customerReview(requestId, step: to.segment));

  void _follow(BuildContext context, CustomerStep to) => WidgetsBinding.instance.addPostFrameCallback((_) {
        // A page that is already leaving must not move the one that replaced it.
        if (context.mounted && (ModalRoute.of(context)?.isCurrent ?? false)) _go(context, to);
      });
}

/// Way out for a customer who neither signs nor asks for a change.
class CloseSessionLink extends ConsumerWidget {
  const CloseSessionLink({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => LinkButton(
        key: const Key('customer.close'),
        label: 'Close session',
        icon: LucideIcons.lockKeyhole,
        onPressed: () => ref.read(customerFlowProvider.notifier).close(),
      );
}
