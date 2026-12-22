import 'package:flutter_test/flutter_test.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/network/api_error.dart';
import 'package:solara_field/core/theme/solara_tokens.dart';
import 'package:solara_field/core/widgets/widgets.dart';

import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/screenshots.dart';

void main() {
  setUpAll(loadAppFonts);

  Widget gallery({void Function(int)? onTab, VoidCallback? onTap}) => ScreenScaffold(
        header: const AppHeader(title: 'Widgets'),
        body: ScreenBody(content: [
          AppTabs(labels: const ['Today', 'Upcoming', 'Completed'], selected: 0, onSelected: onTab ?? (_) {}),
          SegmentedPill(labels: const ['Whole job', 'My tasks'], selected: 1, onSelected: (_) {}),
          Panel(divided: true, children: [
            TaskRow(
              label: 'Battery and module serials',
              tone: Tone.red,
              icon: lucideIcon('alert-circle'),
              stateLabel: 'Needs attention',
              pill: '4 / 5',
              onTap: onTap,
            ),
            TaskRow(
              label: 'Property photo',
              tone: Tone.neutral,
              icon: lucideIcon('lock'),
              stateLabel: 'Locked',
              detail: 'Complete Site check-in first',
            ),
          ]),
          const SerialText('BYD000001'),
          EvidenceSlotRow(
            label: 'Module 1',
            value: 'BYD000001',
            tone: Tone.yellow,
            icon: lucideIcon('clock-3'),
            statusLabel: 'Held for review',
          ),
          const MapPanel(
            semanticLabel: '18 metres from the site pin',
            radiusM: 100,
            distanceM: 18,
            bearingDegrees: 40,
            accuracyM: 6,
            overlay: Pill(label: '18 m from site', tone: Tone.green),
          ),
          const MapPanel(semanticLabel: 'No GPS'),
          ButtonPair(
            first: SecondaryButton(label: 'Retake', onPressed: () {}),
            second: PrimaryButton(label: 'Use photo', onPressed: () {}),
          ),
          const OfflineNotice(updatedLabel: '08:21 AEDT'),
        ]),
      );

  Widget camera({VoidCallback? onShutter, bool busy = false}) => CameraScaffold(
        title: 'Property photo with a long title',
        onBack: () {},
        viewfinder: const Viewfinder(
          scanning: true,
          overlay: Pill(label: '18 m from site', tone: Tone.green),
          child: ColoredBox(color: Color(0xFF44606A)),
        ),
        info: const [Text('Keep the whole subject in the frame and hold the phone level.')],
        controls: CameraControls(
          shutter: ShutterButton(semanticLabel: 'Take photo', onPressed: onShutter, busy: busy),
          leading: CameraIconButton(icon: LucideIcons.zap, tooltip: 'Torch', onPressed: () {}),
        ),
      );

  for (final (size, scale) in [(const Size(320, 568), 1.0), (const Size(320, 568), 2.0), (const Size(375, 812), 1.0)]) {
    testWidgets('widgets fit ${size.width.round()} px at ${scale}x text', (tester) async {
      final env = TestEnv()..useServer();
      await env.pumpScreen(tester, gallery(), size: size, textScale: scale);
      expect(tester.takeException(), isNull);
      await env.pumpScreen(tester, KeyedSubtree(key: UniqueKey(), child: camera()), size: size, textScale: scale);
      expect(tester.takeException(), isNull);
      await env.dispose(tester);
    });
  }

  testWidgets('tabs, rows and shutter respond and have labels and 48 px targets', (tester) async {
    final semantics = tester.ensureSemantics();
    final env = TestEnv()..useServer();
    int? tab;
    var taps = 0;
    await env.pumpScreen(tester, gallery(onTab: (i) => tab = i, onTap: () => taps++));
    await tester.tap(find.text('Upcoming'));
    expect(tab, 1);
    await tester.tap(find.text('Battery and module serials'));
    expect(taps, 1);
    expect(find.bySemanticsLabel('Battery and module serials, Needs attention, 4 / 5'), findsOneWidget);
    expect(find.bySemanticsLabel('Property photo, Locked, Complete Site check-in first'), findsOneWidget);
    await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
    await env.dispose(tester);
    semantics.dispose();
  });

  testWidgets('a busy or disabled shutter takes no second photo', (tester) async {
    final env = TestEnv()..useServer();
    var shots = 0;
    await env.pumpScreen(tester, Column(children: [
      ShutterButton(key: const Key('on'), semanticLabel: 'Take photo', onPressed: () => shots++),
      ShutterButton(key: const Key('busy'), semanticLabel: 'Take photo', onPressed: () => shots++, busy: true),
      const ShutterButton(key: Key('off'), semanticLabel: 'Take photo', onPressed: null),
    ]));
    for (final key in ['on', 'busy', 'off']) {
      await tester.tap(find.byKey(Key(key)), warnIfMissed: false);
    }
    expect(shots, 1);
    await env.dispose(tester);
  });

  testWidgets('OriginalPhoto shows the decrypted file or says it is gone', (tester) async {
    final env = TestEnv()..useServer();
    await env.pumpScreen(
      tester,
      const Scaffold(body: OriginalPhoto(captureId: 'unknown', semanticLabel: 'Property photo')),
    );
    expect(find.textContaining('no longer on this device'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('an unknown icon key still shows an icon', (tester) async {
    expect(lucideIcon('something-new'), LucideIcons.circle);
    expect(lucideIcon(null), LucideIcons.circle);
  });

  testWidgets('FeedProblem tells offline from failure', (tester) async {
    final env = TestEnv()..useServer();
    var retries = 0;
    Widget problem(ApiErrorKind kind) => Scaffold(
          body: FeedProblem(
            key: ValueKey(kind),
            error: ApiError(kind: kind, code: 'X', message: 'Try later'),
            failureTitle: "Couldn't load your jobs.",
            onRetry: () => retries++,
          ),
        );
    await env.pumpScreen(tester, Column(children: [
      Expanded(child: problem(ApiErrorKind.offline)),
      Expanded(child: problem(ApiErrorKind.server)),
    ]));
    expect(find.text("You're offline"), findsOneWidget);
    expect(find.text("Couldn't load your jobs."), findsOneWidget);
    await tester.tap(find.text('Retry').first);
    expect(retries, 1);
    await env.dispose(tester);
  });

  testWidgets('screenshots use the app fonts', (tester) async {
    final env = TestEnv()..useServer();
    await env.pumpScreen(tester, gallery());
    await saveScreenshot(tester, 'shared-widgets');
    await env.pumpScreen(tester, KeyedSubtree(key: UniqueKey(), child: camera(onShutter: () {})));
    await saveScreenshot(tester, 'shared-camera');
    await env.dispose(tester);
  });

  test('fixtures are the bodies the models read', () {
    expect(testJpeg, isNotEmpty);
    expect(packageJson()['tasks'], hasLength(5));
  });
}
