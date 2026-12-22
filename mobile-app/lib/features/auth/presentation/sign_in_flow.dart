import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/routing/routes.dart';
import '../application/auth_controller.dart';
import '../data/auth_repository.dart';
import 'company_picker_sheet.dart';

/// Arguments of the MFA step (`/sign-in/mfa`).
@immutable
class MfaChallengeArgs {
  const MfaChallengeArgs({required this.challengeToken, required this.rememberMe});

  final String challengeToken;
  final bool rememberMe;
}

/// Continues a multi-step sign-in until it completes or the user stops.
///
/// * [SignInComplete]: nothing to do — the router moves on.
/// * [SignInNeedsTerms]: shown by the activation screen itself.
/// * [SignInNeedsMfa]: opens the code screen.
/// * [SignInNeedsCompany]: asks for a company, then continues.
///
/// Errors from the follow-up calls propagate to the caller's error handling.
Future<void> continueSignIn(
  BuildContext context,
  WidgetRef ref,
  SignInStep step, {
  required bool rememberMe,
}) async {
  var next = step;
  while (true) {
    if (!context.mounted) return;
    switch (next) {
      case SignInComplete() || SignInNeedsTerms():
        return;
      case SignInNeedsMfa(:final challengeToken):
        // Not awaited: on success the router replaces the whole stack.
        unawaited(context.push(
          Routes.mfa,
          extra: MfaChallengeArgs(challengeToken: challengeToken, rememberMe: rememberMe),
        ));
        return;
      case SignInNeedsCompany(:final selectionToken, :final companies):
        final choice = await showCompanyPicker(context, companies);
        if (choice == null || !context.mounted) return;
        next = await ref.read(authControllerProvider.notifier).selectCompany(
              selectionToken: selectionToken,
              companyId: choice.companyId,
              rememberMe: rememberMe,
            );
    }
  }
}
