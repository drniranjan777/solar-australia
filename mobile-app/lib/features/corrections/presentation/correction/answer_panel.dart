import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/local_evidence.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/sync/sync_controller.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/utils/field_formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../jobs/domain/job_text.dart';
import '../../domain/correction_answers.dart';
import '../../domain/correction_copy.dart';

/// What answers one returned item (M16), with the state on its way to the
/// office and, for an item the office did not get, the ways forward.
class AnswerPanel extends ConsumerWidget {
  const AnswerPanel({
    super.key,
    required this.jobId,
    required this.answer,
    required this.time,
    required this.now,
    required this.online,
    this.recapture,
    this.scans = false,
  });

  final String jobId;
  final SlotAnswer answer;
  final SiteTime time;
  final DateTime now;
  final bool online;

  /// Camera or scanner for this item, when new evidence is allowed.
  final String? recapture;
  final bool scans;

  PillText get _pill {
    final local = answer.syncState;
    if (local != null && answer.state != AnswerState.missing) return (label: local.label, tone: local.tone, icon: local.icon);
    return answer.state == AnswerState.ready
        ? (label: 'Synced', tone: Tone.green, icon: 'circle-check')
        : (label: 'Missing', tone: Tone.red, icon: 'alert-circle');
  }

  String get _uploaded => switch (answer.state) {
        AnswerState.ready => answer.receivedAt == null ? 'Received' : momentText(answer.receivedAt!, now, time),
        AnswerState.refused => 'Not received',
        _ => 'Waiting',
      };

  /// Frozen at the capture. A missing fix is stated, never filled in.
  String? get _gps {
    final capture = answer.capture;
    if (capture == null) return null;
    if (capture.lat == null) return 'No GPS';
    final accuracy = capture.accuracyM;
    final distance = capture.distanceM;
    return [
      distance == null ? siteDistanceText(null, hasFix: true) : FieldFormatters.distance(distance),
      accuracy == null ? 'accuracy not known' : FieldFormatters.accuracy(accuracy),
    ].join(' • ');
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final pill = _pill;
    final serial = answer.serialValue;
    final capture = answer.capture;
    final gps = _gps;
    final rows = [
      if (serial != null) KeyValueRow(label: 'Unit', value: answer.label),
      if (answer.capturedAt != null) KeyValueRow(label: 'Captured', value: momentText(answer.capturedAt!, now, time)),
      KeyValueRow(label: 'Uploaded', value: _uploaded),
      if (gps != null) KeyValueRow(label: 'GPS', value: gps),
      if (answer.isTyped) const KeyValueRow(label: 'Entry', value: 'Typed, with label photo'),
      const KeyValueRow(label: 'Previous version', value: 'Preserved'),
    ];
    return Panel(
      key: Key('answer.${answer.slot.slotId}'),
      children: [
        SizedBox(
          width: double.infinity,
          child: Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 10,
            runSpacing: 8,
            children: [
              serial != null ? SerialText(serial) : Text(answer.label, style: Theme.of(context).textTheme.titleMedium),
              Pill(label: pill.label, tone: pill.tone, icon: lucideIcon(pill.icon)),
            ],
          ),
        ),
        if (serial == null && capture != null && capture.hasOriginal) ...[
          const SizedBox(height: 12),
          OriginalPhoto(captureId: capture.id, semanticLabel: '${answer.label}, saved photo', height: 150),
        ],
        const SizedBox(height: 6),
        if (answer.state == AnswerState.missing)
          const Text('Nothing is recorded for this item since it was sent back.')
        else
          for (final (i, row) in rows.indexed) ...[if (i > 0) const Divider(height: 1), row],
        if (answer.state == AnswerState.refused) ...[
          const SizedBox(height: 12),
          _refusal(),
          for (final action in _waysForward(context, ref)) ...[const SizedBox(height: 10), action],
        ],
      ],
    );
  }

  Widget _refusal() {
    final duplicate = answer.syncState == LocalSyncState.duplicate;
    final reason = answer.isBlocked ? null : (answer.capture?.queueItem ?? answer.serial?.queueItem)?.lastErrorMessage;
    return AlertBox(
      tone: Tone.red,
      icon: LucideIcons.circleAlert,
      title: duplicate ? 'This serial is already recorded' : 'The office has not received this item',
      message: duplicate
          ? 'It does not count for this unit. Check the label, or contact your office.'
          : [?reason, 'It stays saved on this device.'].join(' '),
    );
  }

  List<Widget> _waysForward(BuildContext context, WidgetRef ref) {
    final item = answer.refusedItemId;
    final canResend = item != null &&
        answer.syncState == LocalSyncState.refused &&
        !lostOriginalCodes.contains(answer.capture?.queueItem?.lastErrorCode);
    return [
      if (canResend)
        SecondaryButton(
          key: Key('answer.resend.${answer.slot.slotId}'),
          label: online ? 'Send again' : 'Waiting for connection',
          icon: LucideIcons.refreshCw,
          loading: ref.watch(syncControllerProvider).running,
          onPressed: online ? () => unawaited(ref.read(syncControllerProvider.notifier).resendHeld(item)) : null,
        ),
      if (recapture case final location?)
        SecondaryButton(
          key: Key('answer.again.${answer.slot.slotId}'),
          label: scans ? 'Scan again' : 'Capture again',
          icon: scans ? LucideIcons.scanBarcode : LucideIcons.camera,
          onPressed: () => context.pushReplacement(location),
        ),
      LinkButton(
        key: Key('answer.contacts.${answer.slot.slotId}'),
        label: 'Job contacts',
        icon: LucideIcons.phone,
        onPressed: () => unawaited(context.push(Routes.contacts(jobId))),
      ),
    ];
  }
}
