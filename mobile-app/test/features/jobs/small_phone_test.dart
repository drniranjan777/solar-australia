import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/field/field_providers.dart';
import 'package:solara_field/core/widgets/widgets.dart';
import 'package:solara_field/features/auth/presentation/sign_in_screen.dart';
import 'package:solara_field/features/jobs/presentation/home/today_screen.dart';
import 'package:solara_field/features/jobs/presentation/sync/sync_centre_screen.dart';
import 'package:solara_field/features/permissions/presentation/permissions_screen.dart';

import '../../support/screenshots.dart';
import 'jobs_harness.dart';

/// Screens and states at 320x568 and 200% text that other files do not cover.
/// An overflow fails the test by itself.
void main() {
  setUpAll(loadAppFonts);

  for (final (id, screen) in [('M01', const SignInScreen()), ('M02', const PermissionsScreen(fromProfile: true))]) {
    testWidgets('$id fits a small phone at 200% text', (tester) async {
      final env = jobsEnv();
      await env.pumpScreen(tester, screen);
      await saveScreenshot(tester, id);
      await env.dispose(tester);

      final small = jobsEnv();
      await small.pumpScreen(tester, screen, size: smallPhone, textScale: 2);
      await tester.drag(find.byType(Scrollable).first, const Offset(0, -2000));
      await small.settle(tester);
      expect(tester.takeException(), isNull);
      await small.dispose(tester);
    });
  }

  testWidgets('M03 with a cover photo, waiting records and an old copy', (tester) async {
    final env = jobsEnv();
    await env.seedPackage();
    await env.pumpScreen(tester, const TodayScreen(), size: smallPhone, textScale: 2);
    goOffline(env);
    await env.settle(tester);
    await keepPhoto(tester, env, 'ARR-02');
    env.container(tester).invalidate(homeFeedProvider);
    await env.settle(tester);
    expect(find.byType(OriginalPhoto), findsOneWidget);
    expect(find.text('1 record waiting to upload', skipOffstage: false), findsOneWidget);
    await tester.drag(find.byType(Scrollable).first, const Offset(0, -600));
    await env.settle(tester);
    expect(find.byKey(const Key('today.stale'), skipOffstage: false), findsOneWidget);
    expect(tester.takeException(), isNull);
    await env.dispose(tester);
  });

  testWidgets('M13 item sheet with its photo', (tester) async {
    final env = jobsEnv(online: false);
    await env.seedPackage();
    await env.pumpScreen(tester, const SyncCentreScreen(), size: smallPhone, textScale: 2);
    await keepPhoto(tester, env, 'ARR-02');
    await tester.scrollUntilVisible(find.text('Property photo'), 100, scrollable: find.byType(Scrollable).first);
    await tapAndSettle(tester, env, find.text('Property photo'));
    expect(find.byType(OriginalPhoto), findsOneWidget);
    expect(tester.takeException(), isNull);
    await env.dispose(tester);
  });
}
