import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/network/api_error.dart';
import '../../../core/theme/solara_tokens.dart';
import '../application/auth_controller.dart';

/// Message box content for form-level errors.
@immutable
class FormMessage {
  const FormMessage({required this.tone, required this.icon, required this.message, this.title});

  const FormMessage.offline(this.message)
      : tone = Tone.yellow,
        icon = LucideIcons.wifiOff,
        title = 'No connection';

  const FormMessage.error(this.message, {this.title})
      : tone = Tone.red,
        icon = LucideIcons.circleAlert;

  const FormMessage.success(this.message, {this.title})
      : tone = Tone.green,
        icon = LucideIcons.circleCheck;

  factory FormMessage.fromNotice(AuthNotice notice) => switch (notice.kind) {
        AuthNoticeKind.success => FormMessage.success(notice.message),
        AuthNoticeKind.warning =>
          FormMessage(tone: Tone.yellow, icon: LucideIcons.triangleAlert, message: notice.message),
        AuthNoticeKind.error => FormMessage.error(notice.message),
      };

  final Tone tone;
  final IconData icon;
  final String? title;
  final String message;
}

/// Error copy of M01 and the other sign-in steps (field-app-1 M01 table).
abstract final class AuthCopy {
  static const String offlineSignIn = 'Connect to the internet to sign in.';

  static FormMessage signInError(ApiError error) {
    if (error.isNetworkProblem) return const FormMessage.offline(offlineSignIn);
    final message = switch (error.code) {
      'INVALID_CREDENTIALS' || 'VALIDATION_FAILED' => 'Check your email or mobile and password.',
      'ACCOUNT_LOCKED' || 'LOCKED' => 'Too many attempts. Try again in 15 minutes or reset your password.',
      'NO_APP_ACCESS' => 'Your role does not include mobile app access. Ask your company administrator.',
      'INVITATION_PENDING' => 'Activate your invitation before signing in.',
      'ACCOUNT_DEACTIVATED' => 'Your access has been removed. Contact your company administrator.',
      'USER_SUSPENDED' => 'Your account is suspended. Contact your company administrator.',
      'COMPANY_ARCHIVED' => 'This company account is closed. Contact your company administrator.',
      'WORKSPACE_DENIED' => 'Your account cannot use the field app. Ask your company administrator.',
      'DEVICE_REVOKED' => 'This device was signed out by your administrator. Sign in again.',
      'MFA_ENROLMENT_REQUIRED' =>
        'Your company requires two-step verification. Set it up in the web portal, then sign in again.',
      'SELECTION_EXPIRED' || 'CHALLENGE_EXPIRED' => 'That sign-in step expired. Sign in again.',
      'TOO_MANY_REQUESTS' => 'Too many attempts. Wait a minute and try again.',
      _ => error.userMessage,
    };
    return FormMessage.error(message);
  }
}
