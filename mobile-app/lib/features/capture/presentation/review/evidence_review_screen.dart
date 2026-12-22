import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/capture/capture_service.dart';
import '../../../../core/database/app_database.dart' show LocalCaptureState;
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/local_evidence.dart';
import '../../../../core/field/models/job_package.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/field/rules/policies.dart';
import '../../../../core/network/json_reader.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/utils/field_formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../application/capture_support.dart';
import '../../domain/capture_assessment.dart';
import '../../domain/evidence_flow.dart';
import '../../domain/evidence_stage.dart';
import '../../domain/location_copy.dart';
import '../widgets/capture_navigation.dart';
import '../widgets/capture_widgets.dart';
import '../widgets/position_map.dart';
import 'server_photo_view.dart';

/// M08, M45, M46, M47 — the photo with its frozen location and time.
///
/// A draft asks for "Use photo" or "Retake"; a photo already in the queue or
/// on the server is shown in view mode. [captureId] may also be the id of a
/// server asset that was taken on another device.
class EvidenceReviewScreen extends ConsumerStatefulWidget {
  const EvidenceReviewScreen({super.key, required this.jobId, required this.captureId});

  final String jobId;
  final String captureId;

  @override
  ConsumerState<EvidenceReviewScreen> createState() => _EvidenceReviewScreenState();
}

class _EvidenceReviewScreenState extends ConsumerState<EvidenceReviewScreen> {
  /// Once open, the photo stays on screen while "Retake" removes it.
  bool _opened = false;

  @override
  Widget build(BuildContext context) {
    final jobId = widget.jobId, captureId = widget.captureId;
    void back() => leaveCapture(context, Routes.checklist(jobId));
    final capture = ref.watch(captureProvider(captureId));
    final job = ref.watch(jobViewProvider(jobId));
    final record = capture.value;
    final discarded = record?.row.state == LocalCaptureState.discarded;
    if (record != null && record.row.jobId == jobId && (_opened || (!discarded && !job.isLoading))) {
      _opened = true;
      // Without a stored job (assignment ended) the photo can still be used.
      return _CaptureReview(view: job.value, record: record, onBack: back);
    }
    return ScreenScaffold(
      header: AppHeader(title: 'Review photo', onBack: back),
      body: capture.isLoading || job.isLoading
          ? const ScreenBody(content: [SkeletonPanel(lines: 4, semanticLabel: 'Opening the photo')])
          : discarded
              ? const ScreenBody(content: [
                  EmptyPanel(
                    title: 'This photo was discarded',
                    message: 'It was retaken or not used. Open the checklist to see the current photo.',
                    icon: LucideIcons.imageOff,
                  ),
                ])
          : capture.hasError
              ? ScreenBody(content: [
                  AlertBox(
                    tone: Tone.red,
                    icon: LucideIcons.circleAlert,
                    title: "This photo couldn't be opened.",
                    message: 'It stays saved on this device.',
                    liveRegion: true,
                    action: SecondaryButton(
                      label: 'Try again',
                      icon: LucideIcons.refreshCw,
                      onPressed: () => ref.invalidate(captureProvider(captureId)),
                    ),
                  ),
                ])
              : ServerPhotoView(assetId: captureId, onDone: back),
    );
  }
}

class _CaptureReview extends ConsumerStatefulWidget {
  const _CaptureReview({required this.view, required this.record, required this.onBack});

  final JobView? view;
  final CaptureRecord record;
  final VoidCallback onBack;

  @override
  ConsumerState<_CaptureReview> createState() => _CaptureReviewState();
}

enum _Work { using, discarding }

class _CaptureReviewState extends ConsumerState<_CaptureReview> {
  _Work? _work;
  String? _error;

  /// Frozen when the screen opens: the buttons must not change to view mode
  /// while "Use photo" is still navigating away.
  late final bool _isDraft = widget.record.row.state == LocalCaptureState.draft;

  CaptureRecord get _record => widget.record;
  String get _jobId => _record.row.jobId;
  TaskView? get _task => widget.view?.task(_record.row.taskId);
  SlotView? get _slot => _task?.slot(_record.row.slotId);

  /// Open correction this photo answers, or may be replaced for.
  PackageIssue? get _correction => _slot == null ? null : _task?.correctionFor(_slot!.slot);

  /// A draft is not evidence yet, so it can be retaken while the camera may be
  /// open for the task. Recorded evidence follows its correction policy.
  bool get _canRetake {
    final task = _task;
    if (task == null || _slot == null) return false;
    // The office does not have a refused photo, so another may take its place.
    if (_correction != null) return true;
    if (_isDraft || _slot!.status == SlotStatus.refused) return task.block == null;
    return task.retake == RetakeDecision.allowed;
  }

  String get _retakeNote {
    final task = _task;
    if (_correction != null) return 'This photo answers ${_correction!.reference}. The earlier one is kept.';
    if (_canRetake) return 'Retake only during the current installation stage.';
    if (task == null) return 'This job is no longer assigned to you, so the photo cannot be retaken.';
    if (task.stageClosed) return '${stagePassedTitle(task.task)}. This photo cannot be retaken.';
    if (task.lockedReason != null && _isDraft) return '${task.lockedReason}. This photo cannot be retaken now.';
    return 'This photo cannot be retaken.';
  }

  void _openCamera() =>
      context.pushReplacement(Routes.camera(_jobId, _record.row.taskId, slotId: _record.row.slotId));

  Future<void> _use() async {
    if (_work != null) return;
    setState(() {
      _work = _Work.using;
      _error = null;
    });
    final replaces = _slot?.status.isCovered ?? false;
    final task = _task?.task;
    final correction = _correction;
    try {
      await ref.read(captureServiceProvider).accept(_record.id);
    } catch (_) {
      return _failed('The photo could not be added to the upload queue. It is still saved. Try again.');
    }
    if (!mounted) return;
    announce(context, 'Photo saved. It uploads in the background.');
    if (correction != null) return context.pushReplacement(Routes.resubmit(_jobId, correction.issueId));
    final fresh = await readJobView(ref, _jobId);
    if (!mounted) return;
    final next = fresh == null || task == null || replaces ? null : nextCaptureAfter(fresh, task);
    if (next == null) {
      returnToChecklist(context, _jobId, widget.view?.job);
    } else {
      context.pushReplacement(next);
    }
  }

  Future<void> _retake() async {
    if (_work != null) return;
    if (!_isDraft) return _openCamera();
    setState(() {
      _work = _Work.discarding;
      _error = null;
    });
    try {
      await ref.read(captureServiceProvider).discard(_record.id, DiscardReason.retake);
    } catch (_) {
      return _failed('The photo could not be removed. Try again.');
    }
    if (mounted) _openCamera();
  }

  void _failed(String message) {
    if (!mounted) return;
    setState(() {
      _work = null;
      _error = message;
    });
  }

  Future<void> _back() async {
    if (_work != null) return;
    if (!_isDraft) return widget.onBack();
    if (_canRetake) {
      final discard = await showConfirmDialog(
        context,
        title: 'Discard this photo?',
        message: 'The photo is deleted from this device. Only its capture time and location are recorded.',
        confirmLabel: 'Discard',
        cancelLabel: 'Keep',
        destructive: true,
      );
      if (discard && mounted) await _retake();
      return;
    }
    // It cannot be taken again, so leaving must not delete it.
    final leave = await showConfirmDialog(
      context,
      title: 'Leave without using this photo?',
      message: 'It stays on this device and is not sent until you use it.',
      confirmLabel: 'Leave',
      cancelLabel: 'Stay',
    );
    if (leave && mounted) widget.onBack();
  }

  @override
  Widget build(BuildContext context) {
    final task = _task?.task;
    final package = widget.view?.package;
    final metadata = _record.metadata;
    final policy = task?.locationPolicy;
    final assessment = assessCapture(
      metadata,
      policy: policy,
      clockDriftToleranceS: package?.captureDefaults.clockDriftToleranceS,
    );
    final pin = package?.job.site?.pin;
    final lat = _record.lat, lng = _record.lng;
    final distance = _record.distanceM;
    final accuracy = _record.accuracyM;
    final original = ref.watch(originalBytesProvider(_record.id));

    return PopScope(
      canPop: !_isDraft,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) unawaited(_back());
      },
      child: ScreenScaffold(
        header: AppHeader(
          title: reviewTitle(task),
          onBack: () => unawaited(_back()),
          trailing: HelpButton(
            onPressed: () => unawaited(context.push(Routes.helpFor(jobId: _jobId, taskId: _record.row.taskId))),
          ),
        ),
        body: ScreenBody(
          content: [
            OriginalPhoto(
              captureId: _record.id,
              height: 220,
              semanticLabel: 'Photo for ${_record.row.label}',
              overlay: const Pill(label: 'Original', tone: Tone.green, icon: LucideIcons.camera, elevated: true),
            ),
            if (original.hasError)
              AlertBox(
                tone: Tone.red,
                icon: LucideIcons.circleAlert,
                title: "This file can't be opened.",
                message: _canRetake ? "Retake if you're still at this stage." : null,
                liveRegion: true,
              ),
            HeadingWithPill(
              title: 'Capture details',
              pill: assessment.pill == null ? null : StatusPill(assessment.pill!),
            ),
            PositionMap(
              // A moved pin would draw the photo at a place it was not measured from.
              pin: metadata.optInt('sitePinVersion') == pin?.versionNo ? pin : null,
              radiusM: policy?.radiusM,
              height: 138,
              lat: lat,
              lng: lng,
              distanceM: distance,
              accuracyM: accuracy,
              subject: 'The photo was taken',
            ),
            for (final alert in assessment.alerts) AlertTextBox(alert),
            Panel(
              key: const Key('review.details'),
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 7),
              divided: true,
              children: [
                ReadingRow(
                  label: 'Distance from site',
                  value: distance == null ? 'Not available' : FieldFormatters.distance(distance),
                ),
                ReadingRow(
                  label: 'GPS accuracy',
                  value: accuracy == null ? 'Not available' : FieldFormatters.accuracy(accuracy),
                ),
                ReadingRow(
                  label: 'Time',
                  value: SiteTime(_record.row.siteTimezone).dateTime(_record.row.capturedAt, year: false),
                ),
                ReadingRow(
                  label: 'Location',
                  value: lat == null || lng == null ? 'Not available' : FieldFormatters.coordinates(lat, lng),
                ),
                if (_record.row.serverReceivedAt != null)
                  ReadingRow(
                    label: 'Uploaded',
                    value: SiteTime(_record.row.siteTimezone)
                        .dateTime(_record.row.serverReceivedAt!, year: false),
                  ),
              ],
            ),
            if (!_isDraft) _UploadState(record: _record, slot: _slot),
            if (_error != null)
              AlertBox(tone: Tone.red, icon: LucideIcons.circleAlert, message: _error, liveRegion: true),
          ],
          bottom: [
            if (_isDraft)
              ButtonPair(
                first: SecondaryButton(
                  key: const Key('review.retake'),
                  label: 'Retake',
                  icon: LucideIcons.rotateCcw,
                  loading: _work == _Work.discarding,
                  onPressed: _canRetake && _work != _Work.using ? () => unawaited(_retake()) : null,
                ),
                second: PrimaryButton(
                  key: const Key('review.use'),
                  label: 'Use photo',
                  icon: LucideIcons.check,
                  loading: _work == _Work.using,
                  onPressed: _work == _Work.discarding ? null : () => unawaited(_use()),
                ),
              )
            else if (_canRetake)
              ButtonPair(
                first: SecondaryButton(
                  key: const Key('review.retake'),
                  label: 'Retake',
                  icon: LucideIcons.rotateCcw,
                  onPressed: _openCamera,
                ),
                second: PrimaryButton(key: const Key('review.done'), label: 'Done', onPressed: widget.onBack),
              )
            else
              PrimaryButton(key: const Key('review.done'), label: 'Done', onPressed: widget.onBack),
            Text(_retakeNote, style: TextStyle(fontSize: 12, color: SolaraTokens.of(context).muted)),
          ],
        ),
      ),
    );
  }
}

/// Where a saved photo stands: the office decision once there is one, else its
/// way to the server.
class _UploadState extends StatelessWidget {
  const _UploadState({required this.record, required this.slot});

  final CaptureRecord record;
  final SlotView? slot;

  @override
  Widget build(BuildContext context) {
    final state = record.syncState;
    final decided = state.isAcknowledged && slot?.capture?.id == record.id &&
        (slot!.status == SlotStatus.accepted || slot!.status == SlotStatus.flagged || slot!.status == SlotStatus.held);
    final StatusText status;
    if (decided) {
      status = StatusText(slot!.status.label, slot!.status.tone, slot!.status.icon);
    } else if (state == LocalSyncState.uploading) {
      status = StatusText('Uploading ${(record.progress * 100).floor()}%', state.tone, state.icon);
    } else {
      status = StatusText(state.label, state.tone, state.icon);
    }
    return Panel(
      key: const Key('review.upload'),
      children: [
        HeadingWithPill(title: 'Upload', pill: StatusPill(status)),
        if (state == LocalSyncState.refused)
          Text(
            'The office has not received this photo. ${record.queueItem?.lastErrorMessage ?? ''}'.trimRight(),
            key: const Key('review.refused'),
          ),
        if (state == LocalSyncState.failed || state == LocalSyncState.queued || state == LocalSyncState.refused)
          Align(
            alignment: Alignment.centerLeft,
            child: LinkButton(
              label: 'Open sync centre',
              icon: LucideIcons.cloudUpload,
              onPressed: () => context.push(Routes.jobSync(record.row.jobId)),
            ),
          ),
      ],
    );
  }
}
