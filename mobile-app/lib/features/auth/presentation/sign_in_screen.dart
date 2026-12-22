import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/network/api_error.dart';
import '../../../core/providers.dart';
import '../../../core/routing/routes.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/utils/validators.dart';
import '../../../core/widgets/widgets.dart';
import '../application/auth_controller.dart';
import 'auth_copy.dart';
import 'sign_in_flow.dart';

/// M01 — Field sign in.
class SignInScreen extends ConsumerStatefulWidget {
  const SignInScreen({super.key});

  static const String brandImage = 'assets/images/sign_in_rooftop.jpg';

  @override
  ConsumerState<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends ConsumerState<SignInScreen> {
  final _login = TextEditingController();
  final _password = TextEditingController();
  final _passwordFocus = FocusNode();
  final _activateFocus = FocusNode();

  bool _rememberMe = true;
  bool _submitting = false;
  String? _loginError;
  String? _passwordError;
  FormMessage? _error;

  @override
  void dispose() {
    _login.dispose();
    _password.dispose();
    _passwordFocus.dispose();
    _activateFocus.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_submitting) return;
    FocusScope.of(context).unfocus();
    final loginError = Validators.loginError(_login.text);
    final passwordError = Validators.requiredPasswordError(_password.text);
    setState(() {
      _loginError = loginError;
      _passwordError = passwordError;
      _error = null;
    });
    if (loginError != null || passwordError != null) return;

    final controller = ref.read(authControllerProvider.notifier);
    controller.showNotice(null);
    setState(() => _submitting = true);
    try {
      final step = await controller.signIn(
        login: Validators.parseLogin(_login.text)!.value,
        password: _password.text,
        rememberMe: _rememberMe,
      );
      TextInput.finishAutofillContext();
      if (!mounted) return;
      await continueSignIn(context, ref, step, rememberMe: _rememberMe);
    } on ApiError catch (error) {
      _showError(error);
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  void _showError(ApiError error) {
    if (!mounted) return;
    final loginFieldError = error.fieldError('login');
    setState(() {
      _error = AuthCopy.signInError(error);
      if (loginFieldError != null) _loginError = loginFieldError;
    });
    if (error.code == 'INVITATION_PENDING') _activateFocus.requestFocus();
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final online = ref.watch(onlineProvider).value ?? true;
    final config = ref.watch(appConfigProvider);
    final appInfo = ref.watch(appInfoProvider);
    final notice = auth is AuthSignedOut ? auth.notice : null;
    final message = _error ?? (online ? null : const FormMessage.offline(AuthCopy.offlineSignIn));

    return ScreenScaffold(
      header: const BrandHeader(
        trailing: Pill(label: 'Field app', tone: Tone.green, icon: LucideIcons.smartphone),
      ),
      body: AutofillGroup(
        child: ScreenBody(
          content: [
            const PhotoPanel(image: AssetImage(SignInScreen.brandImage)),
            const ScreenTitle(title: 'Welcome to Solara', subtitle: 'Sign in with your company invitation.'),
            if (notice != null) _MessageBox(message: FormMessage.fromNotice(notice), key: const Key('signIn.notice')),
            FieldInput(
              label: 'Work email or mobile',
              controller: _login,
              fieldKey: const Key('signIn.login'),
              errorText: _loginError,
              enabled: !_submitting,
              keyboardType: TextInputType.emailAddress,
              textInputAction: TextInputAction.next,
              autofillHints: const [AutofillHints.username, AutofillHints.email],
              onSubmitted: (_) => _passwordFocus.requestFocus(),
              onChanged: (_) {
                if (_loginError != null) setState(() => _loginError = null);
              },
            ),
            FieldInput(
              label: 'Password',
              controller: _password,
              fieldKey: const Key('signIn.password'),
              focusNode: _passwordFocus,
              errorText: _passwordError,
              enabled: !_submitting,
              obscure: true,
              textInputAction: TextInputAction.done,
              autofillHints: const [AutofillHints.password],
              onSubmitted: (_) => _submit(),
              onChanged: (_) {
                if (_passwordError != null) setState(() => _passwordError = null);
              },
            ),
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                MergeSemantics(
                  child: InkWell(
                    borderRadius: BorderRadius.circular(8),
                    onTap: _submitting ? null : () => setState(() => _rememberMe = !_rememberMe),
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(minHeight: 48),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Checkbox(
                            key: const Key('signIn.rememberMe'),
                            value: _rememberMe,
                            onChanged: _submitting ? null : (value) => setState(() => _rememberMe = value ?? true),
                          ),
                          const Flexible(child: Text('Remember me', style: TextStyle(fontWeight: FontWeight.w700))),
                        ],
                      ),
                    ),
                  ),
                ),
                LinkButton(
                  label: 'Reset password',
                  onPressed: _submitting
                      ? null
                      : () {
                          final login = Validators.parseLogin(_login.text)?.value;
                          context.push(
                            Uri(path: Routes.resetPassword, queryParameters: login == null ? null : {'login': login})
                                .toString(),
                          );
                        },
                ),
              ],
            ),
          ],
          bottom: [
            if (message != null) _MessageBox(message: message, key: const Key('signIn.error'), live: true),
            PrimaryButton(
              key: const Key('signIn.submit'),
              label: 'Sign in',
              icon: LucideIcons.arrowRight,
              loading: _submitting,
              onPressed: _submit,
            ),
            Focus(
              focusNode: _activateFocus,
              child: SecondaryButton(
                label: 'Activate invitation',
                icon: LucideIcons.mail,
                onPressed: _submitting ? null : () => context.push(Routes.activate),
              ),
            ),
            if (!config.environment.isProduction)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  '${config.environment.label} • ${appInfo.displayVersion}',
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _MessageBox extends StatelessWidget {
  const _MessageBox({super.key, required this.message, this.live = false});

  final FormMessage message;
  final bool live;

  @override
  Widget build(BuildContext context) => AlertBox(
        tone: message.tone,
        icon: message.icon,
        title: message.title,
        message: message.message,
        liveRegion: live,
      );
}
