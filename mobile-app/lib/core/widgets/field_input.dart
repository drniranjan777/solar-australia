import 'package:flutter/services.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../theme/solara_tokens.dart';

/// Labelled text field (`.mob .field` + `.cell`): bold label above the cell,
/// teal focus outline and an error message below. Obscured fields get a 48 px
/// show/hide toggle.
class FieldInput extends StatefulWidget {
  const FieldInput({
    super.key,
    required this.label,
    required this.controller,
    this.fieldKey,
    this.errorText,
    this.hintText,
    this.helperText,
    this.keyboardType,
    this.textInputAction,
    this.autofillHints,
    this.obscure = false,
    this.enabled = true,
    this.autocorrect = false,
    this.textCapitalization = TextCapitalization.none,
    this.inputFormatters,
    this.maxLength,
    this.minLines,
    this.maxLines = 1,
    this.showCounter = false,
    this.focusNode,
    this.onChanged,
    this.onSubmitted,
    this.style,
  });

  final String label;
  final TextEditingController controller;

  /// Key applied to the inner [TextField] (used by tests).
  final Key? fieldKey;
  final String? errorText;
  final String? hintText;
  final String? helperText;
  final TextInputType? keyboardType;
  final TextInputAction? textInputAction;
  final Iterable<String>? autofillHints;
  final bool obscure;
  final bool enabled;
  final bool autocorrect;
  final TextCapitalization textCapitalization;
  final List<TextInputFormatter>? inputFormatters;
  final int? maxLength;

  /// More than one line makes a text area that grows up to [maxLines].
  final int? minLines;
  final int maxLines;

  /// Shows the number of characters used of [maxLength].
  final bool showCounter;
  final FocusNode? focusNode;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;
  final TextStyle? style;

  @override
  State<FieldInput> createState() => _FieldInputState();
}

class _FieldInputState extends State<FieldInput> {
  bool _hidden = true;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        // The visible label is read with the field (see the Semantics below).
        ExcludeSemantics(child: Text(widget.label, style: theme.textTheme.labelMedium)),
        const SizedBox(height: 7),
        Semantics(
          container: true,
          label: widget.label,
          child: TextField(
            key: widget.fieldKey,
            controller: widget.controller,
            focusNode: widget.focusNode,
            enabled: widget.enabled,
            obscureText: widget.obscure && _hidden,
            enableSuggestions: !widget.obscure && widget.autocorrect,
            autocorrect: !widget.obscure && widget.autocorrect,
            keyboardType: widget.obscure ? TextInputType.visiblePassword : widget.keyboardType,
            textInputAction: widget.textInputAction,
            textCapitalization: widget.textCapitalization,
            autofillHints: widget.enabled ? widget.autofillHints : null,
            inputFormatters: widget.inputFormatters,
            maxLength: widget.maxLength,
            minLines: widget.minLines,
            maxLines: widget.maxLines,
            onChanged: widget.onChanged,
            onSubmitted: widget.onSubmitted,
            style: (widget.style ?? const TextStyle(fontSize: 14)).copyWith(color: tokens.ink),
            decoration: InputDecoration(
              counterText: widget.showCounter ? null : '',
              hintText: widget.hintText,
              helperText: widget.helperText,
              helperMaxLines: 3,
              errorText: widget.errorText,
              suffixIcon: widget.obscure
                  ? IconButton(
                      tooltip: _hidden ? 'Show password' : 'Hide password',
                      onPressed: () => setState(() => _hidden = !_hidden),
                      icon: Icon(_hidden ? LucideIcons.eye : LucideIcons.eyeOff, size: 18, color: tokens.muted),
                    )
                  : null,
            ),
          ),
        ),
      ],
    );
  }
}
