import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/theme/solara_tokens.dart';

/// Search box of M22 (`.mob .slot`): magnifier and prompt in one cell.
class JobSearchField extends StatelessWidget {
  const JobSearchField({super.key, required this.controller, required this.onChanged});

  static const String _label = 'Search job or address';

  final TextEditingController controller;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    OutlineInputBorder border(Color color, [double width = 1]) => OutlineInputBorder(
          borderRadius: BorderRadius.circular(9),
          borderSide: BorderSide(color: color, width: width),
        );
    return Semantics(
      container: true,
      // The prompt disappears while typing; the name of the field must not.
      label: _label,
      child: TextField(
        key: const Key('jobs.search'),
        controller: controller,
        autocorrect: false,
        enableSuggestions: false,
        textInputAction: TextInputAction.search,
        onChanged: onChanged,
        onSubmitted: onChanged,
        style: TextStyle(fontSize: 13, color: tokens.ink),
        decoration: InputDecoration(
          hint: ExcludeSemantics(child: Text(_label, style: TextStyle(fontSize: 13, color: tokens.muted))),
          fillColor: const Color(0xFFF8F9FC),
          prefixIcon: Icon(LucideIcons.search, size: 18, color: tokens.muted),
          prefixIconConstraints: const BoxConstraints(minWidth: 42, minHeight: 48),
          contentPadding: const EdgeInsets.fromLTRB(0, 12, 14, 12),
          enabledBorder: border(tokens.border),
          focusedBorder: border(tokens.focusRing, 2),
        ),
      ),
    );
  }
}
