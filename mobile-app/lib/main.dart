import 'package:lucide_icons_flutter/lucide_icons.dart';

import 'bootstrap.dart';

Future<void> main() async {
  // Lets the compiler tree-shake the Lucide icon font.
  LucideIcons.forceCompileTimeTreeShaking();
  await bootstrap();
}
