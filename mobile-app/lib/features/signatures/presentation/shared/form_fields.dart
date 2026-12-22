import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/theme/solara_tokens.dart';

typedef SelectOption<T> = ({T value, String label, bool enabled});

/// Labelled select (`.mob .field` with a chevron). Give it a key that contains
/// [value] when the value can change from outside.
class SelectField<T> extends StatelessWidget {
  const SelectField({
    super.key,
    required this.label,
    required this.value,
    required this.options,
    required this.onChanged,
    this.fieldKey,
    this.errorText,
  });

  final String label;

  /// Null until something was chosen.
  final T? value;
  final List<SelectOption<T>> options;

  /// Null locks the field.
  final ValueChanged<T>? onChanged;
  final Key? fieldKey;
  final String? errorText;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    final change = onChanged;
    return _Labelled(
      label: label,
      child: DropdownButtonFormField<T>(
        key: fieldKey,
        initialValue: value,
        isExpanded: true,
        itemHeight: null,
        hint: Text('Choose', style: TextStyle(fontSize: 14, color: tokens.muted)),
        icon: Icon(LucideIcons.chevronDown, size: 18, color: tokens.muted),
        decoration: InputDecoration(errorText: errorText),
        // Without a style the theme's bold title style is used.
        style: TextStyle(
          fontSize: 14,
          fontWeight: FontWeight.w400,
          color: tokens.ink,
          fontFamily: DefaultTextStyle.of(context).style.fontFamily,
        ),
        items: [
          for (final option in options)
            DropdownMenuItem(
              value: option.value,
              enabled: option.enabled,
              child: Text(
                option.label,
                style: TextStyle(fontSize: 14, color: option.enabled ? tokens.ink : tokens.muted),
              ),
            ),
        ],
        onChanged: change == null
            ? null
            : (value) {
                if (value != null) change(value);
              },
      ),
    );
  }
}

/// Labelled value the user cannot edit here.
class ReadOnlyField extends StatelessWidget {
  const ReadOnlyField({super.key, required this.label, required this.value, this.errorText});

  final String label;
  final String? value;

  /// Why there is no value.
  final String? errorText;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    return MergeSemantics(
      child: _Labelled(
        label: label,
        child: InputDecorator(
          decoration: InputDecoration(errorText: errorText),
          child: Text(
            value ?? 'Not on record',
            style: TextStyle(fontSize: 14, color: value == null ? tokens.muted : tokens.ink),
          ),
        ),
      ),
    );
  }
}

class _Labelled extends StatelessWidget {
  const _Labelled({required this.label, required this.child});

  final String label;
  final Widget child;

  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          // Read together with the field below.
          ExcludeSemantics(child: Text(label, style: Theme.of(context).textTheme.labelMedium)),
          const SizedBox(height: 7),
          Semantics(container: true, label: label, child: child),
        ],
      );
}
