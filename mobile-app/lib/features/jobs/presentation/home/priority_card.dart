import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/field_providers.dart';
import '../../../../core/field/models/field_feeds.dart';
import '../../../../core/field/models/field_job.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../domain/next_step.dart';
import '../job/job_screen.dart';
import '../shared/status_pill.dart';

/// Main job of the day: the card opens the job, its button the next step.
class PriorityCard extends ConsumerWidget {
  const PriorityCard({super.key, required this.job});

  final PriorityJob job;

  /// The server's next step, unless this device already did the check-in it
  /// asks for.
  NextAction _nextAction(JobView? view) =>
      job.nextAction.type == NextActionType.checkIn && view != null && view.isCheckedIn
          ? view.nextAction
          : job.nextAction;

  ({String label, IconData icon, String location}) _next(NextAction action, JobStep? sign) => switch (action.type) {
        NextActionType.checkIn => (
            label: action.label,
            icon: LucideIcons.mapPin,
            location: Routes.checkIn(job.jobId),
          ),
        NextActionType.resubmit when action.issueId != null => (
            label: action.label,
            icon: LucideIcons.circleAlert,
            location: Routes.correction(job.jobId, action.issueId!),
          ),
        NextActionType.handoff => (
            label: 'Before you leave',
            icon: LucideIcons.clipboardCheck,
            location: Routes.beforeYouLeave(job.jobId),
          ),
        NextActionType.capture || NextActionType.resubmit => (
            label: 'Continue checklist',
            icon: LucideIcons.arrowRight,
            location: Routes.checklist(job.jobId),
          ),
        NextActionType.none when sign != null => (
            label: sign.label,
            icon: lucideIcon(sign.icon),
            location: sign.location,
          ),
        NextActionType.none => (label: 'Open job', icon: LucideIcons.arrowRight, location: Routes.job(job.jobId)),
      };

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tokens = SolaraTokens.of(context);
    final view = ref.watch(jobViewProvider(job.jobId)).value;
    final photo = view == null ? null : latestPhoto(view);
    final EvidenceProgress(:complete, :applicable) = job.progress;
    const strong = TextStyle(fontWeight: FontWeight.w700);
    final next = _next(_nextAction(view), view == null ? null : signingStep(view));
    return Panel(
      key: const Key('today.priority'),
      padding: EdgeInsets.zero,
      children: [
        Semantics(
          button: true,
          hint: 'Opens the job',
          child: InkWell(
            key: const Key('today.openJob'),
            onTap: () => context.push(Routes.job(job.jobId)),
            borderRadius: BorderRadius.circular(16),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                spacing: 8,
                children: [
                  SpreadRow(children: [
                    JobStatusPill(job.status),
                    Text(
                      job.jobNumber,
                      style: TextStyle(fontWeight: FontWeight.w700, color: tokens.tone(Tone.blue).foreground),
                    ),
                  ]),
                  if (photo != null)
                    OriginalPhoto(captureId: photo.id, semanticLabel: photo.row.label, height: 128),
                  Text(job.title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                  if (job.address.line != null)
                    Row(
                      children: [
                        Icon(LucideIcons.mapPin, size: 16, color: tokens.muted),
                        const SizedBox(width: 6),
                        Expanded(child: Text(job.address.line!, style: TextStyle(fontSize: 13, color: tokens.muted))),
                      ],
                    ),
                  if (applicable > 0) ...[
                    SpreadRow(children: [
                      const Text('Evidence groups', style: strong),
                      Text('$complete / $applicable', style: strong),
                    ]),
                    ProgressBar(
                      value: complete / applicable,
                      semanticLabel: '$complete of $applicable evidence groups complete',
                    ),
                  ],
                  WaitingToUpload(jobId: job.jobId),
                ],
              ),
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
          child: PrimaryButton(
            key: const Key('today.next'),
            label: next.label,
            icon: next.icon,
            onPressed: () => context.push(next.location),
          ),
        ),
      ],
    );
  }
}

class NoJobsToday extends StatelessWidget {
  const NoJobsToday({super.key});

  @override
  Widget build(BuildContext context) => Panel(
        key: const Key('today.empty'),
        spacing: 6,
        children: [
          Row(
            children: [
              const Mark(icon: LucideIcons.calendarClock, tone: Tone.neutral),
              const SizedBox(width: 10),
              Expanded(
                child: Semantics(
                  header: true,
                  child: const Text('No jobs today', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                ),
              ),
            ],
          ),
          Text('New assignments appear here.', style: TextStyle(fontSize: 13, color: SolaraTokens.of(context).muted)),
          LinkButton(
            key: const Key('today.upcoming'),
            label: 'View upcoming',
            icon: LucideIcons.calendarDays,
            onPressed: () => context.go(Routes.jobsTab(JobScope.upcoming.name)),
          ),
        ],
      );
}
