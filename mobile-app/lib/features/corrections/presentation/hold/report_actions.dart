import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/database/app_database.dart' show LocalReportKind;
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/issues/issue_providers.dart';
import '../../../../core/issues/report_service.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/sync/sync_controller.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../capture/domain/evidence_flow.dart';
import '../../../jobs/application/jobs_providers.dart';

/// Sends what waits and reloads the job around a report.
Future<void> syncReport(WidgetRef ref, String jobId) async {
  await ref.read(syncControllerProvider.notifier).kick(ignoreBackoff: true);
  if (!ref.context.mounted) return;
  ref.invalidate(jobRefreshProvider(jobId));
  await ref.read(jobRefreshProvider(jobId).future);
}

/// Buttons of M48 for a report of this device. A refused one can be sent
/// again, set aside, or left to the review that already covers it.
List<Widget> reportActions(
  BuildContext context,
  WidgetRef ref, {
  required String jobId,
  required ReportRecord report,
  required JobView? view,
  required String? existingHoldId,
}) {
  if (report.isAcknowledged || report.syncState.isWaiting) return const [ReturnToJobsButton()];
  if (report.queueItem == null) {
    final again = _again(jobId, report);
    return [
      if (again != null)
        PrimaryButton(
          key: const Key('hold.again'),
          label: 'Request a review again',
          icon: LucideIcons.shieldAlert,
          onPressed: () => context.pushReplacement(again),
        ),
      ReturnToJobsButton(primary: again == null),
    ];
  }
  final setAside = SecondaryButton(
    key: const Key('hold.setAside'),
    label: 'Set aside',
    icon: LucideIcons.archive,
    onPressed: () => unawaited(_setAside(context, ref, report)),
  );
  if (report.originalArrived) {
    return [
      PrimaryButton(
        key: const Key('hold.checklist'),
        label: 'Back to checklist',
        icon: LucideIcons.listChecks,
        onPressed: () => context.pushReplacement(checklistLocation(jobId, view?.job)),
      ),
      setAside,
    ];
  }
  if (report.coveredByExistingHold) {
    return [
      if (existingHoldId != null)
        PrimaryButton(
          key: const Key('hold.openExisting'),
          label: 'Open ${report.row.reference ?? 'the review'}',
          icon: LucideIcons.shieldAlert,
          onPressed: () => context.pushReplacement(Routes.evidenceOnHold(jobId, existingHoldId)),
        )
      else
        PrimaryButton(
          key: const Key('hold.contacts'),
          label: 'Job contacts',
          icon: LucideIcons.phone,
          onPressed: () => unawaited(context.push(Routes.contacts(jobId))),
        ),
      setAside,
    ];
  }
  final online = ref.watch(isOnlineProvider);
  return [
    PrimaryButton(
      key: const Key('hold.resend'),
      label: online ? 'Send again' : 'Waiting for connection',
      icon: online ? LucideIcons.refreshCw : LucideIcons.wifiOff,
      loading: ref.watch(syncControllerProvider).running,
      onPressed: online ? () => unawaited(_resend(ref, report)) : null,
    ),
    setAside,
    const ReturnToJobsButton(primary: false),
  ];
}

/// M30 for the same task or correction; none for a declaration, which is
/// reported from its own screen.
String? _again(String jobId, ReportRecord report) {
  final row = report.row;
  if (row.kind == LocalReportKind.signatureIssue || row.taskId == null) return null;
  return Routes.complianceReview(jobId, taskId: row.taskId, issueId: row.issueId, reason: row.reasonCode);
}

Future<void> _resend(WidgetRef ref, ReportRecord report) async {
  final sync = ref.read(syncControllerProvider.notifier);
  await ref.read(reportServiceProvider).resend(report.id);
  await sync.kick();
}

Future<void> _setAside(BuildContext context, WidgetRef ref, ReportRecord report) async {
  final reports = ref.read(reportServiceProvider);
  final confirmed = await showConfirmDialog(
    context,
    title: 'Set this request aside?',
    message: 'It leaves the upload queue and the office does not receive it. Your text stays on this device.',
    confirmLabel: 'Set aside',
    cancelLabel: 'Keep it',
  );
  if (!confirmed) return;
  await reports.setAside(report.id);
  if (context.mounted) announce(context, 'Request set aside');
}

/// `Return to assigned jobs` (M22).
class ReturnToJobsButton extends StatelessWidget {
  const ReturnToJobsButton({super.key, this.primary = true});

  final bool primary;

  @override
  Widget build(BuildContext context) {
    void open() => context.go(Routes.jobs);
    const label = 'Return to assigned jobs';
    return primary
        ? PrimaryButton(key: const Key('hold.jobs'), label: label, icon: LucideIcons.briefcase, onPressed: open)
        : LinkButton(key: const Key('hold.jobs'), label: label, icon: LucideIcons.briefcase, onPressed: open);
  }
}
