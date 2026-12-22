import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import '../../../core/network/api_error.dart';
import '../../../core/providers.dart';
import '../../../core/routing/routes.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/utils/formatters.dart';
import '../../../core/utils/validators.dart';
import '../../../core/widgets/widgets.dart';
import '../application/auth_controller.dart';
import '../data/auth_repository.dart';
import '../domain/auth_models.dart';
import '../domain/terms_document.dart';
import 'activation_states.dart';
import 'auth_copy.dart';
import 'password_rules.dart';
import 'sign_in_flow.dart';
import 'terms_panel.dart';

/// M32 — Activate account.
///
/// * Link mode (`/activate?token=`): the invitation summary fills "Your account".
/// * Manual mode (no token): the user types their work email or mobile.
/// * Existing Solara users accept with their current password (`mode: accept`).
class ActivateAccountScreen extends ConsumerStatefulWidget {
  const ActivateAccountScreen({super.key, this.token});

  final String? token;

  @override
  ConsumerState<ActivateAccountScreen> createState() => _ActivateAccountScreenState();
}

class _ActivateAccountScreenState extends ConsumerState<ActivateAccountScreen> {
  static const String _termsChanged = 'The terms were updated. Read the current version and accept it.';
  static const String _offlineMessage = 'Connect to the internet to activate your account.';

  final _login = TextEditingController();
  final _code = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  final _mfaCode = TextEditingController();

  InvitationSummary? _invitation;
  bool _loadingInvitation = false;
  FormMessage? _loadError;
  ActivationBlock? _block;

  bool _manualExistingAccount = false;

  /// The account has two-step verification; known once the server asks for it.
  bool _needsFactor = false;

  /// Ids of the ticked terms.
  final Set<String> _acceptedTerms = {};

  /// Terms left open after the invitation was accepted.
  SignInNeedsTerms? _termsLeft;

  /// Identifies one acceptance, also when it is sent again.
  final String _termsRequestId = const Uuid().v4();

  bool _submitting = false;
  String? _loginError, _codeError, _passwordError, _confirmError, _mfaError, _termsError;
  FormMessage? _error;

  String? get _token {
    final token = widget.token?.trim();
    return token == null || token.isEmpty ? null : token;
  }

  bool get _linkMode => _token != null;
  bool get _existingAccount => _linkMode ? (_invitation?.existingAccount ?? false) : _manualExistingAccount;
  List<TermsDocument> get _terms => _invitation?.terms ?? const [];

  /// Known only when the user typed an email address.
  String? get _emailName {
    final login = _linkMode ? null : Validators.parseLogin(_login.text);
    return login is EmailLogin ? login.localPart : null;
  }

  @override
  void initState() {
    super.initState();
    if (_linkMode) _loadInvitation();
  }

  @override
  void dispose() {
    _login.dispose();
    _code.dispose();
    _password.dispose();
    _confirm.dispose();
    _mfaCode.dispose();
    super.dispose();
  }

  Future<void> _loadInvitation() async {
    final token = _token;
    if (token == null || _loadingInvitation) return;
    setState(() {
      _loadingInvitation = true;
      _loadError = null;
    });
    try {
      final invitation = await ref.read(authRepositoryProvider).invitation(token);
      if (!mounted) return;
      setState(() {
        _invitation = invitation;
        if (!invitation.allowsMobileApp) _block = ActivationBlock.webOnly;
      });
    } on ApiError catch (error) {
      if (!mounted) return;
      setState(() {
        _block = _blockFor(error);
        if (_block == null) {
          _loadError = error.isNetworkProblem
              ? const FormMessage.offline(_offlineMessage)
              : FormMessage.error(error.userMessage, title: "Couldn't check your invitation");
        }
      });
    } finally {
      if (mounted) setState(() => _loadingInvitation = false);
    }
  }

  ActivationBlock? _blockFor(ApiError error) => switch (error.code) {
        'INVITATION_EXPIRED' ||
        'INVITATION_REVOKED' ||
        'INVITATION_USED' ||
        'INVITATION_LOCKED' ||
        'INVITATION_UNUSABLE' =>
          ActivationBlock.unusable,
        'ALREADY_ACTIVE' => ActivationBlock.alreadyActive,
        'NO_APP_ACCESS' => ActivationBlock.webOnly,
        _ => error.statusCode == 410 || (error.statusCode == 404 && _linkMode) ? ActivationBlock.unusable : null,
      };

  Future<void> _submit() async {
    if (_submitting) return;
    FocusScope.of(context).unfocus();
    final loginError = _linkMode ? null : Validators.loginError(_login.text);
    final codeError =
        Validators.sixDigitCodeError(_code.text, emptyMessage: 'Enter the 6-digit code from your invitation.');
    final passwordError = _existingAccount
        ? Validators.requiredPasswordError(_password.text)
        : Validators.newPasswordError(_password.text, emailLocalPart: _emailName);
    final confirmError = _existingAccount || passwordError != null
        ? null
        : Validators.confirmPasswordError(_password.text, _confirm.text);
    final mfaError = _needsFactor
        ? Validators.sixDigitCodeError(_mfaCode.text,
            emptyMessage: 'Enter the 6-digit code from your authenticator app.')
        : null;
    final termsError = _termsErrorFor(_terms);
    setState(() {
      _loginError = loginError;
      _codeError = codeError;
      _passwordError = passwordError;
      _confirmError = confirmError;
      _mfaError = mfaError;
      _termsError = termsError;
      _error = null;
    });
    if ([loginError, codeError, passwordError, confirmError, mfaError, termsError].any((e) => e != null)) return;

    setState(() => _submitting = true);
    try {
      final step = await ref.read(authControllerProvider.notifier).acceptInvitation(
            token: _token,
            login: _linkMode ? null : Validators.parseLogin(_login.text)?.value,
            code: Validators.compactCode(_code.text),
            password: _password.text,
            existingAccount: _existingAccount,
            mfaCode: _needsFactor ? Validators.compactCode(_mfaCode.text) : null,
            acceptedTerms: _terms,
          );
      TextInput.finishAutofillContext();
      if (!mounted) return;
      if (step is SignInComplete) return _welcome(step);
      if (step is SignInNeedsTerms) {
        setState(() {
          _acceptedTerms.clear();
          _termsLeft = step;
        });
        return;
      }
      await continueSignIn(context, ref, step, rememberMe: true);
    } on ApiError catch (error) {
      _showError(error);
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  void _welcome(SignInComplete step) {
    final company = step.me.company?.tradingName ?? _invitation?.companyName;
    showAppSnackBar(context, company == null ? 'Account activated' : 'Account activated for $company');
  }

  String? _termsErrorFor(List<TermsDocument> documents) {
    if (documents.every((d) => _acceptedTerms.contains(d.id))) return null;
    return documents.length == 1
        ? 'Tick the box to accept the terms of use.'
        : 'Tick each box to accept every document.';
  }

  Future<void> _acceptTerms(SignInNeedsTerms step) async {
    if (_submitting) return;
    final termsError = _termsErrorFor(step.documents);
    setState(() {
      _termsError = termsError;
      _error = null;
    });
    if (termsError != null) return;
    setState(() => _submitting = true);
    try {
      final next = await ref
          .read(authControllerProvider.notifier)
          .acceptTerms(step, clientRequestId: _termsRequestId);
      if (!mounted) return;
      if (next is SignInComplete) return _welcome(next);
      if (next is SignInNeedsTerms) {
        setState(() {
          _acceptedTerms.clear();
          _termsLeft = next;
          _termsError = _termsChanged;
        });
      }
    } on ApiError catch (error) {
      if (!mounted) return;
      setState(() => _error = error.isNetworkProblem
          ? const FormMessage.offline('Connect to the internet to accept the terms.')
          : FormMessage.error(error.userMessage));
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  /// Without the terms there is no session to continue with.
  Future<void> _leaveTerms() async {
    if (_submitting) return;
    setState(() => _submitting = true);
    await ref.read(authControllerProvider.notifier).signOut();
    if (mounted) _backToSignIn();
  }

  /// The published terms are not the ones shown: fetch them again, unticked.
  Future<void> _reloadTerms(String message) async {
    await _loadInvitation();
    if (!mounted) return;
    setState(() {
      _acceptedTerms.clear();
      if (_terms.isEmpty) {
        _error = const FormMessage.error(
          'The terms of use must be accepted first. Open the link in your invitation on this device to read them.',
        );
      } else {
        _termsError = message;
      }
    });
  }

  void _showError(ApiError error) {
    if (!mounted) return;
    if (error.code == 'TERMS_CHANGED') {
      unawaited(_reloadTerms(_termsChanged));
      return;
    }
    if (error.code == 'TERMS_ACCEPTANCE_REQUIRED') {
      unawaited(_reloadTerms('Read and accept the current terms to activate your account.'));
      return;
    }
    final factorError = error.fieldError('mfa.code');
    setState(() {
      final block = _blockFor(error);
      if (block != null) {
        _block = block;
        return;
      }
      if (factorError != null) {
        _needsFactor = true;
        _mfaError = factorError;
        return;
      }
      if (error.isNetworkProblem) {
        _error = const FormMessage.offline(_offlineMessage);
        return;
      }
      switch (error.code) {
        case 'INVALID_CODE':
          final left = error.attemptsLeft;
          _codeError = left == null
              ? 'That code is incorrect.'
              : 'That code is incorrect. ${left == 1 ? '1 attempt' : '$left attempts'} left.';
        case 'INVALID_DETAILS':
          _error = const FormMessage.error('Check your details and code.');
        case 'PASSWORD_POLICY':
          _passwordError = error.fieldError('password') ?? error.fieldError('newPassword') ?? error.userMessage;
        case 'INVALID_CREDENTIALS':
          _passwordError = _existingAccount
              ? 'That password is incorrect. Use the password you sign in to Solara with.'
              : error.userMessage;
        case 'MFA_CODE_INVALID':
          _needsFactor = true;
          _mfaError = "That code didn't work. Check your authenticator app and try again.";
        default:
          _error = FormMessage.error(error.userMessage);
      }
    });
  }

  void _backToSignIn() => context.go(Routes.signIn);

  @override
  Widget build(BuildContext context) {
    ref.listen<AsyncValue<bool>>(onlineProvider, (previous, next) {
      final reconnected = next.value == true && previous?.value != true;
      if (reconnected && _linkMode && _invitation == null && _block == null) _loadInvitation();
    });
    final online = ref.watch(onlineProvider).value ?? true;
    final block = _block;
    if (block != null) {
      return BlockedActivation(
        block: block,
        companyName: _invitation?.companyName,
        onBackToSignIn: _backToSignIn,
      );
    }

    final invitation = _invitation;
    final termsLeft = _termsLeft;
    if (termsLeft != null) {
      return _termsStep(
        termsLeft,
        _error ?? (online ? null : const FormMessage.offline('Connect to the internet to accept the terms.')),
        online: online,
      );
    }

    final formReady = !_linkMode || invitation != null;
    final message = _error ?? (online ? null : const FormMessage.offline(_offlineMessage));
    final codeLabel = !_linkMode
        ? 'Code from your invitation'
        : invitation?.codeChannel == CodeChannel.sms
            ? 'Code from your text message'
            : 'Code from your email';

    return ScreenScaffold(
      header: AppHeader(title: 'Activate account', onBack: _backToSignIn, backTooltip: 'Back to sign in'),
      body: AutofillGroup(
        child: ScreenBody(
          content: [
            ScreenTitle(title: 'Verify your invitation', subtitle: _subtitle(invitation)),
            if (_linkMode && invitation == null && _loadingInvitation) const InvitationSkeleton(),
            if (_linkMode && invitation == null && !_loadingInvitation && _loadError != null)
              AlertBox(
                key: const Key('activate.loadError'),
                tone: _loadError!.tone,
                icon: _loadError!.icon,
                title: _loadError!.title,
                message: _loadError!.message,
                liveRegion: true,
                action: Align(
                  alignment: Alignment.centerLeft,
                  child: LinkButton(label: 'Try again', icon: LucideIcons.refreshCw, onPressed: _loadInvitation),
                ),
              ),
            if (invitation != null)
              Panel(
                title: 'Your account',
                divided: true,
                children: [
                  KeyValueRow(label: 'Name', value: invitation.fullName),
                  if (invitation.companyName != null) KeyValueRow(label: 'Company', value: invitation.companyName!),
                  KeyValueRow(
                    label: 'Login',
                    value: invitation.loginAccess == LoginAccess.webAndMobile ? 'Mobile app and web' : 'Mobile app',
                  ),
                ],
              ),
            if (!_linkMode)
              FieldInput(
                label: 'Work email or mobile',
                controller: _login,
                fieldKey: const Key('activate.login'),
                errorText: _loginError,
                enabled: !_submitting,
                keyboardType: TextInputType.emailAddress,
                textInputAction: TextInputAction.next,
                autofillHints: const [AutofillHints.username, AutofillHints.email],
              ),
            if (formReady) ...[
              FieldInput(
                label: codeLabel,
                controller: _code,
                fieldKey: const Key('activate.code'),
                errorText: _codeError,
                enabled: !_submitting,
                keyboardType: TextInputType.number,
                textInputAction: TextInputAction.next,
                autofillHints: const [AutofillHints.oneTimeCode],
                inputFormatters: [_CodeFormatter()],
                style: const TextStyle(fontSize: 18, letterSpacing: 4),
              ),
              if (_existingAccount)
                FieldInput(
                  label: 'Your Solara password',
                  controller: _password,
                  fieldKey: const Key('activate.password'),
                  errorText: _passwordError,
                  enabled: !_submitting,
                  obscure: true,
                  textInputAction: TextInputAction.done,
                  autofillHints: const [AutofillHints.password],
                )
              else ...[
                FieldInput(
                  label: 'Set a password',
                  controller: _password,
                  fieldKey: const Key('activate.password'),
                  errorText: _passwordError,
                  enabled: !_submitting,
                  obscure: true,
                  textInputAction: TextInputAction.next,
                  autofillHints: const [AutofillHints.newPassword],
                ),
                FieldInput(
                  label: 'Confirm password',
                  controller: _confirm,
                  fieldKey: const Key('activate.confirm'),
                  errorText: _confirmError,
                  enabled: !_submitting,
                  obscure: true,
                  textInputAction: TextInputAction.done,
                  autofillHints: const [AutofillHints.newPassword],
                ),
                PasswordRules(password: _password, emailName: () => _emailName),
              ],
              if (!_linkMode)
                Align(
                  alignment: Alignment.centerLeft,
                  child: LinkButton(
                    key: const Key('activate.toggleExisting'),
                    label: _manualExistingAccount ? 'Set a new password instead' : 'I already have a Solara password',
                    onPressed: _submitting
                        ? null
                        : () => setState(() {
                              _manualExistingAccount = !_manualExistingAccount;
                              _password.clear();
                              _confirm.clear();
                              _passwordError = null;
                              _confirmError = null;
                            }),
                  ),
                ),
              if (_needsFactor) _factorPanel(),
              if (invitation?.requiresMfa ?? false)
                const AlertBox(
                  key: Key('activate.webMfa'),
                  tone: Tone.blue,
                  icon: LucideIcons.info,
                  message: 'The web portal asks you to set up two-step verification the first time you sign in there.',
                ),
              if (_terms.isNotEmpty) _termsPanel(_terms),
            ],
          ],
          bottom: [
            if (message != null) _messageBox(message),
            PrimaryButton(
              key: const Key('activate.submit'),
              label: _existingAccount ? 'Accept invitation' : 'Activate account',
              icon: LucideIcons.shieldCheck,
              loading: _submitting,
              onPressed: online && formReady ? _submit : null,
            ),
            LinkButton(label: 'Back to sign in', onPressed: _submitting ? null : _backToSignIn),
          ],
        ),
      ),
    );
  }

  String _subtitle(InvitationSummary? invitation) {
    if (!_linkMode) return 'Enter the details from your invitation.';
    if (invitation == null) return 'Checking your invitation.';
    final company = invitation.companyName ?? 'Your company';
    if (invitation.roleNames.isEmpty) return '$company has invited you to Solara.';
    return '$company has invited you as ${Formatters.rolePhrase(invitation.roleNames)}.';
  }

  /// Accounts with two-step verification confirm it here as well.
  Widget _factorPanel() => Panel(
        key: const Key('activate.mfa'),
        title: 'Two-step verification',
        spacing: 12,
        children: [
          const Text('Your account uses two-step verification.', style: TextStyle(fontSize: 13)),
          FieldInput(
            label: 'Code from your authenticator app',
            controller: _mfaCode,
            fieldKey: const Key('activate.mfaCode'),
            errorText: _mfaError,
            enabled: !_submitting,
            keyboardType: TextInputType.number,
            textInputAction: TextInputAction.done,
            inputFormatters: [_CodeFormatter()],
            style: const TextStyle(fontSize: 18, letterSpacing: 4),
          ),
        ],
      );

  /// The invitation is used; only the terms stand between the user and the app.
  Widget _termsStep(SignInNeedsTerms step, FormMessage? message, {required bool online}) => PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, _) {
          if (!didPop) _leaveTerms();
        },
        child: ScreenScaffold(
          header: AppHeader(title: 'Activate account', onBack: _leaveTerms, backTooltip: 'Sign out'),
          body: ScreenBody(
            content: [
              ScreenTitle(
                title: 'One last step',
                subtitle: 'Your account${step.signedIn.me.company == null ? '' : ' for ${step.signedIn.me.company!.tradingName}'}'
                    ' is set up.',
              ),
              _termsPanel(step.documents),
            ],
            bottom: [
              if (message != null) _messageBox(message),
              PrimaryButton(
                key: const Key('activate.acceptTerms'),
                label: 'Accept and continue',
                icon: LucideIcons.shieldCheck,
                loading: _submitting,
                onPressed: online ? () => _acceptTerms(step) : null,
              ),
              LinkButton(label: 'Sign out', onPressed: _submitting ? null : _leaveTerms),
            ],
          ),
        ),
      );

  Widget _termsPanel(List<TermsDocument> documents) => TermsPanel(
        documents: documents,
        accepted: _acceptedTerms,
        errorText: _termsError,
        onChanged: _submitting
            ? null
            : (id, accepted) => setState(() {
                  accepted ? _acceptedTerms.add(id) : _acceptedTerms.remove(id);
                  _termsError = null;
                }),
      );

  Widget _messageBox(FormMessage message) => AlertBox(
        key: const Key('activate.error'),
        tone: message.tone,
        icon: message.icon,
        title: message.title,
        message: message.message,
        liveRegion: true,
      );
}

/// Digits only, at most six; pasted codes with spaces or dashes are accepted.
class _CodeFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    final digits = newValue.text.replaceAll(RegExp(r'\D'), '');
    final text = digits.length > 6 ? digits.substring(0, 6) : digits;
    return TextEditingValue(text: text, selection: TextSelection.collapsed(offset: text.length));
  }
}
