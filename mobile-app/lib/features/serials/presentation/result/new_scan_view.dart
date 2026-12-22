import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/capture/capture_service.dart';
import '../../../../core/capture/serial_rules.dart';
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/local_evidence.dart';
import '../../../../core/field/models/job_package.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/providers.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../application/serials_providers.dart';
import '../../domain/duplicate_finding.dart';
import '../../domain/manual_serial.dart';
import '../../domain/serial_units.dart';
import '../scan_args.dart';
import '../widgets/evidence_photo.dart';
import '../widgets/scan_details.dart';
import '../widgets/serials_navigation.dart';
import 'manual_serial_sheet.dart';

/// M14 for a draft: confirm the serial, its photo, place and time together,
/// then save or rescan.
class NewScanView extends ConsumerStatefulWidget {
  const NewScanView({
    super.key,
    required this.view,
    required this.task,
    required this.slot,
    required this.capture,
    required this.args,
  });

  final JobView view;
  final TaskView task;
  final SlotView slot;
  final CaptureRecord capture;
  final ScanResultArgs? args;

  @override
  ConsumerState<NewScanView> createState() => _NewScanViewState();
}

class _NewScanViewState extends ConsumerState<NewScanView> {
  ManualSerial? _typed;
  bool _working = false;
  bool _failed = false;

  String get _jobId => widget.view.job.jobId;
  String get _taskId => widget.task.task.taskId;
  String get _slotId => widget.slot.slot.slotId;
  EquipmentLine? get _line => lineOf(widget.view.package, widget.task.task, widget.slot.slot);

  String? get _value {
    final raw = _typed?.value ?? widget.args?.code?.value;
    return raw == null ? null : normaliseSerial(raw);
  }

  /// What was typed differs from what the scanner read, or nothing was read.
  bool get _isManual => _typed != null && normaliseSerial(widget.args?.code?.value ?? '') != _value;

  /// Removes the draft, then moves on. The router is taken first: this view
  /// goes away together with the draft.
  Future<void> _discard(DiscardReason reason, void Function(GoRouter router) then) async {
    if (_working) return;
    final router = GoRouter.of(context);
    setState(() => _working = true);
    await ref.read(captureServiceProvider).discard(widget.capture.id, reason);
    then(router);
  }

  Future<void> _askToLeave() async {
    if (_working) return;
    final discard = await showConfirmDialog(
      context,
      title: 'Discard this photo?',
      message: 'The serial has not been saved.',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep',
      destructive: true,
    );
    if (!discard || !mounted) return;
    await _discard(
      DiscardReason.other,
      (router) => router.canPop() ? router.pop() : router.go(Routes.job(_jobId)),
    );
  }

  Future<void> _type() async {
    final typed = await showManualSerialSheet(context, initial: _typed, scanned: _value);
    if (typed != null && mounted) setState(() => _typed = typed);
  }

  Future<void> _save(String value) async {
    if (_working) return;
    final navigation = SlotListNavigation.of(context, _jobId, _line?.equipmentLineId);
    final messenger = ScaffoldMessenger.maybeOf(context);
    final router = GoRouter.of(context);
    final correction = widget.task.correctionFor(widget.slot.slot);
    final unit = unitLabel(_line, widget.task, widget.slot.slot);
    setState(() {
      _working = true;
      _failed = false;
    });
    try {
      await ref.read(captureServiceProvider).saveSerial(
            target: CaptureTarget(package: widget.view.package, task: widget.task.task, slot: widget.slot.slot),
            captureId: widget.capture.id,
            value: value,
            code: widget.args?.code,
            correctionReason: _isManual ? _typed!.reason.wire : null,
            note: _isManual ? _typed!.note.trim() : null,
          );
    } on Exception {
      if (mounted) {
        setState(() {
          _working = false;
          _failed = true;
        });
      }
      return;
    }
    // Saving turns the draft into a record, which already replaced this view.
    messenger?.showSnackBar(SnackBar(content: Text('$unit saved. It is waiting to upload.')));
    if (correction != null) {
      unawaited(router.pushReplacement(Routes.resubmit(_jobId, correction.issueId)));
    } else {
      navigation.open();
    }
  }

  void _openDuplicate(DuplicateFinding finding) {
    final location = Routes.duplicate(_jobId, _taskId, widget.capture.id);
    if (finding.scope.blocksSaving) {
      // A blocked scan has nothing left to do here.
      context.pushReplacement(location, extra: DuplicateArgs(finding: finding));
    } else {
      context.push(location, extra: DuplicateArgs(finding: finding, openedFromResult: true));
    }
  }

  @override
  Widget build(BuildContext context) {
    final line = _line;
    final value = _value;
    final canType = ref.watch(canTypeSerialProvider);
    final online = ref.watch(onlineProvider).value ?? true;
    final answer = value == null
        ? null
        : ref.watch(serverDuplicateProvider((taskId: _taskId, slotId: _slotId, value: value))).value;
    final duplicate = value == null
        ? null
        : localDuplicate(widget.view, task: widget.task.task, slot: widget.slot.slot, value: value) ??
            (answer != null && answer.duplicate ? DuplicateFinding.fromCheck(value, answer) : null);
    final blocked = duplicate?.scope.blocksSaving ?? false;
    final mismatch = value != null && serialFormatCheck(value, line?.serialPattern) == SerialFormatCheck.mismatch;

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _askToLeave();
      },
      child: ScreenScaffold(
        header: AppHeader(
          title: 'Scan result',
          onBack: _askToLeave,
          trailing: HelpAction(jobId: _jobId, taskId: _taskId),
        ),
        body: ScreenBody(
          content: [
            EvidencePhoto(captureId: widget.capture.id, semanticLabel: 'Photo of the label you scanned', height: 167),
            if (value != null)
              SerialHeading(value: value, pill: _pill(blocked: blocked, mismatch: mismatch))
            else
              AlertBox(
                tone: Tone.yellow,
                icon: LucideIcons.triangleAlert,
                title: 'This scan has no serial yet',
                message: canType ? 'Type the serial from the label, or rescan it.' : 'Rescan the label to read its serial.',
              ),
            Text([unitLabel(line, widget.task, widget.slot.slot), ?line?.title].join(' / ')),
            if (mismatch && !blocked)
              const AlertBox(
                tone: Tone.yellow,
                icon: LucideIcons.triangleAlert,
                title: 'Check format',
                message: 'This serial looks different from the usual format. Compare it with the label. You can still save it.',
              ),
            if (duplicate != null && !blocked)
              const AlertBox(
                tone: Tone.yellow,
                icon: LucideIcons.shieldAlert,
                title: 'Already registered on another record',
                message: 'You can save it. Your reviewer will check it before it counts.',
              ),
            if (_failed)
              const AlertBox(
                tone: Tone.red,
                icon: LucideIcons.circleAlert,
                title: 'The serial could not be saved',
                message: 'The photo is still on this device. Try again.',
                liveRegion: true,
              ),
            CaptureMap(view: widget.view, task: widget.task, capture: widget.capture),
            Panel(divided: true, children: captureRows(widget.view, widget.capture)),
            if (value != null && !online)
              Text(
                'Offline: checked against this job only. Other jobs are checked when the scan uploads.',
                style: TextStyle(fontSize: 12, color: SolaraTokens.of(context).muted),
              ),
          ],
          bottom: [
            ButtonPair(
              first: SecondaryButton(
                label: 'Rescan',
                icon: LucideIcons.scanLine,
                onPressed: _working
                    ? null
                    : () => _discard(
                          DiscardReason.rescan,
                          (router) => router.pushReplacement(Routes.scan(_jobId, _taskId, slotId: _slotId)),
                        ),
              ),
              second: PrimaryButton(
                label: 'Save serial',
                icon: LucideIcons.check,
                loading: _working,
                onPressed: value == null || blocked ? null : () => _save(value),
              ),
            ),
            if (duplicate != null)
              LinkButton(
                label: 'See duplicate warning',
                onPressed: _working ? null : () => _openDuplicate(duplicate),
              ),
            if (canType)
              LinkButton(
                label: value == null ? 'Type the serial' : 'Correct manually',
                icon: LucideIcons.keyboard,
                onPressed: _working ? null : _type,
              ),
          ],
        ),
      ),
    );
  }

  Pill _pill({required bool blocked, required bool mismatch}) {
    if (blocked) return const Pill(label: 'Duplicate', tone: Tone.red, icon: LucideIcons.circleAlert);
    if (mismatch) return const Pill(label: 'Check format', tone: Tone.yellow, icon: LucideIcons.triangleAlert);
    if (_isManual) return const Pill(label: 'Typed', tone: Tone.yellow, icon: LucideIcons.keyboard);
    return const Pill(label: 'Read', tone: Tone.green, icon: LucideIcons.circleCheck);
  }
}
