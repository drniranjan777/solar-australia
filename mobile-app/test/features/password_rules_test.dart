import 'package:flutter_test/flutter_test.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/theme/app_theme.dart';
import 'package:solara_field/features/auth/presentation/password_rules.dart';

void main() {
  testWidgets('a rule is ticked only when the typed password meets it', (tester) async {
    final password = TextEditingController();
    addTearDown(password.dispose);
    String? emailName;
    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.light(),
      home: Scaffold(body: PasswordRules(password: password, emailName: () => emailName)),
    ));
    Future<int> ticks(String text) async {
      password.text = text;
      await tester.pump();
      return find.byIcon(LucideIcons.check).evaluate().length;
    }

    expect(await ticks(''), 0);
    expect(await ticks('short leo'), 0);
    expect(await ticks('long enough leo'), 1, reason: 'the email name is not known here');
    emailName = 'leo';
    expect(await ticks('long enough leo!'), 1, reason: 'it contains the email name');
    expect(await ticks('long enough text'), 2, reason: 'the breach rule is checked by the server only');
    expect(await ticks('x' * 129), 1);
  });
}
