import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/field_providers.dart';
import '../../../../core/field/job_package_repository.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/network/api_error.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/widgets/widgets.dart';
import 'help_button.dart';

/// Scrolling content and the actions at the bottom of a screen.
typedef ScreenParts = ({List<Widget> content, List<Widget> bottom});

/// Frame of the job screens (M04, M05, M34, M36): downloads the job, shows the
/// saved copy meanwhile, and covers the states without a usable copy.
class JobGate extends ConsumerWidget {
  const JobGate({
    super.key,
    required this.jobId,
    required this.titleOf,
    required this.builder,
    this.unavailable = const [],
  });

  final String jobId;

  /// Header title; the job is null until it is known.
  final String Function(JobView? view) titleOf;

  /// [builder] places the notices first in its content.
  final ScreenParts Function(BuildContext context, WidgetRef ref, JobView view, List<Widget> notices) builder;

  /// Disabled actions shown while the job is not on this device.
  final List<Widget> unavailable;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final refresh = ref.watch(jobRefreshProvider(jobId));
    final result = refresh.isLoading ? null : refresh.value;
    final job = ref.watch(jobViewProvider(jobId)).value;
    final parts = job == null || result?.outcome == PackageRefresh.removed
        ? _withoutJob(context, ref, jobId, unavailable: unavailable)
        : builder(context, ref, job, [
            if (job.stored.isStale && !refresh.isLoading && !(result?.isReady ?? false))
              AlertBox(
                key: const Key('job.outdated'),
                tone: Tone.yellow,
                icon: LucideIcons.refreshCw,
                message: 'This job was updated. Download the latest version before capturing more evidence.',
                action: _reloadLink(ref, jobId, 'Download', LucideIcons.download),
              )
            else if (result?.outcome == PackageRefresh.failed)
              _savedCopyNotice(job, result!),
          ]);
    return ScreenScaffold(
      header: AppHeader(title: titleOf(job), onBack: () => goBack(context), trailing: HelpButton(jobId: jobId)),
      body: ScreenBody(
        onRefresh: () async {
          ref.invalidate(jobRefreshProvider(jobId));
          await ref.read(jobRefreshProvider(jobId).future);
        },
        content: parts.content,
        bottom: parts.bottom,
      ),
    );
  }
}

/// For screens with a layout of their own (check-in, camera, scanner, serials):
/// builds them from the saved job and refreshes it in the background. Without a
/// copy it shows the same states as [JobGate].
class SavedJobGate extends ConsumerWidget {
  const SavedJobGate({super.key, required this.jobId, required this.title, required this.onBack, required this.builder});

  final String jobId;

  /// Header while there is no job to show.
  final String title;
  final VoidCallback onBack;

  /// [notice] says that the saved copy could not be refreshed, else null.
  final Widget Function(BuildContext context, JobView view, Widget? notice) builder;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final refresh = ref.watch(jobRefreshProvider(jobId));
    final view = ref.watch(jobViewProvider(jobId)).value;
    final result = refresh.value;
    if (view != null) {
      return builder(context, view, result == null || result.isReady ? null : _savedCopyNotice(view, result));
    }
    final parts = _withoutJob(context, ref, jobId);
    return ScreenScaffold(
      header: AppHeader(title: title, onBack: onBack),
      body: ScreenBody(content: parts.content, bottom: parts.bottom),
    );
  }
}

Widget _savedCopyNotice(JobView view, PackageRefreshResult result) => OfflineNotice(
      updatedLabel: SiteTime(view.job.site?.timezone).timeWithZone(view.stored.checkedAt),
      error: result.error,
    );

Widget _reloadLink(WidgetRef ref, String jobId, String label, IconData icon) => Align(
      alignment: Alignment.centerLeft,
      child: LinkButton(label: label, icon: icon, onPressed: () => ref.invalidate(jobRefreshProvider(jobId))),
    );

/// Loading, no longer assigned, never downloaded, or failed.
ScreenParts _withoutJob(BuildContext context, WidgetRef ref, String jobId, {List<Widget> unavailable = const []}) {
  final stored = ref.watch(jobViewProvider(jobId));
  final refresh = ref.watch(jobRefreshProvider(jobId));
  final result = refresh.isLoading ? null : refresh.value;
  if (result?.outcome == PackageRefresh.removed) {
    return (
      content: const [
        AlertBox(
          key: Key('job.removed'),
          tone: Tone.yellow,
          icon: LucideIcons.userX,
          title: "You're no longer assigned to this job",
          message: 'Evidence you already captured stays on this device until it uploads for review.',
          liveRegion: true,
        ),
      ],
      bottom: [
        PrimaryButton(label: 'Back to jobs', icon: LucideIcons.briefcase, onPressed: () => context.go(Routes.jobs)),
      ],
    );
  }
  if (stored.hasError) {
    return (
      content: [
        AlertBox(
          tone: Tone.red,
          icon: LucideIcons.circleAlert,
          title: "Couldn't open this job.",
          message: 'The saved copy could not be read. Evidence you already captured stays on this device.',
          liveRegion: true,
          action: Align(
            alignment: Alignment.centerLeft,
            child: LinkButton(
              label: 'Retry',
              icon: LucideIcons.refreshCw,
              onPressed: () => ref
                ..invalidate(storedPackageProvider(jobId))
                ..invalidate(jobRefreshProvider(jobId)),
            ),
          ),
        ),
      ],
      bottom: unavailable,
    );
  }
  if (stored.isLoading || result == null || result.isReady) {
    return (content: const [SkeletonPanel(lines: 4, semanticLabel: 'Loading the job')], bottom: const []);
  }
  if (result.outcome == PackageRefresh.offline) {
    return (
      content: [
        AlertBox(
          key: const Key('job.notSaved'),
          tone: Tone.yellow,
          icon: LucideIcons.cloudOff,
          message: "This job isn't available offline. Connect to download it.",
          action: _reloadLink(ref, jobId, 'Retry', LucideIcons.refreshCw),
        ),
      ],
      bottom: unavailable,
    );
  }
  return (
    content: [
      FeedProblem(
        error: result.error ?? ApiError.invalidResponse(),
        failureTitle: "Couldn't load this job.",
        onRetry: () => ref.invalidate(jobRefreshProvider(jobId)),
      ),
    ],
    bottom: unavailable,
  );
}

/// States that stop field work: a locked record or a hold on the whole job.
List<Widget> jobStateAlerts(JobView view) {
  final job = view.job;
  if (const {'approved', 'exported'}.contains(job.status)) {
    return const [
      AlertBox(
        key: Key('job.locked'),
        tone: Tone.neutral,
        icon: LucideIcons.lock,
        title: 'Locked record',
        message: 'Contact the office to request an amendment.',
      ),
    ];
  }
  if (job.status == 'cancelled') {
    return const [
      AlertBox(
        key: Key('job.cancelled'),
        tone: Tone.neutral,
        icon: LucideIcons.lock,
        title: 'Cancelled job',
        message: 'This job does not accept new evidence. Contact the office with any questions.',
      ),
    ];
  }
  if (job.status != 'on_hold') return const [];
  final hold = view.package.myIssues.where((i) => i.kind == 'hold').firstOrNull;
  return [
    AlertBox(
      key: const Key('job.onHold'),
      tone: Tone.yellow,
      icon: LucideIcons.shieldAlert,
      title: 'On hold',
      message: hold?.instructions ?? 'The office placed this job on hold. Contact the office for the reason.',
    ),
  ];
}
