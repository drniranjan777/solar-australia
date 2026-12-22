import 'package:flutter/foundation.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/theme/solara_tokens.dart';
import '../../../core/utils/validators.dart';

/// Password policy from the auth contract. A rule is ticked only once the
/// typed password meets it; what this phone cannot check is never ticked.
class PasswordRules extends StatelessWidget {
  const PasswordRules({super.key, required this.password, this.emailName});

  final ValueListenable<TextEditingValue> password;

  /// Email name of the account; null while it is not known here.
  final String? Function()? emailName;

  @override
  Widget build(BuildContext context) => ValueListenableBuilder(
        valueListenable: password,
        builder: (context, value, _) {
          final text = value.text;
          final name = emailName?.call() ?? '';
          return Semantics(
            container: true,
            label: 'Password rules',
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _Rule('Use 12 to 128 characters.', met: Validators.passwordLengthOk(text)),
                _Rule(
                  "Don't include your email name.",
                  met: text.isNotEmpty && name.isNotEmpty && !Validators.containsEmailName(text, name),
                ),
                // Only the server can check this one.
                const _Rule("Don't reuse a password that has appeared in a data breach."),
              ],
            ),
          );
        },
      );
}

class _Rule extends StatelessWidget {
  const _Rule(this.text, {this.met = false});

  final String text;
  final bool met;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 2),
            child: Icon(
              met ? LucideIcons.check : LucideIcons.dot,
              size: 14,
              color: met ? tokens.tone(Tone.green).foreground : tokens.muted,
              semanticLabel: met ? 'Met' : null,
            ),
          ),
          const SizedBox(width: 8),
          Expanded(child: Text(text, style: TextStyle(fontSize: 12.5, color: tokens.muted))),
        ],
      ),
    );
  }
}
