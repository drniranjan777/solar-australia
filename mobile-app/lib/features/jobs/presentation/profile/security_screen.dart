import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/network/api_error.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/utils/formatters.dart';
import '../../../../core/utils/validators.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../auth/application/auth_controller.dart';
import '../../../auth/presentation/auth_copy.dart';
import '../../../auth/presentation/password_rules.dart';
import '../../application/account_security.dart';
import '../../application/jobs_providers.dart';

/// Opens the security settings above the tabs.
Future<void> openSecurity(BuildContext context) => Navigator.of(context, rootNavigator: true)
    .push(MaterialPageRoute<void>(builder: (_) => const SecurityScreen()));

/// Security settings of M24: change the password and sign out other devices.
/// Both need the server.
class SecurityScreen extends ConsumerStatefulWidget {
  const SecurityScreen({super.key});

  @override
  ConsumerState<SecurityScreen> createState() => _SecurityScreenState();
}

class _SecurityScreenState extends ConsumerState<SecurityScreen> {
  final TextEditingController _current = TextEditingController();
  final TextEditingController _password = TextEditingController();
  final TextEditingController _confirm = TextEditingController();

  String? _currentError;
  String? _passwordError;
  String? _confirmError;
  FormMessage? _message;
  bool _saving = false;
  bool _revoking = false;

  bool get _busy => _saving || _revoking;

  String? get _emailName {
    final auth = ref.read(authControllerProvider);
    return auth is AuthSignedIn ? auth.me.user.email.split('@').first : null;
  }

  @override
  void dispose() {
    _current.dispose();
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _changePassword() async {
    final auth = ref.read(authControllerProvider);
    if (auth is! AuthSignedIn || _busy) return;
    final passwordError =
        Validators.newPasswordError(_password.text, emailLocalPart: _emailName);
    setState(() {
      _message = null;
      _currentError = _current.text.isEmpty ? 'Enter your current password.' : null;
      _passwordError = passwordError;
      _confirmError = passwordError == null ? Validators.confirmPasswordError(_password.text, _confirm.text) : null;
    });
    if (_currentError != null || _passwordError != null || _confirmError != null) return;
    setState(() => _saving = true);
    try {
      await ref.read(accountSecurityProvider).changePassword(current: _current.text, next: _password.text);
      if (!mounted) return;
      TextInput.finishAutofillContext();
      for (final field in [_current, _password, _confirm]) {
        field.clear();
      }
      setState(() => _message = const FormMessage.success('Password changed. Your other devices were signed out.'));
    } on ApiError catch (error) {
      if (!mounted) return;
      setState(() {
        _currentError = error.fieldError('currentPassword');
        _passwordError = error.fieldError('newPassword');
        if (_currentError == null && _passwordError == null) _message = _problem(error);
      });
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _signOutOthers() async {
    if (_busy) return;
    final confirmed = await showConfirmDialog(
      context,
      title: 'Sign out other devices?',
      message: 'You stay signed in here. Other phones and browsers need your password again.',
      confirmLabel: 'Sign out others',
      destructive: true,
    );
    if (!confirmed || !mounted) return;
    setState(() {
      _revoking = true;
      _message = null;
    });
    try {
      final revoked = await ref.read(accountSecurityProvider).signOutOtherDevices();
      if (!mounted) return;
      setState(() => _message = FormMessage.success(
            revoked == 0 ? 'No other devices were signed in.' : '${Formatters.count(revoked, 'session')} signed out.',
          ));
    } on ApiError catch (error) {
      if (mounted) setState(() => _message = _problem(error));
    } finally {
      if (mounted) setState(() => _revoking = false);
    }
  }

  static const String _needsConnection = 'Connect to the internet to change your security settings.';

  static FormMessage _problem(ApiError error) =>
      error.isNetworkProblem ? const FormMessage.offline(_needsConnection) : FormMessage.error(error.userMessage);

  @override
  Widget build(BuildContext context) {
    final online = ref.watch(isOnlineProvider);
    final message = _message ?? (online ? null : const FormMessage.offline(_needsConnection));
    return ScreenScaffold(
      header: AppHeader(title: 'Security', onBack: () => Navigator.of(context).pop()),
      body: AutofillGroup(
        child: ScreenBody(
          content: [
            const ScreenTitle(title: 'Change your password', subtitle: 'Your other devices are signed out afterwards.'),
            if (message != null)
              AlertBox(
                key: const Key('security.message'),
                tone: message.tone,
                icon: message.icon,
                title: message.title,
                message: message.message,
                liveRegion: true,
              ),
            FieldInput(
              label: 'Current password',
              controller: _current,
              fieldKey: const Key('security.current'),
              errorText: _currentError,
              enabled: !_busy,
              obscure: true,
              textInputAction: TextInputAction.next,
              autofillHints: const [AutofillHints.password],
            ),
            FieldInput(
              label: 'New password',
              controller: _password,
              fieldKey: const Key('security.new'),
              errorText: _passwordError,
              enabled: !_busy,
              obscure: true,
              textInputAction: TextInputAction.next,
              autofillHints: const [AutofillHints.newPassword],
            ),
            FieldInput(
              label: 'Confirm new password',
              controller: _confirm,
              fieldKey: const Key('security.confirm'),
              errorText: _confirmError,
              enabled: !_busy,
              obscure: true,
              textInputAction: TextInputAction.done,
              autofillHints: const [AutofillHints.newPassword],
              onSubmitted: (_) => _changePassword(),
            ),
            PasswordRules(password: _password, emailName: () => _emailName),
            PrimaryButton(
              key: const Key('security.save'),
              label: 'Change password',
              icon: LucideIcons.lockKeyhole,
              loading: _saving,
              onPressed: online && !_revoking ? _changePassword : null,
            ),
            Panel(
              title: 'Signed-in devices',
              spacing: 12,
              children: [
                Text(
                  'Lost a phone or used a shared computer? Sign out everywhere except this device.',
                  style: TextStyle(fontSize: 13, color: SolaraTokens.of(context).muted),
                ),
                SecondaryButton(
                  key: const Key('security.revoke'),
                  label: 'Sign out other devices',
                  icon: LucideIcons.logOut,
                  loading: _revoking,
                  onPressed: online && !_saving ? _signOutOthers : null,
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
