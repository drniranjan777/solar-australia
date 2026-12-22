import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/issues/issue_providers.dart';
import '../../../../core/issues/report_service.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../jobs/application/jobs_providers.dart';
import '../../domain/signature_text.dart';

/// Length of the note the API accepts (`POST /field/signature-requests/{id}/issues`).
const int reportNoteMin = 10;
const int reportNoteMax = 500;

/// What a report is about.
@immutable
class SignatureReportTarget {
  const SignatureReportTarget({
    required this.jobId,
    required this.jobNumber,
    required this.requestId,
    required this.label,
    required this.title,
    required this.type,
    this.reasons = const [],
  });

  final String jobId;
  final String jobNumber;
  final String requestId;

  /// `Installer declaration v2`
  final String label;

  /// Heading of the form, the same words as the link that opened it.
  final String title;
  final SignatureIssueType type;

  /// Wire codes to choose from; a design mismatch lists parts instead.
  final List<String> reasons;
}

/// Asks what is wrong and queues the report; the request stays open.
Future<void> showSignatureReportSheet(BuildContext context, WidgetRef ref, SignatureReportTarget target) async {
  final saved = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => _ReportForm(target: target),
  );
  if (saved != true || !context.mounted) return;
  showAppSnackBar(
    context,
    ref.read(isOnlineProvider)
        ? 'Report saved. Sending it to the office.'
        : "Report saved on this device. It is sent when you're back online.",
  );
}

class _ReportForm extends ConsumerStatefulWidget {
  const _ReportForm({required this.target});

  final SignatureReportTarget target;

  @override
  ConsumerState<_ReportForm> createState() => _ReportFormState();
}

class _ReportFormState extends ConsumerState<_ReportForm> {
  static const Map<String, String> _parts = {
    'panels': 'Panels',
    'inverter': 'Inverter',
    'battery': 'Battery',
    'other': 'Other',
  };

  final TextEditingController _note = TextEditingController();
  final Set<String> _fields = {};
  String? _reason;
  bool _submitted = false;
  bool _saving = false;
  bool _failed = false;

  bool get _isMismatch => widget.target.type == SignatureIssueType.designMismatch;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  String? get _choiceError {
    if (!_submitted) return null;
    if (_isMismatch) return _fields.isEmpty ? 'Choose what does not match the design.' : null;
    return _reason == null ? 'Choose a reason.' : null;
  }

  String? get _noteError => _submitted && _note.text.trim().length < reportNoteMin
      ? 'Describe what is wrong in at least $reportNoteMin characters.'
      : null;

  Future<void> _send() async {
    setState(() {
      _submitted = true;
      _failed = false;
    });
    final problem = _choiceError ?? _noteError;
    if (problem != null) return announce(context, problem);
    setState(() => _saving = true);
    final target = widget.target;
    try {
      await ref.read(reportServiceProvider).reportSignatureIssue(
            jobId: target.jobId,
            jobNumber: target.jobNumber,
            requestId: target.requestId,
            targetLabel: target.label,
            type: target.type,
            note: _note.text.trim(),
            reason: _reason,
            fields: [
              for (final part in _parts.keys)
                if (_fields.contains(part)) part,
            ],
          );
      if (mounted) Navigator.of(context).pop(true);
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _failed = true;
      });
    }
  }

  Widget _partChoices() => Column(
        children: [
          for (final MapEntry(key: code, value: label) in _parts.entries)
            CheckboxListTile(
              key: Key('report.field.$code'),
              value: _fields.contains(code),
              onChanged: (chosen) => setState(() => chosen == true ? _fields.add(code) : _fields.remove(code)),
              title: Text(label, style: const TextStyle(fontSize: 14)),
              controlAffinity: ListTileControlAffinity.leading,
              contentPadding: EdgeInsets.zero,
            ),
        ],
      );

  Widget _reasonChoices() => RadioGroup<String>(
        groupValue: _reason,
        onChanged: (value) => setState(() => _reason = value),
        child: Column(
          children: [
            for (final code in widget.target.reasons)
              RadioListTile<String>(
                key: Key('report.reason.$code'),
                value: code,
                title: Text(reportReasonLabel(code), style: const TextStyle(fontSize: 14)),
                contentPadding: EdgeInsets.zero,
              ),
          ],
        ),
      );

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tokens = SolaraTokens.of(context);
    final choiceError = _choiceError;
    return SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(18, 18, 18, 18 + MediaQuery.viewInsetsOf(context).bottom),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Semantics(header: true, child: Text(widget.target.title, style: theme.textTheme.titleMedium)),
          const SizedBox(height: 4),
          Text(
            'The office checks it. The declaration stays unsigned until you sign it.',
            style: TextStyle(fontSize: 13, color: tokens.muted),
          ),
          const SizedBox(height: 12),
          Text(_isMismatch ? 'What does not match?' : 'Reason', style: theme.textTheme.labelMedium),
          if (_isMismatch) _partChoices() else _reasonChoices(),
          if (choiceError != null) Text(choiceError, style: TextStyle(fontSize: 12, color: tokens.danger)),
          const SizedBox(height: 12),
          FieldInput(
            label: 'Note',
            fieldKey: const Key('report.note'),
            controller: _note,
            enabled: !_saving,
            minLines: 3,
            maxLines: 6,
            maxLength: reportNoteMax,
            showCounter: true,
            autocorrect: true,
            textCapitalization: TextCapitalization.sentences,
            onChanged: (_) => setState(() {}),
            hintText: 'What needs to change?',
            errorText: _noteError,
          ),
          if (_failed) ...[
            const SizedBox(height: 8),
            const AlertBox(
              tone: Tone.red,
              icon: LucideIcons.circleAlert,
              message: 'The report could not be saved on this device. Try again.',
              liveRegion: true,
            ),
          ],
          const SizedBox(height: 12),
          PrimaryButton(
            key: const Key('report.send'),
            label: 'Send report',
            icon: LucideIcons.flag,
            loading: _saving,
            onPressed: () => unawaited(_send()),
          ),
          const SizedBox(height: 8),
          SecondaryButton(label: 'Cancel', onPressed: _saving ? null : () => Navigator.of(context).pop(false)),
        ],
      ),
    );
  }
}
