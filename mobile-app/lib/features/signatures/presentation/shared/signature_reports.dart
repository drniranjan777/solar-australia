import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/local_evidence.dart';
import '../../../../core/issues/issue_providers.dart';
import '../../../../core/issues/report_service.dart';
import '../../../../core/sync/sync_controller.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../application/signatures_providers.dart';

/// Where the reports about a declaration stand. One the server refused can be
/// sent again or set aside.
class SignatureReports extends ConsumerWidget {
  const SignatureReports({super.key, required this.jobId, this.requestId});

  final String jobId;

  /// Null shows the unsent reports of the whole job.
  final String? requestId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final reports = ref.watch(signatureReportsProvider((jobId: jobId, requestId: requestId)));
    if (reports.isEmpty) return const SizedBox.shrink();
    return Panel(
      key: const Key('signatures.reports'),
      title: 'Your reports',
      divided: true,
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
      children: [for (final report in reports) _ReportRow(report: report)],
    );
  }
}

class _ReportRow extends ConsumerWidget {
  const _ReportRow({required this.report});

  final ReportRecord report;

  Future<void> _resend(WidgetRef ref) async {
    final sync = ref.read(syncControllerProvider.notifier);
    await ref.read(reportServiceProvider).resend(report.id);
    unawaited(sync.kick());
  }

  Future<void> _setAside(BuildContext context, WidgetRef ref) async {
    final service = ref.read(reportServiceProvider);
    final confirmed = await showConfirmDialog(
      context,
      title: 'Set this report aside?',
      message: 'The office does not have it. Contact them if the details still need to change.',
      confirmLabel: 'Set aside',
    );
    if (confirmed) await service.setAside(report.id);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = report.syncState;
    final reference = report.row.reference;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ListItemRow(
          title: report.row.targetLabel,
          subtitle: reference == null ? report.row.details : '$reference • ${report.row.details}',
          trailing: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 130),
            child: state == LocalSyncState.synced
                ? const Pill(label: 'Sent to office', tone: Tone.green, icon: LucideIcons.circleCheck)
                : Pill(label: state.label, tone: state.tone, icon: lucideIcon(state.icon)),
          ),
        ),
        if (report.isRefused) ...[
          Text(
            report.queueItem?.lastErrorMessage ?? 'The server did not accept this report.',
            style: TextStyle(fontSize: 12, color: SolaraTokens.of(context).danger),
          ),
          Wrap(
            spacing: 8,
            children: [
              LinkButton(
                key: Key('report.resend.${report.id}'),
                label: 'Send again',
                icon: LucideIcons.refreshCw,
                onPressed: () => unawaited(_resend(ref)),
              ),
              LinkButton(
                key: Key('report.setAside.${report.id}'),
                label: 'Set aside',
                onPressed: () => unawaited(_setAside(context, ref)),
              ),
            ],
          ),
        ],
      ],
    );
  }
}
