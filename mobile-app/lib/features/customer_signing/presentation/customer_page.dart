import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/theme/solara_tokens.dart';
import '../../../core/widgets/widgets.dart';

/// Pill in the header of every customer screen.
const Widget secureLinkPill = Pill(label: 'Secure link', tone: Tone.green, icon: LucideIcons.lockKeyhole);

/// Header and body of a customer screen. No navigation, help or staff data.
class CustomerPage extends StatelessWidget {
  const CustomerPage({super.key, required this.content, this.bottom = const []});

  final List<Widget> content;
  final List<Widget> bottom;

  @override
  Widget build(BuildContext context) => ScreenScaffold(
        header: const BrandHeader(trailing: secureLinkPill),
        body: ScreenBody(content: content, bottom: bottom),
      );
}
