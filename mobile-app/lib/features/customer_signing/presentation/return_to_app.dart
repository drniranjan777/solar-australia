import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/network/api_error.dart';
import '../../../core/platform/device_auth.dart';
import '../../../core/routing/routes.dart';
import '../../../core/signing/customer_mode.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/widgets/widgets.dart';

/// "Return to app" for the installer: fingerprint, face or screen lock, or the
/// Solara password when the phone can't confirm. Leads back to M17.
class ReturnToApp extends ConsumerStatefulWidget {
  const ReturnToApp({super.key});

  @override
  ConsumerState<ReturnToApp> createState() => _ReturnToAppState();
}

class _ReturnToAppState extends ConsumerState<ReturnToApp> {
  final TextEditingController _password = TextEditingController();
  bool _askPassword = false;
  bool _busy = false;
  String? _message;
  String? _passwordError;

  @override
  void dispose() {
    _password.dispose();
    super.dispose();
  }

  /// The router drops this screen as soon as the app is unlocked, so what is
  /// needed afterwards is read first.
  Future<void> _leave(Future<bool> Function(CustomerModeController mode) unlock) async {
    final router = GoRouter.of(context);
    final controller = ref.read(customerModeProvider.notifier);
    final mode = ref.read(customerModeProvider);
    final jobId = mode is CustomerModeLocked ? mode.jobId : '';
    setState(() {
      _busy = true;
      _message = null;
      _passwordError = null;
    });
    try {
      if (await unlock(controller)) router.go(jobId.isEmpty ? Routes.home : Routes.signatures(jobId));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _withDevice() => _leave((mode) async {
        final result = await mode.unlockWithDevice('Confirm your identity to return to Solara.');
        if (result == DeviceAuthResult.confirmed) return true;
        if (mounted) {
          setState(() {
            _askPassword = true;
            _message = switch (result) {
              DeviceAuthResult.lockedOut => 'Too many attempts. Wait and try again, or use your Solara password.',
              DeviceAuthResult.unavailable =>
                'This phone has no fingerprint, face or screen lock set up. Use your Solara password.',
              _ => "Your identity wasn't confirmed. Try again, or use your Solara password.",
            };
          });
        }
        return false;
      });

  Future<void> _withPassword() async {
    if (_password.text.isEmpty) {
      setState(() => _passwordError = 'Enter your password.');
      return announce(context, _passwordError!);
    }
    await _leave((mode) async {
      try {
        await mode.unlockWithPassword(_password.text);
        return true;
      } on ApiError catch (error) {
        if (!mounted) return false;
        _password.clear();
        setState(() {
          _passwordError = error.fieldError('password');
          if (_passwordError == null) {
            _message = error.isNetworkProblem
                ? 'Your password can only be checked with a connection. Connect and try again.'
                : error.userMessage;
          }
        });
        return false;
      }
    });
  }

  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_message case final message?) ...[
            AlertBox(
              key: const Key('return.message'),
              tone: Tone.yellow,
              icon: LucideIcons.lockKeyhole,
              message: message,
              liveRegion: true,
            ),
            const SizedBox(height: 12),
          ],
          if (_askPassword) ...[
            FieldInput(
              label: "Installer's Solara password",
              fieldKey: const Key('return.password'),
              controller: _password,
              obscure: true,
              enabled: !_busy,
              textInputAction: TextInputAction.done,
              onSubmitted: (_) => unawaited(_withPassword()),
              errorText: _passwordError,
            ),
            const SizedBox(height: 12),
            PrimaryButton(
              key: const Key('return.unlock'),
              label: 'Unlock with password',
              icon: LucideIcons.lockKeyholeOpen,
              loading: _busy,
              onPressed: _busy ? null : () => unawaited(_withPassword()),
            ),
            const SizedBox(height: 8),
          ],
          LinkButton(
            key: const Key('return.device'),
            label: 'Return to app',
            icon: LucideIcons.logIn,
            onPressed: _busy ? null : () => unawaited(_withDevice()),
          ),
        ],
      );
}
