import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import 'core/notifications/push_controller.dart';
import 'core/routing/app_router.dart';
import 'core/theme/app_theme.dart';
import 'core/sync/sync_controller.dart';

/// Root widget of the field app.
class SolaraFieldApp extends ConsumerWidget {
  const SolaraFieldApp({super.key});

  static const Locale locale = Locale('en', 'AU');

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final router = ref.watch(appRouterProvider);
    // Keeps the sync scheduler alive for the whole app lifetime.
    ref.listen(syncControllerProvider, (_, _) {});
    ref.listen(pushControllerProvider, (_, _) {});
    return MaterialApp.router(
      title: 'Solara Field',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light(),
      locale: locale,
      supportedLocales: const [locale],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      routerConfig: router,
    );
  }
}
