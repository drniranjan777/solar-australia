import 'dart:async';

import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/rules/job_view.dart';
import '../../../../core/issues/issue_models.dart';
import '../../../../core/issues/report_service.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../capture/domain/evidence_flow.dart';
import '../../../jobs/presentation/shared/job_gate.dart';

/// States of M30 in which no new request may be sent, each with a way forward.
/// Null when the form can be shown.
ScreenParts? reviewBlocker(
  BuildContext context,
  JobView view,
  TaskView? task, {
  FieldIssue? issue,
  ReportRecord? report,
}) {
  final jobId = view.job.jobId;
  if (task == null) {
    return _stop(
      'unknownTask',
      LucideIcons.refreshCw,
      'This task is not on the saved checklist',
      'Open the checklist to see the current tasks of this job.',
      [_checklist(context, view)],
      tone: Tone.yellow,
    );
  }
  if (report != null) {
    return _stop(
      'reported',
      LucideIcons.shieldAlert,
      report.isRefused ? 'Your last request was not received' : 'A review was already requested',
      report.isRefused
          ? 'Open it to see why, and to send it again or set it aside.'
          : 'You already recorded a request for this task. Open it to follow it.',
      [_openHold(context, jobId, report.id)],
      tone: report.isRefused ? Tone.red : Tone.yellow,
    );
  }
  if (task.task.openIssue case final open? when open.isHold) {
    return _stop(
      'onHold',
      LucideIcons.shieldAlert,
      'This task is already under assessment',
      'The office is assessing it. Nothing more is needed now.',
      [_openHold(context, jobId, open.issueId)],
      tone: Tone.yellow,
    );
  }
  if (issue != null && !issue.canAct) return correctionGone(context, jobId, issue.issueId);
  if (!task.task.isMine && issue == null) {
    return _stop(
      'notMine',
      LucideIcons.userRound,
      'This task is not assigned to you',
      'Only the assignee can request a review. Contact the office with any questions.',
      [_contacts(context, jobId)],
    );
  }
  if (task.task.status == 'accepted' || !task.task.required) {
    return _stop(
      'notNeeded',
      LucideIcons.circleCheck,
      'No review is needed',
      task.task.required ? 'The office accepted the evidence of this task.' : 'This task is not required for the job.',
      [_checklist(context, view)],
      tone: Tone.green,
    );
  }
  return null;
}

ScreenParts cannotRaise(BuildContext context, String jobId) => _stop(
      'noPermission',
      LucideIcons.lock,
      "Your role can't request a compliance review",
      'Contact the office and tell them what is missing.',
      [_contacts(context, jobId)],
    );

ScreenParts correctionGone(BuildContext context, String jobId, String issueId) => _stop(
      'closed',
      LucideIcons.lock,
      'This correction is not waiting for you',
      'Open the request to see its current state.',
      [
        PrimaryButton(
          key: const Key('review.openRequest'),
          label: 'Open correction request',
          icon: LucideIcons.fileText,
          onPressed: () => context.pushReplacement(Routes.correction(jobId, issueId)),
        ),
      ],
    );

ScreenParts nothingToReport(BuildContext context, JobView view) => (
      content: const [
        EmptyPanel(
          key: Key('review.empty'),
          title: 'Nothing to hold for review',
          message: 'None of your time-sensitive evidence is missing on this job. Capture other items from the '
              'checklist, or contact the office.',
          icon: LucideIcons.circleCheck,
        ),
      ],
      bottom: [
        _checklist(context, view),
        SecondaryButton(
          label: 'Job contacts',
          icon: LucideIcons.phone,
          onPressed: () => unawaited(context.push(Routes.contacts(view.job.jobId))),
        ),
      ],
    );

ScreenParts _stop(
  String key,
  IconData icon,
  String title,
  String message,
  List<Widget> actions, {
  Tone tone = Tone.neutral,
}) =>
    (
      content: [AlertBox(key: Key('review.$key'), tone: tone, icon: icon, title: title, message: message)],
      bottom: actions,
    );

Widget _openHold(BuildContext context, String jobId, String id) => PrimaryButton(
      key: const Key('review.openHold'),
      label: 'View compliance review',
      icon: LucideIcons.shieldAlert,
      onPressed: () => context.pushReplacement(Routes.evidenceOnHold(jobId, id)),
    );

Widget _checklist(BuildContext context, JobView view) => PrimaryButton(
      key: const Key('review.checklist'),
      label: 'Back to checklist',
      icon: LucideIcons.listChecks,
      onPressed: () => context.pushReplacement(checklistLocation(view.job.jobId, view.job)),
    );

Widget _contacts(BuildContext context, String jobId) => PrimaryButton(
      key: const Key('review.contacts'),
      label: 'Job contacts',
      icon: LucideIcons.phone,
      onPressed: () => unawaited(context.push(Routes.contacts(jobId))),
    );
