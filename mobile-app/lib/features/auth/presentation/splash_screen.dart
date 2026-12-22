import 'package:material_ui/material_ui.dart';

import '../../../core/widgets/widgets.dart';

/// Shown while the stored session is restored at start-up.
class SplashScreen extends StatelessWidget {
  const SplashScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Center(
        child: Semantics(
          label: 'Starting Solara Field',
          liveRegion: true,
          child: const ExcludeSemantics(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                SolaraLogo(height: 160),
                SizedBox(height: 24),
                SizedBox.square(dimension: 24, child: CircularProgressIndicator(strokeWidth: 2.5)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
