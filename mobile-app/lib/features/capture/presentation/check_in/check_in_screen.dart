import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/capture/check_in_service.dart';
import '../../../../core/capture/location_gateway.dart';
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/job_package_repository.dart';
import '../../../../core/field/local_evidence.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/providers.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/server_clock.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/utils/field_formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../permissions/application/device_setup_service.dart';
import '../../application/capture_support.dart';
import '../../domain/arrival.dart';
import '../../domain/capture_assessment.dart';
import '../../domain/evidence_flow.dart';
import '../../domain/location_copy.dart';
import '../widgets/capture_navigation.dart';
import '../widgets/capture_widgets.dart';
import '../../../jobs/presentation/shared/job_gate.dart';
import '../widgets/position_map.dart';

const String _title = 'Site check-in';

/// M06 — Site check-in: GPS state, distance to the confirmed pin and one
/// recorded check-in per arrival. GPS runs only while a new arrival is open.
class CheckInScreen extends ConsumerStatefulWidget {
  const CheckInScreen({super.key, required this.jobId});

  final String jobId;

  @override
  ConsumerState<CheckInScreen> createState() => _CheckInScreenState();
}

class _CheckInScreenState extends ConsumerState<CheckInScreen> {
  /// The user records a further arrival on the same day.
  bool _again = false;

  /// Keeps the open arrival on screen until it has navigated on; the stored
  /// record would otherwise replace it half-way.
  bool _saving = false;

  void _back() => leaveCapture(context, Routes.job(widget.jobId));

  @override
  Widget build(BuildContext context) => SavedJobGate(
        jobId: widget.jobId,
        title: _title,
        onBack: _back,
        builder: (context, view, _) {
          final site = SiteTime(view.job.site?.timezone);
          final last = arrivalToday(view.local, site, ref.read(clockProvider)());
          final recorded = last != null && last.isAccepted && !_again && !_saving;
          return ScreenScaffold(
            header: AppHeader(
              title: _title,
              onBack: _back,
              trailing: HelpButton(
                onPressed: () => unawaited(
                  context.push(Routes.helpFor(jobId: widget.jobId, taskId: view.checkInTask?.task.taskId)),
                ),
              ),
            ),
            body: recorded
                ? _RecordedArrival(view: view, arrival: last, onAgain: () => setState(() => _again = true))
                : _NewArrival(
                    view: view,
                    refused: last != null && !last.isAccepted ? last : null,
                    saving: _saving,
                    onSaving: (value) => setState(() => _saving = value),
                  ),
          );
        },
      );
}

class _JobTitle extends StatelessWidget {
  const _JobTitle(this.view);

  final JobView view;

  @override
  Widget build(BuildContext context) => ScreenTitle(
        title: view.job.title,
        subtitle: [view.job.jobNumber, view.job.site?.address.suburbState ?? '']
            .where((s) => s.isNotEmpty)
            .join(' / '),
      );
}

/// Today's arrival is on record: what was measured, and the way on.
class _RecordedArrival extends StatelessWidget {
  const _RecordedArrival({required this.view, required this.arrival, required this.onAgain});

  final JobView view;
  final CheckInRecord arrival;
  final VoidCallback onAgain;

  @override
  Widget build(BuildContext context) {
    final row = arrival.row;
    final state = arrival.syncState;
    final distance = arrival.result?.distanceMServer ?? row.distanceM;
    final accuracy = row.accuracyM;
    final underReview = arrival.review != null || arrival.result?.status == 'review_requested';
    final jobId = view.job.jobId;
    return ScreenBody(
      content: [
        _JobTitle(view),
        Panel(
          key: const Key('checkIn.recorded'),
          children: [
            HeadingWithPill(
              title: 'Arrival recorded',
              pill: Pill(label: state.label, tone: state.tone, icon: lucideIcon(state.icon)),
            ),
            const SizedBox(height: 6),
            ...dividedRows([
              ReadingRow(label: 'Arrived', value: SiteTime(view.job.site?.timezone).dateTime(row.capturedAt, year: false)),
              ReadingRow(
                label: 'From site',
                value: distance != null
                    ? FieldFormatters.distance(distance)
                    // A position without a distance had no pin to measure from.
                    : arrival.hasFix
                        ? 'No site pin'
                        : 'No GPS',
              ),
              ReadingRow(
                label: 'GPS accuracy',
                value: accuracy == null ? 'Not available' : FieldFormatters.accuracy(accuracy),
              ),
            ]),
          ],
        ),
        if (underReview)
          const AlertBox(
            tone: Tone.yellow,
            icon: LucideIcons.shieldAlert,
            title: 'Site review requested',
            message: 'Capture is allowed. Each photo is flagged for review until the office confirms the site pin.',
          ),
        if (!state.isAcknowledged)
          const AlertBox(
            tone: Tone.blue,
            icon: LucideIcons.cloudUpload,
            message: 'Check-in saved on this device. It will sync later.',
          ),
        const AlertBox(
          tone: Tone.neutral,
          icon: LucideIcons.info,
          message: 'Departure is recorded by the server when the field work is sent to the office.',
        ),
      ],
      bottom: [
        PrimaryButton(
          key: const Key('checkIn.continue'),
          label: 'Continue to evidence',
          icon: LucideIcons.camera,
          onPressed: () {
            final next = nextCaptureLocation(view);
            if (next == null) {
              returnToChecklist(context, jobId, view.job);
            } else {
              context.pushReplacement(next);
            }
          },
        ),
        if (view.job.permissions.canCheckIn && !view.job.readOnly)
          SecondaryButton(
            key: const Key('checkIn.again'),
            label: 'Record another arrival',
            icon: LucideIcons.mapPin,
            onPressed: onAgain,
          ),
      ],
    );
  }
}

class _NewArrival extends ConsumerStatefulWidget {
  const _NewArrival({required this.view, required this.refused, required this.saving, required this.onSaving});

  final JobView view;

  /// Today's last arrival when it did not satisfy the check-in.
  final CheckInRecord? refused;
  final bool saving;
  final ValueChanged<bool> onSaving;

  @override
  ConsumerState<_NewArrival> createState() => _NewArrivalState();
}

class _NewArrivalState extends ConsumerState<_NewArrival> {
  String? _arrivalId;
  late DateTime _searchingSince = ref.read(clockProvider)();
  String? _error;

  JobView get _view => widget.view;
  String get _jobId => _view.job.jobId;

  String _arrival(SiteTime site, DateTime now) =>
      _arrivalId ??= openArrivalId(_view.local, site, now) ?? ref.read(checkInServiceProvider).newArrivalId();

  void _retryGps() {
    setState(() => _searchingSince = ref.read(clockProvider)());
    ref.invalidate(liveLocationProvider);
  }

  Future<void> _start(String arrivalId, LocationSnapshot location) async {
    if (widget.saving) return;
    _error = null;
    widget.onSaving(true);
    try {
      final record = await ref
          .read(checkInServiceProvider)
          .checkIn(package: _view.package, arrivalId: arrivalId, location: location);
      if (!mounted) return;
      _arrivalId = null;
      // The reading can expire between the last frame and the tap.
      if (!record.isAccepted) return widget.onSaving(false);
      announce(context, 'Check-in saved');
      final view = await readJobView(ref, _jobId);
      if (!mounted) return;
      final next = view == null ? null : nextCaptureLocation(view);
      if (next == null) {
        returnToChecklist(context, _jobId, _view.job);
      } else {
        context.pushReplacement(next);
      }
    } catch (_) {
      if (!mounted) return;
      _error = 'The check-in could not be saved on this device. Try again.';
      widget.onSaving(false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final job = _view.job;
    if (job.readOnly || !job.permissions.canCheckIn) {
      return ScreenBody(content: [
        _JobTitle(_view),
        const AlertBox(
          tone: Tone.neutral,
          icon: LucideIcons.lock,
          title: 'Check-in is not available',
          message: 'This job is not open for field work, or your role cannot check in. Ask your office.',
        ),
      ]);
    }

    final now = watchNow(ref);
    final site = SiteTime(job.site?.timezone);
    final live = ref.watch(liveLocationProvider);
    final snapshot = live.isLoading ? null : live.value;
    final service = ref.watch(checkInServiceProvider);
    final arrivalId = _arrival(site, now);
    final evaluation = snapshot == null ? null : service.evaluate(_view.package, snapshot);
    final reviewed = _view.local.siteReviews.any((r) => r.checkInId == arrivalId);
    final state = arrivalState(
      evaluation: evaluation,
      hasPin: job.site?.pin != null,
      searching: now.difference(_searchingSince) < gpsTimeout,
      reviewRequested: reviewed,
    );
    final online = ref.watch(onlineProvider).value ?? true;
    final refresh = ref.watch(jobRefreshProvider(_jobId)).value;
    final serverClock = ref.watch(serverClockProvider);
    final drift = clockDriftAlert(
      serverClock.driftSeconds?.toDouble(),
      _view.package.captureDefaults.clockDriftToleranceS,
      'Set the clock to automatic. The check-in time will be reviewed.',
    );
    final reading = evaluation?.reading;
    final distance = evaluation?.distanceM;
    final policy = CheckInService.policyFor(_view.package);

    return ScreenBody(
      content: [
        _JobTitle(_view),
        if (refresh != null && refresh.outcome == PackageRefresh.failed)
          OfflineNotice(updatedLabel: site.timeWithZone(_view.stored.checkedAt), error: refresh.error),
        PositionMap(
          pin: job.site?.pin,
          radiusM: policy.radiusM,
          height: 227,
          lat: reading?.lat,
          lng: reading?.lng,
          distanceM: distance,
          accuracyM: reading?.accuracyM,
        ),
        Panel(
          key: const Key('checkIn.position'),
          children: [
            HeadingWithPill(title: 'Current position', pill: StatusPill(state.pill)),
            const SizedBox(height: 6),
            ...dividedRows([
              ReadingRow(
                label: 'From site',
                value: distance == null ? '—' : FieldFormatters.distance(distance),
                tone: evaluation?.withinRadius == false ? Tone.red : null,
                icon: evaluation?.withinRadius == false ? 'alert-circle' : null,
              ),
              ReadingRow(
                label: 'GPS accuracy',
                value: switch (reading) {
                  null => '—',
                  final r => r.accuracyM == null ? 'Not known' : FieldFormatters.accuracy(r.accuracyM!),
                },
                tone: evaluation?.accuracyOk == false ? Tone.yellow : null,
                icon: evaluation?.accuracyOk == false ? 'triangle-alert' : null,
              ),
              ReadingRow(label: 'Local time', value: site.timeWithZone(serverClock.serverNow ?? now)),
              ReadingRow(
                label: 'Coordinates',
                value: reading == null ? '—' : FieldFormatters.coordinates(reading.lat, reading.lng),
              ),
            ]),
          ],
        ),
        if (_error != null)
          AlertBox(tone: Tone.red, icon: LucideIcons.circleAlert, message: _error, liveRegion: true),
        if (widget.refused != null) _RefusedArrival(widget.refused!, site),
        AlertTextBox(state.alert, key: const Key('checkIn.state'), liveRegion: true),
        if (drift != null) AlertTextBox(drift),
        if (!online)
          const AlertBox(
            tone: Tone.blue,
            icon: LucideIcons.wifiOff,
            title: "You're offline",
            message: 'The check-in is saved on this device. It will sync later.',
          ),
      ],
      bottom: [
        switch (state.step) {
          ArrivalStep.start => PrimaryButton(
              key: const Key('checkIn.start'),
              label: 'Start arrival evidence',
              icon: LucideIcons.camera,
              loading: widget.saving,
              onPressed: snapshot == null ? null : () => unawaited(_start(arrivalId, snapshot)),
            ),
          ArrivalStep.wait =>
            const PrimaryButton(key: Key('checkIn.wait'), label: 'Waiting for GPS', icon: LucideIcons.locateFixed),
          ArrivalStep.unavailable =>
            const PrimaryButton(key: Key('checkIn.blocked'), label: "Can't check in yet", icon: LucideIcons.lock),
          ArrivalStep.retry => PrimaryButton(
              key: const Key('checkIn.retry'),
              label: 'Retry GPS',
              icon: LucideIcons.locateFixed,
              onPressed: _retryGps,
            ),
          ArrivalStep.openSettings => PrimaryButton(
              key: const Key('checkIn.settings'),
              label: 'Open settings',
              icon: LucideIcons.settings,
              onPressed: () => unawaited(ref.read(devicePermissionsGatewayProvider).openSettings()),
            ),
        },
        LinkButton(
          key: const Key('checkIn.problem'),
          label: 'Location problem',
          icon: LucideIcons.locateFixed,
          onPressed: () => unawaited(context.push(Routes.locationAlert(_jobId, arrivalId))),
        ),
      ],
    );
  }
}

/// The last arrival of today was recorded but did not pass the site check.
class _RefusedArrival extends StatelessWidget {
  const _RefusedArrival(this.arrival, this.site);

  final CheckInRecord arrival;
  final SiteTime site;

  @override
  Widget build(BuildContext context) {
    final reason = switch (arrival.result?.status ?? arrival.row.deviceCode) {
      'out_of_range' || 'outOfRadius' => 'It was outside the site radius.',
      'low_accuracy' || 'lowAccuracy' || 'preciseOff' => 'The GPS accuracy was too low.',
      'stale_fix' || 'staleFix' => 'The GPS reading was out of date.',
      'mock_location' || 'mockLocation' => 'The device reported a simulated location.',
      'no_fix' || 'noFix' || 'permissionDenied' => 'There was no GPS reading.',
      // Accepted as measured but held for another reason, e.g. the assignment ended.
      _ => 'Ask your office about this arrival.',
    };
    return AlertBox(
      key: const Key('checkIn.refused'),
      tone: Tone.red,
      icon: LucideIcons.circleAlert,
      title: 'Check-in at ${site.time(arrival.row.capturedAt)} did not pass',
      message: '$reason It stays on record. Check in again, or request a site review.',
    );
  }
}
