import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../domain/correction_copy.dart';

/// Input of every "report a problem" form of the field app: a reason and a
/// description of 10 to 500 characters. Errors show after the first try to send.
class IssueFormController<T extends Object> extends ChangeNotifier {
  IssueFormController({this._reason, this.reasonRequired = true}) {
    details.addListener(_changed);
  }

  static const String reasonMessage = 'Choose an issue.';
  static const String detailsMessage = 'Describe what happened (at least ${NoteRules.min} characters).';

  final TextEditingController details = TextEditingController();
  final bool reasonRequired;
  T? _reason;
  bool _checked = false;

  T? get reason => _reason;
  set reason(T? value) {
    _reason = value;
    notifyListeners();
  }

  String get text => details.text.trim();

  String? get reasonError => _checked && reasonRequired && _reason == null ? reasonMessage : null;
  String? get detailsError => _checked && NoteRules.isShort(details.text) ? detailsMessage : null;

  /// First problem, or null when the form can be sent.
  String? check() {
    _checked = true;
    notifyListeners();
    return reasonError ?? detailsError;
  }

  void _changed() {
    if (_checked) notifyListeners();
  }

  @override
  void dispose() {
    details.dispose();
    super.dispose();
  }
}

/// Reason select and details of an [IssueFormController].
class IssueFormFields<T extends Object> extends StatelessWidget {
  const IssueFormFields({
    super.key,
    required this.controller,
    required this.options,
    required this.labelOf,
    this.reasonLabel = 'Issue',
    this.detailsLabel = 'Details',
    this.enabled = true,
  });

  final IssueFormController<T> controller;
  final List<T> options;
  final String Function(T value) labelOf;
  final String reasonLabel;
  final String detailsLabel;
  final bool enabled;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: controller,
        builder: (context, _) => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            if (options.isNotEmpty) ...[
              SelectField<T>(
                key: const Key('issue.reason'),
                label: reasonLabel,
                value: controller.reason,
                options: options,
                labelOf: labelOf,
                errorText: controller.reasonError,
                onChanged: enabled ? (value) => controller.reason = value : null,
              ),
              const SizedBox(height: 12),
            ],
            FieldInput(
              label: detailsLabel,
              fieldKey: const Key('issue.details'),
              controller: controller.details,
              minLines: 1,
              maxLines: 6,
              maxLength: NoteRules.max,
              keyboardType: TextInputType.multiline,
              autocorrect: true,
              textCapitalization: TextCapitalization.sentences,
              enabled: enabled,
              errorText: controller.detailsError,
            ),
          ],
        ),
      );
}

/// Labelled drop-down in the look of [FieldInput].
class SelectField<T extends Object> extends StatelessWidget {
  const SelectField({
    super.key,
    required this.label,
    required this.value,
    required this.options,
    required this.labelOf,
    required this.onChanged,
    this.errorText,
  });

  final String label;
  final T? value;
  final List<T> options;
  final String Function(T value) labelOf;
  final ValueChanged<T?>? onChanged;
  final String? errorText;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        ExcludeSemantics(child: Text(label, style: Theme.of(context).textTheme.labelMedium)),
        const SizedBox(height: 7),
        Semantics(
          container: true,
          label: label,
          child: DropdownButtonFormField<T>(
            initialValue: value,
            isExpanded: true,
            itemHeight: null,
            style: TextStyle(fontSize: 14, color: tokens.ink, fontFamily: DefaultTextStyle.of(context).style.fontFamily),
            icon: Icon(LucideIcons.chevronDown, size: 18, color: tokens.muted),
            decoration: InputDecoration(errorText: errorText),
            // The padding belongs to the open list; in the closed field it would clip the text.
            selectedItemBuilder: (context) => [
              for (final option in options)
                Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: Text(labelOf(option), maxLines: 1, overflow: TextOverflow.ellipsis),
                ),
            ],
            items: [
              for (final option in options)
                DropdownMenuItem(
                  value: option,
                  child: Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: Text(labelOf(option))),
                ),
            ],
            onChanged: onChanged,
          ),
        ),
      ],
    );
  }
}
