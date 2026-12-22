import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/issues/issue_models.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/server_clock.dart';
import '../../../../core/utils/field_formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../jobs/application/jobs_providers.dart';
import '../../application/corrections_providers.dart';
import '../../domain/correction_copy.dart';
import '../shared/issue_gate.dart';

/// M35 — receipt of a resubmission and its decision. [receipt] is the answer
/// just received; after a restart the request itself carries the same facts.
class CorrectionSentScreen extends StatelessWidget {
  const CorrectionSentScreen({super.key, required this.jobId, required this.issueId, this.receipt});

  final String jobId;
  final String issueId;
  final ResubmissionReceipt? receipt;

  @override
  Widget build(BuildContext context) => IssueGate(
        issueKey: (jobId: jobId, issueId: issueId),
        title: 'Correction submitted',
        onBack: () => context.go(Routes.home),
        builder: _parts,
      );

  ScreenParts _parts(BuildContext context, WidgetRef ref, FieldIssue issue, IssueState state) {
    final latest = issue.latestResubmission;
    // The saved request may still be the one from before this resubmission.
    final useReceipt = receipt != null && (latest == null || latest.attemptLabel.compareTo(receipt!.attemptLabel) < 0);
    final facts = useReceipt
        ? (attempt: receipt!.attemptLabel, at: receipt!.serverReceivedAt, decision: 'pending', task: receipt!.task)
        : latest == null
            ? null
            : (attempt: latest.attemptLabel, at: latest.receivedAt, decision: latest.decision, task: latest.task);
    void openRequest() => unawaited(context.push(Routes.correction(jobId, issueId)));
    if (facts == null) return _nothingSent(issue, state, openRequest);

    final now = ref.watch(clockProvider)();
    final time = ref.watch(jobTimeProvider(jobId));
    final accepted = facts.decision == 'accepted';
    final returned = facts.decision == 'returned';
    final reviewer = receipt?.reviewerName ?? issue.reviewerName ?? issue.reviewerFirstName;
    final serials = state.view?.task(issue.taskId ?? '')?.task.isSerialScan ?? countsSerials(issue);
    return (
      content: [
        Align(
          alignment: Alignment.centerLeft,
          child: Mark(
            icon: returned ? LucideIcons.circleAlert : LucideIcons.circleCheck,
            tone: returned ? Tone.red : Tone.green,
          ),
        ),
        ScreenTitle(
          title: accepted ? 'Correction accepted' : (returned ? 'Returned again' : 'Sent for review'),
          subtitle: '${issue.targetLabel} has been ${serials ? 'added to' : 'resubmitted on'} ${issue.jobNumber}.',
        ),
        Panel(
          title: 'Submission receipt',
          children: [
            MergeSemantics(
              child: Row(
                children: [
                  Expanded(
                    child: Text(facts.task.label, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
                  ),
                  const SizedBox(width: 10),
                  Text(
                    FieldFormatters.fraction(facts.task.received, facts.task.required),
                    style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 8),
            ProgressBar(
              value: FieldFormatters.percent(facts.task.received, facts.task.required) / 100,
              semanticLabel: '${facts.task.label} received',
            ),
            const SizedBox(height: 8),
            for (final (i, row) in [
              KeyValueRow(label: 'Attempt', value: facts.attempt),
              if (facts.at != null) KeyValueRow(label: 'Uploaded at', value: momentText(facts.at!, now, time)),
              if (reviewer != null) KeyValueRow(label: 'Assigned reviewer', value: reviewer),
              KeyValueRow(
                label: 'Decision',
                value: accepted ? 'Accepted' : (returned ? 'Returned' : 'Pending'),
              ),
            ].indexed) ...[if (i > 0) const Divider(height: 1), row],
          ],
        ),
        if (accepted)
          AlertBox(
            key: const Key('sent.accepted'),
            tone: Tone.green,
            icon: LucideIcons.circleCheck,
            // Another reviewer than the assigned one may have accepted it.
            title: issue.resolvedByName == null ? 'Accepted' : 'Accepted by ${issue.resolvedByName}',
            message: '${facts.task.label} is complete.',
          )
        else if (returned)
          AlertBox(
            key: const Key('sent.returned'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            title: 'Returned again',
            message: issue.instructions ?? 'Open the correction to see what is needed.',
          )
        else
          const AlertBox(
            key: Key('sent.pending'),
            tone: Tone.green,
            icon: LucideIcons.circleCheck,
            title: 'Original attempt retained',
            message: 'Your earlier submission and the reviewer’s note remain in the history.',
          ),
      ],
      bottom: [
        if (returned)
          PrimaryButton(
            key: const Key('sent.openCorrection'),
            label: 'Open correction',
            icon: LucideIcons.fileText,
            onPressed: openRequest,
          )
        else
          PrimaryButton(
            key: const Key('sent.readiness'),
            label: 'Check job readiness',
            icon: LucideIcons.listChecks,
            onPressed: () => unawaited(context.push(Routes.beforeYouLeave(jobId))),
          ),
        if (!returned)
          LinkButton(
            key: const Key('sent.history'),
            label: 'View correction history',
            icon: LucideIcons.history,
            onPressed: openRequest,
          ),
      ],
    );
  }

  static ScreenParts _nothingSent(FieldIssue issue, IssueState state, VoidCallback openRequest) => (
        content: [
          ScreenTitle(title: issue.targetLabel, subtitle: issue.reference),
          EmptyPanel(
            key: const Key('sent.none'),
            title: state.error == null ? 'Not resubmitted yet' : 'No receipt on this device',
            message: state.error == null
                ? 'The office has no resubmission of this task.'
                : 'The receipt loads when you reconnect.',
            icon: LucideIcons.receipt,
          ),
        ],
        bottom: [
          PrimaryButton(
            key: const Key('sent.openCorrection'),
            label: 'Open correction',
            icon: LucideIcons.fileText,
            onPressed: openRequest,
          ),
        ],
      );
}
