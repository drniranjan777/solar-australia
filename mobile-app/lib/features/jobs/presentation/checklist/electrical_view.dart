import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/documents/document_models.dart';
import '../../../../core/documents/document_providers.dart';
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/local_evidence.dart';
import '../../../../core/field/models/job_package.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/signing/signing_models.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../handoff/application/handoff_screen_providers.dart';
import '../../application/jobs_providers.dart';
import '../../domain/certificate.dart';
import '../../domain/checklist_rows.dart';
import '../../domain/next_step.dart';
import '../job/job_screen.dart';
import '../shared/job_gate.dart';
import 'document_status_sheet.dart';
import 'member_row.dart';
import 'task_details_sheet.dart';

/// M36 — Electrical checks: the electrician's records and the external
/// certificate, in words rather than counts.
ScreenParts electricalChecklist(BuildContext context, WidgetRef ref, JobView view, List<Widget> notices) {
  final jobId = view.job.jobId;
  final rows = electricalRows(view);
  final photo = latestPhoto(view);
  final certificate = rows.where((t) => isCertificate(t) && t.state != RequirementState.notRequired).firstOrNull;
  final certificateDone = certificate?.state == RequirementState.complete;
  // The package knows only the task; the file and the office's reason come
  // from the document list, saved for offline use.
  final record = certificate == null
      ? null
      : certificateOnRecord(ref.watch(jobDocumentsProvider(jobId)).value?.data ?? const []);
  if (certificate != null) _followRefresh(context, ref, jobId);
  final certificateBlocked = !certificateDone && record?.displayState == 'blocked';
  final certificateReturned = certificate?.state == RequirementState.attention || certificateBlocked;
  // Newest first; one on its way counts before what followed or preceded it.
  final own = certificate == null
      ? const <DocumentRecord>[]
      : (ref.watch(localDocumentsProvider(jobId)).value ?? const [])
          .where((d) => d.row.taskId == certificate.task.taskId && d.syncState != LocalSyncState.draft);
  final sent = own.where((d) => d.syncState.isWaiting).firstOrNull ?? own.firstOrNull;
  // One that is on its way or with the office is looked at, not sent twice.
  final onItsWay = sent?.syncState.isWaiting ?? false;
  final withOffice = const {'pending', 'scanning', 'reviewed'}.contains(record?.displayState);
  final inHand = onItsWay ||
      !certificateReturned &&
          (withOffice ||
              certificate?.state == RequirementState.inProgress ||
              (sent != null && sent.syncState != LocalSyncState.refused));
  final canUpload = certificate != null &&
      certificate.task.isMine &&
      !certificateDone &&
      !inHand &&
      !isLockedRecord(view.job) &&
      ref.watch(canUploadDocumentsProvider);
  void upload() => context.push(Routes.uploadDocument(jobId, certificate!.task.taskId));
  void openCertificate() {
    if (record != null && !onItsWay) {
      unawaited(showDocumentStatus(
        context,
        title: certificate!.task.label,
        document: record,
        time: ref.read(jobTimeProvider(jobId)),
      ));
    } else if (canUpload) {
      upload();
    } else if (sent != null && inHand) {
      context.push(Routes.submissionReceipt(jobId, sent.id));
    } else {
      showTaskDetails(context, view, certificate!);
    }
  }

  final declaration = view.package.signatures
      .where((s) => s.isMine && SignerRole.parse(s.signerRole) == SignerRole.electrician)
      .firstOrNull;
  final next = rows.where((t) => t.canCapture && t.nextEmptySlot != null).firstOrNull;
  final route = next == null ? null : captureRoute(view, next);
  final checksIn = !view.isCheckedIn && canCheckIn(view);
  final step = officeStep(view);
  final resolve = step == null
      ? null
      : PrimaryButton(
          key: const Key('checklist.next'),
          label: step.label,
          icon: lucideIcon(step.icon),
          onPressed: () => context.push(step.location),
        );
  final hasNext = checksIn || route != null || resolve != null;
  final uploadLabel = certificateReturned ? 'Upload new version' : 'Add certificate';
  return (
    content: [
      ...notices,
      ...jobStateAlerts(view),
      MemberRow(view: view, role: 'Electrician'),
      if (photo != null) OriginalPhoto(captureId: photo.id, semanticLabel: photo.row.label, height: 154),
      if (rows.isEmpty)
        const Panel(
          key: Key('electrical.none'),
          children: [Text('No electrical tasks are assigned to you on this job.')],
        )
      else
        Panel(
          title: 'Electrical records',
          divided: true,
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
          children: [
            for (final task in rows)
              TaskStatusRow(
                key: Key('electrical.${task.task.code}'),
                label: task.task.label,
                status: !isCertificate(task)
                    ? _recordStatus(task)
                    : identical(task, certificate) && onItsWay && !certificateDone
                        ? const RowStatus(tone: Tone.yellow, icon: 'clock-3', state: 'Waiting to upload')
                    : identical(task, certificate) && (certificateBlocked || withOffice && !certificateReturned && !certificateDone)
                        ? documentStatus(record!)
                        : certificateStatus(task),
                words: true,
                onTap: () => isCertificate(task)
                    ? identical(task, certificate)
                        ? openCertificate()
                        : showTaskDetails(context, view, task)
                    : openTask(context, view, task),
              ),
          ],
        ),
      if (certificate != null && certificateDone)
        AlertBox(
          key: const Key('electrical.certificate'),
          tone: Tone.green,
          icon: LucideIcons.circleCheck,
          title: 'Certificate reviewed',
          message: record?.displayState == 'reviewed'
              ? 'The office accepted ${documentName(record!)}.'
              : 'The office accepted the certificate.',
        )
      else if (certificate != null)
        AlertBox(
          key: const Key('electrical.certificate'),
          tone: certificateReturned && !inHand ? Tone.red : Tone.yellow,
          icon: certificateReturned && !inHand ? LucideIcons.circleAlert : LucideIcons.clock3,
          title: inHand || !certificateReturned
              ? 'External certification'
              : certificateBlocked
                  ? 'File rejected'
                  : 'Certificate returned',
          message: certificateReturned && !inHand
              ? certificateBlocked
                  ? '${documentName(record!)} failed the safety check. Upload the file again from its source.'
                  : returnedCertificateText(record, _instructions(view, certificate))
              : onItsWay
                  ? 'The record is saved on this device and uploads when you are connected. This app cannot authorise '
                      'connection or issue a certificate.'
                  : inHand
                      ? 'The office reviews the uploaded record. This app cannot authorise connection or issue a '
                          'certificate.'
                      : 'Upload the issued record when available. This app cannot authorise connection or issue a '
                          'certificate.',
        ),
    ],
    bottom: [
      if (checksIn)
        PrimaryButton(
          key: const Key('checklist.next'),
          label: 'Check in on site',
          icon: LucideIcons.mapPin,
          onPressed: () => context.push(Routes.checkIn(jobId)),
        )
      else if (next != null && route != null)
        PrimaryButton(
          key: const Key('checklist.next'),
          label: 'Capture ${next.task.label}',
          icon: next.task.isSerialScan ? LucideIcons.scanBarcode : LucideIcons.camera,
          onPressed: () => context.push(route),
        )
      else
        ?resolve,
      if (canUpload)
        hasNext
            ? SecondaryButton(
                key: const Key('electrical.upload'),
                label: uploadLabel,
                icon: LucideIcons.fileUp,
                onPressed: upload,
              )
            : PrimaryButton(
                key: const Key('electrical.upload'),
                label: uploadLabel,
                icon: LucideIcons.fileUp,
                onPressed: upload,
              ),
      if (declaration != null)
        SecondaryButton(
          key: const Key('electrical.declaration'),
          label: SignatureStatus.parse(declaration.status) == SignatureStatus.signed
              ? 'View electrical declaration'
              : 'Electrical declaration',
          icon: LucideIcons.signature,
          onPressed: () => context.push(declarationLocation(jobId, declaration)),
        )
      else
        LinkButton(
          key: const Key('checklist.signatures'),
          label: 'View all signatures',
          icon: LucideIcons.signature,
          onPressed: () => context.push(Routes.signatures(jobId)),
        ),
      LinkButton(
        label: 'Job details',
        onPressed: () => context.canPop() ? context.pop() : context.go(Routes.job(jobId)),
      ),
    ],
  );
}

/// Pull to refresh and a returning connection load the documents again too.
void _followRefresh(BuildContext context, WidgetRef ref, String jobId) {
  void reload() => scheduleMicrotask(() {
        if (context.mounted) ref.invalidate(jobDocumentsProvider(jobId));
      });
  ref
    ..listen(jobRefreshProvider(jobId), (previous, next) {
      if (previous?.hasValue == true && next.isLoading) reload();
    })
    ..listen(isOnlineProvider, (previous, online) {
      if (online && previous == false) reload();
    });
}

/// What the reviewer wrote on the open correction of a task.
String? _instructions(JobView view, TaskView task) {
  final issue = task.task.openIssue;
  return issue == null
      ? null
      : view.package.myIssues.where((i) => i.issueId == issue.issueId).firstOrNull?.instructions;
}

/// A record nobody started is red here: the electrician owns only a few.
RowStatus _recordStatus(TaskView task) => RowStatus.of(
      state: task.state,
      synced: task.synced,
      covered: task.covered,
      required: task.required,
      held: task.held,
      refused: task.refused,
      strict: task.state == RequirementState.notStarted,
      lockedReason: task.lockedReason,
      notRequiredReason: task.task.notRequiredReason,
    );
