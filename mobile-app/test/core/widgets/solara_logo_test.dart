import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/widgets/solara_logo.dart';

void main() {
  testWidgets('the header logo is the bundled artwork and is announced by name', (tester) async {
    final semantics = tester.ensureSemantics();
    await tester.pumpWidget(const MaterialApp(home: Center(child: BrandLockup(onDark: true))));
    await tester.runAsync(
      () => precacheImage(const AssetImage('assets/images/logo.png'), tester.element(find.byType(BrandLockup))),
    );
    expect(tester.takeException(), isNull);
    expect(find.bySemanticsLabel('Solara Bridge'), findsOneWidget);
    expect(tester.getSize(find.byType(SolaraLogo)), const Size(64, 64));
    semantics.dispose();
  });
}
