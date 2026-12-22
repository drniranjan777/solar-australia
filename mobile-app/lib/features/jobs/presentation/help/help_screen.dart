import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/field_providers.dart';
import '../../../../core/field/local_evidence.dart';
import '../../../../core/field/models/field_feeds.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/utils/field_formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../corrections/domain/hold_copy.dart';
import '../../application/jobs_providers.dart';
import '../../domain/checklist_rows.dart';
import '../shared/app_sheet.dart';
import '../shared/help_button.dart';

/// M26 — Field help, opened with the job the user was looking at.
class HelpScreen extends ConsumerWidget {
  const HelpScreen({super.key, this.jobId, this.taskId});

  final String? jobId;
  final String? taskId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final id = jobId;
    final view = id == null ? null : ref.watch(jobViewProvider(id)).value;
    final online = ref.watch(isOnlineProvider);
    return ScreenScaffold(
      header: AppHeader(title: 'Field help', onBack: () => goBack(context)),
      body: ScreenBody(
        content: [
          const ScreenTitle(title: 'Get help on site', subtitle: 'Choose the issue you are experiencing.'),
          Panel(
            title: 'Troubleshooting',
            divided: true,
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
            children: [
              ListItemRow(
                key: const Key('help.gps'),
                leading: const Mark(icon: LucideIcons.locateFixed),
                title: 'Unreliable GPS',
                subtitle: 'Check permissions and accuracy',
                onTap: () => _gpsHelp(context, view),
              ),
              ListItemRow(
                key: const Key('help.network'),
                leading: const Mark(icon: LucideIcons.wifiOff),
                title: 'Network unavailable',
                subtitle: 'Find saved evidence',
                onTap: () => online ? context.go(Routes.sync) : context.push(Routes.offline),
              ),
              ListItemRow(
                key: const Key('help.duplicate'),
                leading: const Mark(icon: LucideIcons.scanBarcode),
                title: 'Serial already scanned',
                subtitle: 'Inspect the original record',
                onTap: () => _duplicateHelp(context, view),
              ),
              ListItemRow(
                key: const Key('help.stage'),
                leading: const Mark(icon: LucideIcons.shieldAlert),
                title: 'Missing stage evidence',
                subtitle: 'Request compliance review',
                onTap: () => _reportStage(context, view),
              ),
            ],
          ),
          const AlertBox(
            tone: Tone.yellow,
            icon: LucideIcons.clock3,
            title: 'Keep the original record',
            message: 'Never recreate an earlier installation stage. Contact your reviewer if an original is '
                'unavailable.',
          ),
        ],
        bottom: [
          if (view == null || !isLockedRecord(view.job))
            SecondaryButton(
              key: const Key('help.contacts'),
              label: 'Job contacts',
              icon: LucideIcons.phone,
              onPressed: () => _openContacts(context),
            ),
        ],
      ),
    );
  }

  Future<void> _gpsHelp(BuildContext context, JobView? view) {
    final limits = view?.package.captureDefaults.location;
    return showAppSheet<void>(
      context,
      title: 'Unreliable GPS',
      children: (sheetContext) => [
        if (limits != null)
          AlertBox(
            tone: Tone.blue,
            icon: LucideIcons.info,
            message: 'This job needs an accuracy of ${FieldFormatters.accuracy(limits.accuracyLimitM)} or better, '
                'within ${FieldFormatters.distance(limits.radiusM)} of the site pin.',
          ),
        const Panel(
          spacing: 8,
          children: [
            Text('Stand in the open, away from metal roofs and walls, and wait for the accuracy to improve.'),
            Text('Turn on Precise location for Solara Field and check that location is on for the phone.'),
            Text('A photo taken without a GPS fix is saved with "No GPS". Its location is never filled in later.'),
          ],
        ),
        PrimaryButton(
          label: 'Check permissions',
          icon: LucideIcons.locateFixed,
          onPressed: () {
            Navigator.of(sheetContext).pop();
            context.push(Routes.permissionsFromProfile);
          },
        ),
        if (view != null && canCheckIn(view))
          SecondaryButton(
            label: 'Open check-in',
            icon: LucideIcons.mapPin,
            onPressed: () {
              Navigator.of(sheetContext).pop();
              context.push(Routes.checkIn(view.job.jobId));
            },
          ),
      ],
    );
  }

  Future<void> _duplicateHelp(BuildContext context, JobView? view) async {
    final duplicate = view?.local.serials.where((s) => s.syncState == LocalSyncState.duplicate).lastOrNull;
    if (view != null && duplicate != null) {
      final row = duplicate.row;
      return context.push<void>(Routes.duplicate(view.job.jobId, row.taskId, row.sourceCaptureId));
    }
    return showAppSheet<void>(
      context,
      title: 'Serial already scanned',
      children: (_) => [
        AlertBox(
          tone: Tone.blue,
          icon: LucideIcons.info,
          message: view == null
              ? 'Open the job and its serial list. A duplicate is marked there with the record it matches.'
              : 'No duplicate serial is recorded for ${view.job.jobNumber} on this device.',
        ),
        const Panel(
          spacing: 8,
          children: [
            Text('Each serial can be recorded once. Check that you scanned the label of the right unit.'),
            Text('If the number belongs to this unit, keep the photo and contact your office.'),
          ],
        ),
      ],
    );
  }

  /// M30, for the task in view when it can be reported. The form asks for the
  /// task otherwise.
  Future<void> _reportStage(BuildContext context, JobView? view) async {
    final id = await _job(context);
    if (id == null || !context.mounted) return;
    final known = view != null && reportableTasks(view).any((t) => t.task.taskId == taskId);
    await context.push<void>(Routes.complianceReview(id, taskId: known ? taskId : null));
  }

  /// The job in view; without one the user picks it first.
  Future<String?> _job(BuildContext context) async =>
      jobId ??
      await showModalBottomSheet<String>(
        context: context,
        isScrollControlled: true,
        useSafeArea: true,
        builder: (_) => const _ChooseJobSheet(),
      );

  Future<void> _openContacts(BuildContext context) async {
    final chosen = await _job(context);
    if (chosen != null && context.mounted) await context.push<void>(Routes.contacts(chosen));
  }
}

class _ChooseJobSheet extends ConsumerWidget {
  const _ChooseJobSheet();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final feed = ref.watch(jobsFeedProvider(JobScope.today)).value;
    final jobs = feed?.data?.items;
    return SheetBody(
      title: 'Choose a job first',
      children: [
        if (jobs == null && feed?.error != null)
          FeedProblem(
            error: feed!.error!,
            failureTitle: "Couldn't load your jobs.",
            onRetry: () => ref.invalidate(jobsFeedProvider(JobScope.today)),
          )
        else if (jobs == null)
          const SkeletonPanel(semanticLabel: 'Loading your jobs')
        else if (jobs.isEmpty)
          const EmptyPanel(
            title: 'No jobs today',
            message: 'Open a job from Upcoming or Completed first.',
            icon: LucideIcons.calendarClock,
          )
        else
          Panel(
            divided: true,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            children: [
              for (final job in jobs)
                ListItemRow(
                  title: job.jobNumber,
                  subtitle: job.address.line ?? job.name,
                  onTap: () => Navigator.of(context).pop(job.jobId),
                ),
            ],
          ),
      ],
    );
  }
}
