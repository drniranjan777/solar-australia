import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import '../../support/harness.dart';

/// A phone width with room for the whole page, for flows through the real app.
void useTallPhone(WidgetTester tester) {
  tester.view
    ..devicePixelRatio = 1
    ..physicalSize = const Size(375, 1500);
  addTearDown(tester.view.reset);
}

/// Scrolls the page until [target] exists: content below the fold is built lazily.
Future<void> reveal(WidgetTester tester, Finder target) async {
  if (target.evaluate().isEmpty) {
    await tester.scrollUntilVisible(target, 150, scrollable: find.byType(Scrollable).first, maxScrolls: 60);
  }
  await tester.ensureVisible(target);
  await tester.pump();
}

Future<void> tapOn(WidgetTester tester, TestEnv env, Finder target) async {
  await reveal(tester, target);
  await tester.tap(target);
  await env.settle(tester, pumps: 25);
}
