import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/network/api_error.dart';
import '../../../core/routing/routes.dart';
import '../../../core/utils/validators.dart';
import '../../../core/widgets/widgets.dart';
import '../application/auth_controller.dart';
import 'auth_copy.dart';
import 'sign_in_flow.dart';

/// Second sign-in step for `mfa_required`: authenticator code or recovery code.
class MfaScreen extends ConsumerStatefulWidget {
  const MfaScreen({super.key, required this.args});

  final MfaChallengeArgs args;

  @override
  ConsumerState<MfaScreen> createState() => _MfaScreenState();
}

class _MfaScreenState extends ConsumerState<MfaScreen> {
  final _code = TextEditingController();
  bool _useRecoveryCode = false;
  bool _submitting = false;
  bool _expired = false;
  String? _codeError;
  FormMessage? _error;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  void _toggleMode() {
    setState(() {
      _useRecoveryCode = !_useRecoveryCode;
      _code.clear();
      _codeError = null;
      _error = null;
    });
  }

  Future<void> _submit() async {
    if (_submitting || _expired) return;
    final error = _useRecoveryCode
        ? Validators.recoveryCodeError(_code.text)
        : Validators.sixDigitCodeError(_code.text, emptyMessage: 'Enter the 6-digit code from your authenticator app.');
    setState(() {
      _codeError = error;
      _error = null;
    });
    if (error != null) return;
    setState(() => _submitting = true);
    try {
      final step = await ref.read(authControllerProvider.notifier).verifyMfa(
            challengeToken: widget.args.challengeToken,
            code: _useRecoveryCode ? null : Validators.compactCode(_code.text),
            recoveryCode: _useRecoveryCode ? _code.text.trim().toLowerCase() : null,
            rememberMe: widget.args.rememberMe,
          );
      if (!mounted) return;
      await continueSignIn(context, ref, step, rememberMe: widget.args.rememberMe);
    } on ApiError catch (error) {
      if (!mounted) return;
      setState(() {
        switch (error.code) {
          case 'MFA_CODE_INVALID':
            _codeError = _useRecoveryCode
                ? "That recovery code didn't work. Check it and try again."
                : "That code didn't work. Check your authenticator app and try again.";
          case 'CHALLENGE_EXPIRED' || 'SELECTION_EXPIRED':
            _expired = true;
            _error = AuthCopy.signInError(error);
          default:
            _error = AuthCopy.signInError(error);
        }
      });
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ScreenScaffold(
      header: AppHeader(title: 'Two-step verification', onBack: () => context.go(Routes.signIn)),
      body: ScreenBody(
        content: [
          ScreenTitle(
            title: _useRecoveryCode ? 'Use a recovery code' : 'Enter your code',
            subtitle: _useRecoveryCode
                ? 'Enter one of the recovery codes you saved when you set up two-step verification.'
                : 'Open your authenticator app and enter the 6-digit code for Solara.',
          ),
          FieldInput(
            key: ValueKey(_useRecoveryCode),
            label: _useRecoveryCode ? 'Recovery code' : 'Verification code',
            controller: _code,
            fieldKey: const Key('mfa.code'),
            errorText: _codeError,
            enabled: !_submitting && !_expired,
            keyboardType: _useRecoveryCode ? TextInputType.visiblePassword : TextInputType.number,
            textInputAction: TextInputAction.done,
            autofillHints: _useRecoveryCode ? null : const [AutofillHints.oneTimeCode],
            inputFormatters: _useRecoveryCode
                ? [LengthLimitingTextInputFormatter(9)]
                : [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)],
            style: const TextStyle(fontSize: 18, letterSpacing: 4),
            onSubmitted: (_) => _submit(),
          ),
          Align(
            alignment: Alignment.centerLeft,
            child: LinkButton(
              label: _useRecoveryCode ? 'Use your authenticator app' : 'Use a recovery code instead',
              onPressed: _submitting || _expired ? null : _toggleMode,
            ),
          ),
        ],
        bottom: [
          if (_error != null)
            AlertBox(
              key: const Key('mfa.error'),
              tone: _error!.tone,
              icon: _error!.icon,
              title: _error!.title,
              message: _error!.message,
              liveRegion: true,
            ),
          if (_expired)
            PrimaryButton(label: 'Back to sign in', icon: LucideIcons.arrowLeft, onPressed: () => context.go(Routes.signIn))
          else ...[
            PrimaryButton(
              key: const Key('mfa.submit'),
              label: 'Verify',
              icon: LucideIcons.shieldCheck,
              loading: _submitting,
              onPressed: _submit,
            ),
            LinkButton(label: 'Back to sign in', onPressed: _submitting ? null : () => context.go(Routes.signIn)),
          ],
        ],
      ),
    );
  }
}
