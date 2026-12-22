import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/documents/document_models.dart';
import '../../../core/documents/document_providers.dart';
import '../../../core/handoff/handoff_models.dart';
import '../../../core/handoff/handoff_providers.dart';
import '../../../core/routing/routes.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/utils/formatters.dart';
import '../../../core/widgets/widgets.dart';
import '../../jobs/application/jobs_providers.dart';
import '../../jobs/presentation/shared/help_button.dart';
import '../../jobs/presentation/shared/job_gate.dart';
import '../application/handoff_screen_providers.dart';
import '../domain/document_receipt.dart';
import '../domain/leave_summary.dart';
import 'receipt_widgets.dart';

/// M56 — Sent to the office: the field submission of a job, or one document.
///
/// [submissionId] is the id of a document on this device; anything else stands
/// for the latest field submission of the job.
class SubmissionReceiptScreen extends ConsumerWidget {
  const SubmissionReceiptScreen({super.key, required this.jobId, required this.submissionId, this.answer});

  final String jobId;
  final String submissionId;

  /// The server's answer to the submission just sent. It stands in until the
  /// receipt is loaded, or when the connection drops right after sending.
  final SubmissionReceipt? answer;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final document = ref.watch(localDocumentProvider(submissionId));
    final record = document.value;
    final ScreenParts parts;
    if (document.isLoading && record == null) {
      parts = _loading;
    } else if (record == null) {
      parts = _submission(context, ref);
    } else if (DocumentStage.of(record) == DocumentStage.received && record.receipt != null) {
      parts = _receivedDocument(context, ref, record, record.receipt!);
    } else {
      parts = _unsentDocument(context, ref, record);
    }
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) context.go(Routes.jobs);
      },
      child: ScreenScaffold(
        header: AppHeader(
          title: 'Sent to the office',
          onBack: () => context.go(Routes.jobs),
          backTooltip: 'Back to jobs',
          trailing: HelpButton(jobId: jobId),
        ),
        body: ScreenBody(
          onRefresh: () => _refresh(ref, isDocument: record != null),
          content: parts.content,
          bottom: [
            ...parts.bottom,
            PrimaryButton(
              key: const Key('receipt.jobs'),
              label: 'View assignments',
              icon: LucideIcons.briefcase,
              onPressed: () => context.go(Routes.jobs),
            ),
            LinkButton(
              key: const Key('receipt.alerts'),
              label: 'Check notifications',
              onPressed: () => context.go(Routes.alerts),
            ),
          ],
        ),
      ),
    );
  }

  static const ScreenParts _loading =
      (content: [SkeletonPanel(semanticLabel: 'Loading the receipt')], bottom: []);

  Future<void> _refresh(WidgetRef ref, {required bool isDocument}) async {
    if (isDocument) {
      ref.invalidate(jobDocumentsProvider(jobId));
      await ref.read(jobDocumentsProvider(jobId).future);
    } else {
      ref.invalidate(submissionReceiptProvider(jobId));
      await ref.read(submissionReceiptProvider(jobId).future);
    }
  }

  ScreenParts _submission(BuildContext context, WidgetRef ref) {
    final feed = ref.watch(submissionReceiptProvider(jobId)).value;
    final answered = answer;
    if (answered == null && (feed == null || feed.isLoading)) return _loading;
    final loaded = feed?.data;
    // A saved receipt may still be the one before a correction.
    final receipt = answered != null && (loaded == null || loaded.submittedAt.isBefore(answered.submittedAt))
        ? answered
        : loaded;
    final error = feed?.error;
    if (receipt == null) {
      return (
        content: [
          if (error == null || error.statusCode == 404)
            const EmptyPanel(
              title: 'Nothing sent yet',
              message: 'The field work of this job has not been submitted to the office.',
            )
          else
            FeedProblem(
              error: error,
              failureTitle: "Couldn't load the receipt.",
              onRetry: () => ref.invalidate(submissionReceiptProvider(jobId)),
            ),
        ],
        bottom: const [],
      );
    }
    final time = ref.watch(jobTimeProvider(jobId));
    final fetchedAt = feed?.fetchedAt;
    // The lead may submit without records the office refused (M51).
    final queue = ref.watch(leaveQueueProvider(jobId));
    final refused = queue.attention;
    return (
      content: [
        if (error != null && fetchedAt != null)
          OfflineNotice(updatedLabel: time.timeWithZone(fetchedAt), error: error),
        const ReceiptHead.received(),
        ReceiptPanel(jobId: jobId, suburb: receipt.suburb, rows: [
          KeyValueRow(
            label: 'Upload',
            value: refused > 0
                ? '${Formatters.count(refused, 'record')} not received'
                : queue.waiting > 0
                    ? '${Formatters.count(queue.waiting, 'record')} waiting to upload'
                    : 'Complete',
          ),
          KeyValueRow(label: 'Review', value: reviewLabel(receipt.review.status)),
          KeyValueRow(label: 'Assigned to', value: receipt.review.reviewerName ?? officeTeam),
          KeyValueRow(label: 'Submitted', value: time.dateTime(receipt.submittedAt, year: false)),
          if (receipt.heldReferences.isNotEmpty)
            KeyValueRow(label: 'On hold', value: receipt.heldReferences.join(', ')),
        ]),
        if (refused > 0)
          AlertBox(
            key: const Key('receipt.refused'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            title: '${Formatters.count(refused, 'record')} not received',
            message: 'The office did not accept ${refused == 1 ? 'it' : 'them'}. '
                'Open the Sync centre to see why and what to do.',
            onTap: () => context.push(Routes.jobSync(jobId)),
          ),
        if (receipt.review.status == 'changes_requested')
          AlertBox(
            key: const Key('receipt.returned'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            title: 'Correction requested',
            message: 'The office returned part of this work. Open the job to see what to do.',
            onTap: () => context.push(Routes.job(jobId)),
          )
        else
          const WatchAlertsBox(),
      ],
      bottom: const [],
    );
  }

  ScreenParts _receivedDocument(BuildContext context, WidgetRef ref, DocumentRecord record, DocumentReceipt receipt) {
    // The same document in the office's list is newer than the receipt.
    final current = ref
        .watch(jobDocumentsProvider(jobId))
        .value
        ?.data
        ?.where((d) => d.documentId == receipt.documentId)
        .firstOrNull;
    final taskId = record.row.taskId;
    return (
      content: [
        const ReceiptHead.received(),
        ReceiptPanel(
          jobId: jobId,
          jobNumber: record.row.jobNumber,
          document: '${receipt.fileName} (${receipt.versionLabel})',
          rows: [
            const KeyValueRow(label: 'Upload', value: 'Complete'),
            KeyValueRow(label: 'Review', value: documentReviewLabel(receipt, current)),
            KeyValueRow(label: 'Assigned to', value: receipt.reviewerName ?? officeTeam),
          ],
        ),
        if (needsNewVersion(receipt, current))
          AlertBox(
            key: const Key('receipt.returned'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            title: 'A new version is needed',
            message: current?.returnReason ?? 'The office could not use this file.',
            onTap: taskId == null ? null : () => context.push(Routes.uploadDocument(jobId, taskId)),
          )
        else
          const WatchAlertsBox(),
      ],
      bottom: const [],
    );
  }

  ScreenParts _unsentDocument(BuildContext context, WidgetRef ref, DocumentRecord record) {
    final stage = DocumentStage.of(record);
    final taskId = record.row.taskId;
    return (
      content: [
        _unsentHead(stage, duplicate: record.duplicateOf != null, online: ref.watch(isOnlineProvider)),
        ReceiptPanel(
          jobId: jobId,
          jobNumber: record.row.jobNumber,
          document: record.row.fileName,
          rows: [
            KeyValueRow(
              label: 'Upload',
              value: switch (stage) {
                DocumentStage.uploading => 'Uploading ${(record.progress * 100).floor().clamp(0, 99)}%',
                DocumentStage.failed => 'Last try failed',
                DocumentStage.refused => 'Not received',
                DocumentStage.draft => 'Not sent',
                _ => 'Queued',
              },
            ),
            const KeyValueRow(label: 'Review', value: 'Not started'),
          ],
        ),
        if (stage == DocumentStage.refused)
          RefusedDocumentBox(record: record)
        else if (stage.isOnItsWay)
          const AlertBox(
            key: Key('receipt.queued'),
            tone: Tone.yellow,
            icon: LucideIcons.clock3,
            title: 'Keep the app installed',
            message: 'Do not clear storage until the upload finishes.',
          ),
      ],
      bottom: [
        if (!stage.isOnItsWay && taskId != null)
          SecondaryButton(
            key: const Key('receipt.openUpload'),
            label: stage == DocumentStage.draft ? 'Finish the upload' : 'Check the document',
            icon: LucideIcons.fileText,
            onPressed: () => context.push(Routes.uploadDocument(jobId, taskId)),
          )
        else if (stage == DocumentStage.failed || !stage.isOnItsWay)
          SecondaryButton(
            key: const Key('receipt.sync'),
            label: 'Open Sync centre',
            icon: LucideIcons.refreshCw,
            onPressed: () => context.push(Routes.jobSync(jobId)),
          ),
      ],
    );
  }

  static Widget _unsentHead(DocumentStage stage, {required bool duplicate, required bool online}) => switch (stage) {
        DocumentStage.draft => const ReceiptHead(
            icon: LucideIcons.clock3,
            tone: Tone.yellow,
            title: 'Not sent yet',
            subtitle: 'Finish the details and send the document for review.',
          ),
        DocumentStage.refused when duplicate => const ReceiptHead(
            icon: LucideIcons.clock3,
            tone: Tone.yellow,
            title: 'Already attached',
            subtitle: 'This file is already on the job.',
          ),
        DocumentStage.refused => const ReceiptHead(
            icon: LucideIcons.circleAlert,
            tone: Tone.red,
            title: 'Not received',
            subtitle: 'The office did not accept this document.',
          ),
        _ => ReceiptHead(
            icon: LucideIcons.clock3,
            tone: Tone.yellow,
            title: 'Waiting to upload',
            subtitle:
                online ? 'Keep the app open while your document uploads.' : 'Your document will upload when you reconnect.',
          ),
      };
}
