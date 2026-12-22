import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/widgets/widgets.dart';
import '../../domain/manual_serial.dart';

/// "Correct manually": the serial as printed, why it was typed, and a note.
/// The label photo stays attached and the reviewer sees that it was typed.
Future<ManualSerial?> showManualSerialSheet(BuildContext context, {ManualSerial? initial, String? scanned}) =>
    showModalBottomSheet<ManualSerial>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _ManualSerialForm(initial: initial, scanned: scanned),
    );

class _ManualSerialForm extends StatefulWidget {
  const _ManualSerialForm({this.initial, this.scanned});

  final ManualSerial? initial;
  final String? scanned;

  @override
  State<_ManualSerialForm> createState() => _ManualSerialFormState();
}

class _ManualSerialFormState extends State<_ManualSerialForm> {
  static const String _reasonMissing = 'Choose why the serial was typed.';

  late final TextEditingController _value = TextEditingController(text: widget.initial?.value ?? widget.scanned ?? '');
  late final TextEditingController _note = TextEditingController(text: widget.initial?.note ?? '');
  late ManualReason? _reason = widget.initial?.reason;
  bool _submitted = false;

  @override
  void dispose() {
    _value.dispose();
    _note.dispose();
    super.dispose();
  }

  void _submit() {
    setState(() => _submitted = true);
    final reason = _reason;
    final error = ManualSerial.valueError(_value.text) ??
        (reason == null ? _reasonMissing : null) ??
        ManualSerial.noteError(_note.text);
    if (error != null) return announce(context, error);
    Navigator.of(context).pop(ManualSerial(value: _value.text, reason: reason!, note: _note.text));
  }

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(18, 18, 18, 24 + MediaQuery.viewInsetsOf(context).bottom),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          const ScreenTitle(
            title: 'Correct manually',
            subtitle: 'Type the serial exactly as printed. The label photo stays attached for the reviewer.',
          ),
          const SizedBox(height: 15),
          FieldInput(
            label: 'Serial',
            controller: _value,
            fieldKey: const Key('manual.value'),
            textCapitalization: TextCapitalization.characters,
            errorText: _submitted ? ManualSerial.valueError(_value.text) : null,
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: 15),
          Semantics(header: true, child: Text('Reason', style: Theme.of(context).textTheme.labelMedium)),
          RadioGroup<ManualReason>(
            groupValue: _reason,
            onChanged: (value) => setState(() => _reason = value),
            child: Column(
              children: [
                for (final reason in ManualReason.values)
                  RadioListTile<ManualReason>(
                    value: reason,
                    title: Text(reason.label),
                    contentPadding: EdgeInsets.zero,
                  ),
              ],
            ),
          ),
          if (_submitted && _reason == null)
            Text(_reasonMissing, style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.error)),
          const SizedBox(height: 15),
          FieldInput(
            label: 'Note',
            controller: _note,
            fieldKey: const Key('manual.note'),
            autocorrect: true,
            minLines: 2,
            maxLines: 5,
            textCapitalization: TextCapitalization.sentences,
            maxLength: ManualSerial.noteMaxLength,
            helperText: 'What is wrong with the label or its code?',
            errorText: _submitted ? ManualSerial.noteError(_note.text) : null,
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: 18),
          PrimaryButton(label: 'Use this serial', icon: LucideIcons.check, onPressed: _submit),
          const SizedBox(height: 6),
          LinkButton(label: 'Cancel', onPressed: () => Navigator.of(context).pop()),
        ],
      ),
    );
  }
}
