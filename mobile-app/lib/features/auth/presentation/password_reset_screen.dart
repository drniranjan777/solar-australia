import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/network/api_error.dart';
import '../../../core/providers.dart';
import '../../../core/routing/routes.dart';
import '../../../core/utils/validators.dart';
import '../../../core/widgets/widgets.dart';
import '../application/auth_controller.dart';
import 'auth_copy.dart';
import 'password_rules.dart';

/// Password reset (M01 "Reset password"): request a 6-digit code, then set a
/// new password with it. A reset link (`?token=`) skips straight to step 2.
class PasswordResetScreen extends ConsumerStatefulWidget {
  const PasswordResetScreen({super.key, this.initialLogin, this.token});

  final String? initialLogin;
  final String? token;

  @override
  ConsumerState<PasswordResetScreen> createState() => _PasswordResetScreenState();
}

enum _ResetStep { request, reset }

class _PasswordResetScreenState extends ConsumerState<PasswordResetScreen> {
  static const Duration _resendCooldown = Duration(seconds: 60);

  late final TextEditingController _login = TextEditingController(text: widget.initialLogin ?? '');
  final _code = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();

  late _ResetStep _step = widget.token == null ? _ResetStep.request : _ResetStep.reset;
  bool _submitting = false;
  String? _loginError, _codeError, _passwordError, _confirmError;
  FormMessage? _message;
  Timer? _cooldownTimer;
  int _cooldownSeconds = 0;
  late String _sentTo = widget.initialLogin ?? '';

  bool get _tokenMode => widget.token != null;

  /// Known only when the code was sent to an email address.
  String? get _emailName => _sentTo.contains('@') ? _sentTo.split('@').first : null;

  @override
  void dispose() {
    _cooldownTimer?.cancel();
    _login.dispose();
    _code.dispose();
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  void _startCooldown() {
    _cooldownTimer?.cancel();
    setState(() => _cooldownSeconds = _resendCooldown.inSeconds);
    _cooldownTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) return timer.cancel();
      setState(() => _cooldownSeconds--);
      if (_cooldownSeconds <= 0) timer.cancel();
    });
  }

  Future<void> _requestCode() async {
    final loginError = Validators.loginError(_login.text);
    setState(() {
      _loginError = loginError;
      _message = null;
    });
    if (loginError != null) return;
    final login = Validators.parseLogin(_login.text)!.value;
    setState(() => _submitting = true);
    try {
      await ref.read(authRepositoryProvider).requestPasswordResetCode(login);
      if (!mounted) return;
      setState(() {
        _sentTo = login;
        _step = _ResetStep.reset;
        _message = const FormMessage.success("If an account matches, we've sent a 6-digit code.");
      });
      _startCooldown();
    } on ApiError catch (error) {
      _showError(error);
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _reset() async {
    final codeError = _tokenMode
        ? null
        : Validators.sixDigitCodeError(_code.text, emptyMessage: 'Enter the 6-digit code we sent you.');
    final passwordError = Validators.newPasswordError(_password.text, emailLocalPart: _emailName);
    final confirmError = Validators.confirmPasswordError(_password.text, _confirm.text);
    setState(() {
      _codeError = codeError;
      _passwordError = passwordError;
      _confirmError = passwordError == null ? confirmError : null;
      _message = null;
    });
    if (codeError != null || passwordError != null || _confirmError != null) return;
    setState(() => _submitting = true);
    try {
      await ref.read(authRepositoryProvider).resetPassword(
            token: widget.token,
            login: _tokenMode ? null : _sentTo,
            code: _tokenMode ? null : Validators.compactCode(_code.text),
            newPassword: _password.text,
          );
      if (!mounted) return;
      TextInput.finishAutofillContext();
      ref.read(authControllerProvider.notifier).showNotice(AuthNotice.passwordUpdated);
      context.go(Routes.signIn);
    } on ApiError catch (error) {
      _showError(error);
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  void _showError(ApiError error) {
    if (!mounted) return;
    setState(() {
      if (error.isNetworkProblem) {
        _message = const FormMessage.offline('Connect to the internet to reset your password.');
        return;
      }
      switch (error.code) {
        case 'PASSWORD_POLICY':
          _passwordError = error.fieldError('newPassword') ?? error.fieldError('password') ?? error.userMessage;
        case 'INVALID_CODE' || 'CODE_INVALID' || 'RESET_CODE_INVALID' || 'INVALID_DETAILS':
          final left = error.attemptsLeft;
          _codeError = left == null
              ? "That code is incorrect or has expired. Check it or send a new code."
              : 'That code is incorrect. ${left == 1 ? '1 attempt' : '$left attempts'} left.';
        case 'INVALID_TOKEN' || 'TOKEN_INVALID' || 'RESET_TOKEN_INVALID' || 'TOKEN_EXPIRED' || 'GONE':
          _message = const FormMessage.error(
            'This reset link has expired or was already used. Request a new code below.',
            title: 'Link expired',
          );
        case 'TOO_MANY_REQUESTS':
          _message = const FormMessage.error('Too many attempts. Wait a minute and try again.');
        default:
          _message = FormMessage.error(error.userMessage);
      }
    });
  }

  void _restartWithCode() {
    setState(() {
      _message = null;
      _step = _ResetStep.request;
    });
  }

  @override
  Widget build(BuildContext context) {
    final online = ref.watch(onlineProvider).value ?? true;
    final isRequest = _step == _ResetStep.request;
    final message = _message ??
        (online ? null : const FormMessage.offline('Connect to the internet to reset your password.'));
    return ScreenScaffold(
      header: AppHeader(
        title: 'Reset password',
        onBack: () => context.canPop() ? context.pop() : context.go(Routes.signIn),
      ),
      body: AutofillGroup(
        child: ScreenBody(
          content: [
            ScreenTitle(
              title: isRequest ? 'Reset your password' : 'Set a new password',
              subtitle: isRequest
                  ? "Enter your work email or mobile. We'll send you a 6-digit code."
                  : _tokenMode
                      ? 'Choose a new password for your account.'
                      : 'Enter the code we sent to $_sentTo and choose a new password.',
            ),
            if (isRequest)
              FieldInput(
                label: 'Work email or mobile',
                controller: _login,
                fieldKey: const Key('reset.login'),
                errorText: _loginError,
                enabled: !_submitting,
                keyboardType: TextInputType.emailAddress,
                textInputAction: TextInputAction.done,
                autofillHints: const [AutofillHints.username, AutofillHints.email],
                onSubmitted: (_) => _requestCode(),
              )
            else ...[
              if (!_tokenMode)
                FieldInput(
                  label: 'Code',
                  controller: _code,
                  fieldKey: const Key('reset.code'),
                  errorText: _codeError,
                  enabled: !_submitting,
                  keyboardType: TextInputType.number,
                  textInputAction: TextInputAction.next,
                  autofillHints: const [AutofillHints.oneTimeCode],
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)],
                  style: const TextStyle(fontSize: 18, letterSpacing: 4),
                ),
              FieldInput(
                label: 'New password',
                controller: _password,
                fieldKey: const Key('reset.password'),
                errorText: _passwordError,
                enabled: !_submitting,
                obscure: true,
                textInputAction: TextInputAction.next,
                autofillHints: const [AutofillHints.newPassword],
              ),
              FieldInput(
                label: 'Confirm password',
                controller: _confirm,
                fieldKey: const Key('reset.confirm'),
                errorText: _confirmError,
                enabled: !_submitting,
                obscure: true,
                textInputAction: TextInputAction.done,
                autofillHints: const [AutofillHints.newPassword],
                onSubmitted: (_) => _reset(),
              ),
              PasswordRules(password: _password, emailName: () => _emailName),
              if (!_tokenMode)
                Align(
                  alignment: Alignment.centerLeft,
                  child: LinkButton(
                    label: _cooldownSeconds > 0 ? 'Send a new code in ${_cooldownSeconds}s' : 'Send a new code',
                    onPressed: _submitting || _cooldownSeconds > 0 ? null : _requestCode,
                  ),
                ),
            ],
          ],
          bottom: [
            if (message != null)
              AlertBox(
                key: const Key('reset.message'),
                tone: message.tone,
                icon: message.icon,
                title: message.title,
                message: message.message,
                liveRegion: true,
                action: _tokenMode && message.title == 'Link expired'
                    ? Align(
                        alignment: Alignment.centerLeft,
                        child: LinkButton(label: 'Request a code', onPressed: _restartWithCode),
                      )
                    : null,
              ),
            PrimaryButton(
              key: const Key('reset.submit'),
              label: isRequest ? 'Send code' : 'Update password',
              icon: isRequest ? LucideIcons.mail : LucideIcons.keyRound,
              loading: _submitting,
              onPressed: isRequest ? _requestCode : _reset,
            ),
            LinkButton(label: 'Back to sign in', onPressed: _submitting ? null : () => context.go(Routes.signIn)),
          ],
        ),
      ),
    );
  }
}
