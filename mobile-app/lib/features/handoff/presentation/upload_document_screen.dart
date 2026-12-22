import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/database/app_database.dart';
import '../../../core/documents/document_models.dart';
import '../../../core/documents/document_providers.dart';
import '../../../core/documents/document_service.dart';
import '../../../core/field/field_providers.dart';
import '../../../core/field/rules/job_view.dart';
import '../../../core/time/server_clock.dart';
import '../../../core/routing/routes.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/widgets/widgets.dart';
import '../../jobs/application/jobs_providers.dart';
import '../../jobs/domain/checklist_rows.dart';
import '../../jobs/presentation/shared/help_button.dart';
import '../../jobs/presentation/shared/job_gate.dart';
import '../application/handoff_screen_providers.dart';
import '../domain/document_form.dart';
import '../domain/document_receipt.dart';
import 'document_fields.dart';

/// M52 — Upload COES. A document issued elsewhere, chosen from the device's
/// files; never field evidence.
class UploadDocumentScreen extends ConsumerStatefulWidget {
  const UploadDocumentScreen({super.key, required this.jobId, required this.taskId});

  final String jobId;
  final String taskId;

  @override
  ConsumerState<UploadDocumentScreen> createState() => _UploadDocumentScreenState();
}

class _UploadDocumentScreenState extends ConsumerState<UploadDocumentScreen> {
  final _reference = TextEditingController();
  DocumentGroup _group = DocumentGroup.coes;
  DateTime? _issueDate;

  /// Document whose details fill the form.
  String? _loadedId;
  bool _choosing = false;
  bool _sending = false;
  String? _fileError, _referenceError, _dateError;

  bool get _busy => _choosing || _sending;

  @override
  void dispose() {
    _reference.dispose();
    super.dispose();
  }

  /// Continues a refused document with the details it was sent with, unless the
  /// user has started to type others.
  void _load(DocumentRecord? record) {
    if (record == null || record.id == _loadedId) return;
    _loadedId = record.id;
    final row = record.row;
    final group = DocumentGroup.parse(row.docGroup);
    if (group == null || _reference.text.isNotEmpty || _issueDate != null) return;
    _group = group;
    _reference.text = row.certificateReference ?? '';
    _issueDate = parseWireDay(row.issueDate);
  }

  Future<void> _choose(JobView view, DocumentRecord? current) async {
    if (_busy) return;
    setState(() {
      _choosing = true;
      _fileError = null;
    });
    final service = ref.read(documentServiceProvider);
    try {
      final chosen = await service.choose(
        jobId: widget.jobId,
        jobNumber: view.job.jobNumber,
        taskId: widget.taskId,
      );
      if (chosen == null) return;
      // The service replaces drafts itself; a refused file is replaced here.
      if (current != null && current.row.state != LocalDocumentState.draft) await service.discard(current.id);
      if (mounted) announce(context, '${chosen.row.fileName} selected');
    } on DocumentException catch (error) {
      if (mounted) setState(() => _fileError = documentFailureText(error));
    } finally {
      if (mounted) setState(() => _choosing = false);
    }
  }

  Future<void> _send(DocumentRecord? record, DateTime today) async {
    if (_busy) return;
    final form = DocumentForm(group: _group, reference: _reference.text, issueDate: _issueDate);
    setState(() {
      _fileError = record == null ? 'Choose the issued document first.' : null;
      _referenceError = form.referenceError;
      _dateError = form.issueDateError(today);
    });
    if (record == null || _referenceError != null || _dateError != null) return;
    setState(() => _sending = true);
    final date = form.issueDate;
    try {
      await ref.read(documentServiceProvider).send(
            record.id,
            group: form.group,
            certificateReference: form.cleanReference,
            issueDate: date == null ? null : wireDay(date),
          );
      if (mounted) context.pushReplacement(Routes.submissionReceipt(widget.jobId, record.id));
    } on Exception {
      if (!mounted) return;
      setState(() {
        _sending = false;
        _fileError = 'The document could not be queued on this device. Try again.';
      });
    }
  }

  /// Leaving drops a draft. A refused document stays until the user removes it.
  Future<void> _leave(DocumentRecord? record) async {
    if (_busy) return;
    if (record != null && record.row.state == LocalDocumentState.draft) {
      if (!await _confirmDiscard()) return;
      await ref.read(documentServiceProvider).discard(record.id);
    }
    if (mounted) goBack(context, fallback: Routes.job(widget.jobId));
  }

  Future<bool> _confirmDiscard() => showConfirmDialog(
        context,
        title: 'Discard this upload?',
        message: 'The copy in this app is removed. The file on your device is not changed.',
        confirmLabel: 'Discard',
        cancelLabel: 'Keep',
        destructive: true,
      );

  Future<void> _remove(DocumentRecord record) async {
    if (!await _confirmDiscard() || !mounted) return;
    final removed = await ref.read(documentServiceProvider).discard(record.id);
    if (!mounted) return;
    if (removed) {
      setState(() {
        _reference.clear();
        _issueDate = null;
        _fileError = _referenceError = _dateError = null;
      });
    }
    showAppSnackBar(context, removed ? 'Upload removed.' : 'This document is already on its way.');
  }

  @override
  Widget build(BuildContext context) {
    final view = ref.watch(jobViewProvider(widget.jobId)).value;
    final documents = ref.watch(localDocumentsProvider(widget.jobId)).value;
    if (view == null || documents == null) {
      return JobGate(
        jobId: widget.jobId,
        titleOf: (_) => 'Upload COES',
        builder: (_, _, _, notices) =>
            (content: [...notices, const SkeletonPanel(semanticLabel: 'Loading the upload')], bottom: const []),
      );
    }
    final record = openDocument(documents, widget.taskId);
    _load(record);
    final parts = isLockedRecord(view.job)
        ? _locked(view, record)
        : !ref.watch(canUploadDocumentsProvider)
            ? _notAllowed(view, record)
            : _form(view, record, documents);
    return PopScope(
      canPop: !_busy && record?.row.state != LocalDocumentState.draft,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) unawaited(_leave(record));
      },
      child: ScreenScaffold(
        header: AppHeader(
          title: 'Upload COES',
          onBack: () => _leave(record),
          trailing: HelpButton(jobId: widget.jobId, taskId: widget.taskId),
        ),
        body: ScreenBody(content: parts.content, bottom: parts.bottom),
      ),
    );
  }

  Widget _title(JobView view) =>
      ScreenTitle(title: 'Certificate of Electrical Safety', subtitle: 'Issued document / ${view.job.jobNumber}');

  ScreenParts _locked(JobView view, DocumentRecord? record) => (
        content: [_title(view), ...jobStateAlerts(view)],
        bottom: [if (record != null) _removeButton(record)],
      );

  ScreenParts _notAllowed(JobView view, DocumentRecord? record) => (
        content: [
          _title(view),
          const AlertBox(
            key: Key('document.notAllowed'),
            tone: Tone.neutral,
            icon: LucideIcons.lock,
            title: "You can't upload documents",
            message: 'Your role does not include document uploads. Ask your office to add the certificate.',
          ),
        ],
        bottom: [if (record != null) _removeButton(record)],
      );

  Widget _removeButton(DocumentRecord record) => LinkButton(
        key: const Key('document.remove'),
        label: 'Remove this upload',
        icon: LucideIcons.trash2,
        onPressed: _busy ? null : () => _remove(record),
      );

  ScreenParts _form(JobView view, DocumentRecord? record, List<DocumentRecord> documents) {
    final maxBytes = ref.watch(documentLimitsProvider).value?.documentMaxBytes;
    final onServer = ref.watch(jobDocumentsProvider(widget.jobId)).value?.data ?? const <JobDocument>[];
    // The server checks the date in the company's zone.
    final today = ref.watch(companyTimeProvider).day(ref.watch(clockProvider)());
    final next = nextVersionLabel(onServer, _group);
    final refused = record != null && DocumentStage.of(record) == DocumentStage.refused;
    final duplicate = record?.duplicateOf;

    return (
      content: [
        _title(view),
        ..._history(record, documents, onServer),
        DocumentDropZone(
          busy: _choosing,
          onTap: _sending ? null : () => _choose(view, record),
          title: record?.row.fileName ?? 'Choose the issued document',
          detail: record == null
              ? 'PDF, JPG or PNG${maxBytes == null ? '' : ' • up to ${sizeLimit(maxBytes)}'}'
              : '${fileSize(record.row.sizeBytes)} • From device files',
          hint: next == null ? null : 'This will be $next. Earlier versions are kept.',
        ),
        if (_fileError case final error?)
          AlertBox(
            key: const Key('document.fileError'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            message: error,
            liveRegion: true,
          ),
        if (duplicate != null)
          AlertBox(
            key: const Key('document.duplicate'),
            tone: Tone.yellow,
            icon: LucideIcons.clock3,
            title: 'Already attached',
            message: 'This file is already on the job as ${duplicate.fileName} (${duplicate.versionLabel}).',
            liveRegion: true,
          )
        else if (refused)
          AlertBox(
            key: const Key('document.refused'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            title: 'Not received by the office',
            message: refusalText(record),
            liveRegion: true,
          ),
        _fields(today, installed: parseWireDay(view.job.installationDate)),
        const AlertBox(
          tone: Tone.blue,
          icon: LucideIcons.info,
          title: 'Documents only',
          message: 'This upload cannot replace mandatory in-app field photos.',
        ),
      ],
      bottom: [
        if (!ref.watch(isOnlineProvider))
          const AlertBox(
            key: Key('document.offline'),
            tone: Tone.yellow,
            icon: LucideIcons.wifiOff,
            message: "You're offline. The document waits on this device and uploads when you reconnect.",
          ),
        PrimaryButton(
          key: const Key('document.send'),
          label: 'Send for review',
          icon: LucideIcons.upload,
          loading: _sending,
          onPressed: duplicate == null && !_choosing ? () => _send(record, today) : null,
        ),
        if (refused) _removeButton(record),
      ],
    );
  }

  /// What already happened with the certificate of this job.
  List<Widget> _history(DocumentRecord? record, List<DocumentRecord> documents, List<JobDocument> onServer) {
    final onItsWay = documents.where((d) => d.row.taskId == widget.taskId && DocumentStage.of(d).isOnItsWay).firstOrNull;
    final returned = onServer
        .where((d) => d.group == DocumentGroup.coes.wire && const {'returned', 'blocked'}.contains(d.displayState))
        .firstOrNull;
    return [
      if (onItsWay != null && !_sending)
        AlertBox(
          key: const Key('document.onItsWay'),
          tone: Tone.yellow,
          icon: LucideIcons.clock3,
          title: 'Waiting to upload',
          message: '${onItsWay.row.fileName} is already on its way to the office.',
          onTap: () => context.push(Routes.submissionReceipt(widget.jobId, onItsWay.id)),
        ),
      if (returned != null && record == null && onItsWay == null)
        AlertBox(
          key: const Key('document.returned'),
          tone: Tone.red,
          icon: LucideIcons.circleAlert,
          title: returned.displayState == 'blocked' ? 'File rejected: failed safety check' : 'Returned by the office',
          message: '${returned.fileName} (${returned.versionLabel})'
              '${returned.returnReason == null ? '' : ': ${returned.returnReason}'}',
        ),
    ];
  }

  Widget _fields(DateTime today, {required DateTime? installed}) {
    final date = _issueDate;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 11,
      children: [
        FieldInput(
          label: 'Certificate reference',
          controller: _reference,
          fieldKey: const Key('document.reference'),
          enabled: !_sending,
          errorText: _referenceError,
          maxLength: 60,
          textCapitalization: TextCapitalization.characters,
          textInputAction: TextInputAction.done,
          onChanged: (_) {
            if (_referenceError != null) setState(() => _referenceError = null);
          },
        ),
        DayField(
          label: 'Issue date',
          value: date,
          today: today,
          errorText: _dateError,
          onChanged: _sending
              ? null
              : (day) => setState(() {
                    _issueDate = day;
                    _dateError = null;
                  }),
        ),
        if (date != null && installed != null && date.isBefore(installed))
          AlertBox(
            key: const Key('document.earlyDate'),
            tone: Tone.yellow,
            icon: LucideIcons.triangleAlert,
            message: 'This date is before the installation date (${longDay(installed)}). Check the certificate.',
          ),
        DocumentGroupField(
          // Rebuilt when a saved document fills the form.
          key: ValueKey('group.$_loadedId'),
          value: _group,
          onChanged: _sending
              ? null
              : (group) => setState(() {
                    _group = group;
                    _referenceError = _dateError = null;
                  }),
        ),
      ],
    );
  }
}
