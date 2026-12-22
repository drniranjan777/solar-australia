import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/local_evidence.dart';
import '../../../../core/field/models/job_package.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/platform/external_apps.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../application/jobs_providers.dart';
import '../../domain/checklist_rows.dart';
import '../../domain/job_text.dart';
import '../../domain/next_step.dart';
import '../checklist/task_details_sheet.dart';
import '../shared/app_sheet.dart';
import '../shared/job_gate.dart';
import '../shared/status_pill.dart';

/// M04 — Job details. Also shows finished jobs (M43), read only.
class JobScreen extends StatelessWidget {
  const JobScreen({super.key, required this.jobId});

  final String jobId;

  @override
  Widget build(BuildContext context) => JobGate(
        jobId: jobId,
        titleOf: (_) => 'Job details',
        builder: _content,
        unavailable: const [
          PrimaryButton(label: 'Open checklist', icon: LucideIcons.listChecks),
          LinkButton(label: 'Check in at site', icon: LucideIcons.mapPin),
        ],
      );

  ScreenParts _content(BuildContext context, WidgetRef ref, JobView view, List<Widget> notices) {
    final job = view.job;
    final site = job.site;
    final numberPill = Pill(label: job.jobNumber, tone: Tone.green, icon: LucideIcons.briefcase);
    final photo = latestPhoto(view);
    final accessNote = site?.accessNote?.trim() ?? '';
    final kind = ChecklistKind.forRoles(job.myRoles);
    final visit = job.visit;
    if (isLockedRecord(job)) return _locked(ref, view, notices);
    return (
      content: [
        ...notices,
        ...jobStateAlerts(view),
        if (photo != null)
          OriginalPhoto(captureId: photo.id, semanticLabel: photo.row.label, height: 175, overlay: numberPill),
        SpreadRow(children: [
          if (photo == null) numberPill,
          JobStatusPill(job.fieldStatus),
          if (ref.watch(jobOfflineProvider(jobId))) const OfflinePill(),
        ]),
        ScreenTitle(title: job.title, subtitle: site?.address.full ?? site?.address.line),
        ButtonPair(
          first: SecondaryButton(
            key: const Key('job.directions'),
            label: 'Directions',
            icon: LucideIcons.navigation,
            onPressed: site == null ? null : () => _openMap(context, ref, view),
          ),
          second: SecondaryButton(
            key: const Key('job.contact'),
            label: 'Contact',
            icon: LucideIcons.phone,
            onPressed: () => context.push(Routes.contacts(jobId)),
          ),
        ),
        Panel(
          title: 'Installation',
          divided: true,
          children: [
            KeyValueRow(label: 'Type', value: job.jobTypeLabel),
            KeyValueRow(label: 'Capacity', value: capacityText(job.system) ?? 'Not recorded'),
            if (visit != null)
              KeyValueRow(
                label: 'Visit',
                value: ref.watch(jobTimeProvider(jobId)).dateTime(visit.startsAt, year: false),
              ),
            KeyValueRow(label: 'Installer', value: installerNames(job.team) ?? 'Not assigned'),
            if (job.customerName != null) KeyValueRow(label: 'Customer', value: job.customerName!),
          ],
        ),
        if (accessNote.isNotEmpty)
          AlertBox(tone: Tone.blue, icon: LucideIcons.info, title: 'Access note', message: accessNote),
      ],
      bottom: [
        if (isDesignerOnly(view))
          PrimaryButton(
            key: const Key('job.designReview'),
            label: 'Open designer review',
            icon: LucideIcons.draftingCompass,
            onPressed: () => context.push(Routes.designReview(jobId)),
          )
        else ...[
          PrimaryButton(
            key: const Key('job.checklist'),
            label: 'Open checklist',
            icon: LucideIcons.listChecks,
            onPressed: () => context.push(Routes.checklist(jobId, view: kind.view)),
          ),
          for (final (key, step) in [('job.next', officeStep(view)), ('job.sign', signingStep(view))])
            if (step != null)
              SecondaryButton(
                key: Key(key),
                label: step.label,
                icon: lucideIcon(step.icon),
                onPressed: () => context.push(step.location),
              ),
        ],
        if (!isDesignerOnly(view) && canCheckIn(view))
          LinkButton(
            key: const Key('job.checkIn'),
            label: 'Check in at site',
            icon: LucideIcons.mapPin,
            onPressed: () => context.push(Routes.checkIn(jobId)),
          ),
      ],
    );
  }

  /// M43: what was built and how much evidence it has. Customer details,
  /// contacts and directions end with the work.
  ScreenParts _locked(WidgetRef ref, JobView view, List<Widget> notices) {
    final job = view.job;
    final photo = latestPhoto(view);
    final groups = orderedGroups(view);
    final installed = installationDateText(job);
    return (
      content: [
        ...notices,
        ...jobStateAlerts(view),
        if (photo != null) OriginalPhoto(captureId: photo.id, semanticLabel: photo.row.label, height: 175),
        SpreadRow(children: [
          Pill(label: job.jobNumber, tone: Tone.green, icon: LucideIcons.briefcase),
          JobStatusPill(job.fieldStatus),
          if (ref.watch(jobOfflineProvider(jobId))) const OfflinePill(),
        ]),
        ScreenTitle(title: job.title, subtitle: job.site?.address.line),
        Panel(
          title: 'Installation',
          divided: true,
          children: [
            KeyValueRow(label: 'Type', value: job.jobTypeLabel),
            KeyValueRow(label: 'Capacity', value: capacityText(job.system) ?? 'Not recorded'),
            KeyValueRow(label: 'Installation date', value: installed ?? 'Not recorded'),
          ],
        ),
        if (groups.isNotEmpty)
          Panel(
            key: const Key('job.lockedChecklist'),
            title: 'Checklist',
            divided: true,
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
            children: [
              for (final group in groups) TaskStatusRow(label: group.label, status: _closedStatus(group)),
            ],
          ),
      ],
      bottom: const [],
    );
  }

  /// On a closed job nothing can be unlocked any more, so the count is shown.
  static RowStatus _closedStatus(ChecklistGroup group) => group.state == RequirementState.locked
      ? RowStatus.of(
          state: RequirementState.notStarted,
          synced: group.synced,
          covered: group.covered,
          required: group.required,
        )
      : RowStatus.ofGroup(group);

  Future<void> _openMap(BuildContext context, WidgetRef ref, JobView view) async {
    final site = view.job.site!;
    final pin = site.pin;
    final address = site.address.full ?? site.address.line ?? view.job.title;
    final opened =
        pin != null && await ref.read(externalAppsProvider).openMap(lat: pin.lat, lng: pin.lng, label: address);
    if (opened || !context.mounted) return;
    await showAppSheet<void>(
      context,
      title: 'Directions',
      children: (_) => [
        Text(
          pin == null
              ? "The office hasn't confirmed a site pin for this job. Use the address instead."
              : 'No maps app could be opened on this device. Use the address instead.',
        ),
        Panel(children: [Text(address, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700))]),
      ],
    );
  }
}

/// Newest site photo of the job on this device. Selfies and label frames are
/// not used as a cover.
CaptureRecord? latestPhoto(JobView view) => view.local.captures
    .where((c) => c.row.kind == 'photo' && c.hasOriginal && c.syncState != LocalSyncState.draft)
    .lastOrNull;
