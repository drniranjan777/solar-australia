import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart' show OffsetLayer;
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

bool _fontsLoaded = false;

/// Loads Inter and the Lucide icon fonts, so a test renders what users see.
Future<void> loadAppFonts() async {
  if (_fontsLoaded) return;
  _fontsLoaded = true;
  final inter = FontLoader('Inter')
    ..addFont(rootBundle.load('assets/fonts/Inter-Regular.ttf'))
    ..addFont(rootBundle.load('assets/fonts/Inter-Bold.ttf'));
  await inter.load();
  final manifest = await rootBundle.loadStructuredData<List<String>>(
    'FontManifest.json',
    (text) async => RegExp(r'"family":"([^"]*[Ll]ucide[^"]*)"[^\]]*?"asset":"([^"]+)"')
        .allMatches(text)
        .expand((m) => [m[1]!, m[2]!])
        .toList(),
  );
  for (var i = 0; i + 1 < manifest.length; i += 2) {
    await (FontLoader(manifest[i])..addFont(rootBundle.load(manifest[i + 1]))).load();
  }
}

/// Writes the current frame to `build/screens/<id>.png` at 2x. Call
/// [loadAppFonts] in `setUpAll` and pump the screen first, usually with
/// `TestEnv.pumpScreen` (375 x 812). A taller test window is cut to a phone's
/// height for the picture only.
Future<void> saveScreenshot(WidgetTester tester, String id) async {
  final window = tester.view.physicalSize;
  final phone = tester.view.devicePixelRatio == 1 && window.width == 375 && window.height > 812;
  if (phone) {
    tester.view.physicalSize = const Size(375, 812);
    await tester.pump();
  }
  // Lets photos decode before the frame is taken.
  await tester.runAsync(() async {
    for (final element in find.byType(Image).evaluate()) {
      await precacheImage((element.widget as Image).image, element);
    }
  });
  await tester.pump();
  final view = tester.binding.renderViews.first;
  await tester.runAsync(() async {
    // ignore: invalid_use_of_protected_member
    final layer = view.layer! as OffsetLayer;
    final image = await layer.toImage(Offset.zero & view.size, pixelRatio: 2);
    final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
    image.dispose();
    File('build/screens/$id.png')
      ..createSync(recursive: true)
      ..writeAsBytesSync(bytes!.buffer.asUint8List());
  });
  if (phone) {
    tester.view.physicalSize = window;
    await tester.pump();
  }
}
