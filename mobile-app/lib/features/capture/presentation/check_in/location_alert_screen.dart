import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/capture/check_in_service.dart';
import '../../../../core/capture/location_gateway.dart';
import '../../../../core/capture/location_policy.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/providers.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/server_clock.dart';
import '../../../../core/utils/field_formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../permissions/application/device_setup_service.dart';
import '../../application/capture_support.dart';
import '../../domain/location_copy.dart';
import '../widgets/capture_navigation.dart';
import '../widgets/capture_widgets.dart';
import '../../../jobs/presentation/shared/job_gate.dart';
import '../widgets/position_map.dart';
import 'site_review_sheet.dart';

const String _title = 'Location alert';

/// M09 — why the position is not acceptable, and what to do about it. Opened
/// for one arrival from the check-in, or from a camera screen with [taskId],
/// whose own limits then apply.
class LocationAlertScreen extends StatelessWidget {
  const LocationAlertScreen({super.key, required this.jobId, required this.arrivalId, this.taskId});

  final String jobId;
  final String arrivalId;
  final String? taskId;

  @override
  Widget build(BuildContext context) {
    void back() => leaveCapture(context, Routes.checkIn(jobId));
    return SavedJobGate(
      jobId: jobId,
      title: _title,
      onBack: back,
      builder: (context, view, _) => _LocationAlert(view: view, arrivalId: arrivalId, taskId: taskId, onBack: back),
    );
  }
}

class _LocationAlert extends ConsumerStatefulWidget {
  const _LocationAlert({required this.view, required this.arrivalId, required this.taskId, required this.onBack});

  final JobView view;
  final String arrivalId;
  final String? taskId;
  final VoidCallback onBack;

  @override
  ConsumerState<_LocationAlert> createState() => _LocationAlertState();
}

class _LocationAlertState extends ConsumerState<_LocationAlert> {
  /// Start of the running "Retry GPS", else null.
  DateTime? _retrySince;

  JobView get _view => widget.view;

  void _retry() {
    setState(() => _retrySince = ref.read(clockProvider)());
    ref.invalidate(liveLocationProvider);
  }

  /// A retry ends with a fresh reading, a permission answer or the timeout.
  void _finishRetry(LocationEvaluation? evaluation, DateTime now) {
    final since = _retrySince;
    if (since == null) return;
    final code = evaluation?.code;
    final settled = code != null && code != LocationCode.noFix && code != LocationCode.staleFix;
    if (!settled && now.difference(since) < gpsTimeout) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || _retrySince == null) return;
      setState(() => _retrySince = null);
      if (code == LocationCode.ok) {
        widget.onBack();
      } else {
        announce(context, evaluation == null ? 'No GPS reading' : locationAlert(evaluation).title);
      }
    });
  }

  Future<void> _requestReview(LocationSnapshot location) async {
    final sent = await showSiteReviewSheet(
      context,
      package: _view.package,
      arrivalId: widget.arrivalId,
      location: location,
    );
    if (!sent || !mounted) return;
    final online = ref.read(onlineProvider).value ?? true;
    showAppSnackBar(
      context,
      online ? 'Site review requested.' : 'Request saved. It will send when you reconnect.',
    );
    widget.onBack();
  }

  @override
  Widget build(BuildContext context) {
    final now = watchNow(ref);
    final live = ref.watch(liveLocationProvider);
    final snapshot = live.isLoading ? null : live.value;
    final job = _view.job;
    final pin = job.site?.pin;
    final task = widget.taskId == null ? null : _view.task(widget.taskId!)?.task;
    final policy = task?.locationPolicy ?? CheckInService.policyFor(_view.package);
    final evaluation =
        snapshot == null ? null : evaluateLocation(location: snapshot, pin: pin, policy: policy, now: now);
    _finishRetry(evaluation, now);

    final retrying = _retrySince != null;
    final code = evaluation?.code;
    final reading = evaluation?.reading;
    final reviewed = _view.local.siteReviews.any((r) => r.checkInId == widget.arrivalId);
    final noAccess = code == LocationCode.permissionDenied || code == LocationCode.preciseOff;
    final canRequest = pin != null && !reviewed && code != null && code != LocationCode.ok && code != LocationCode.mockLocation;
    final stale = evaluation?.fixAge != null && evaluation!.fixAge!.inMilliseconds > policy.maxFixAgeS * 1000;

    return ScreenScaffold(
      header: AppHeader(
        title: _title,
        onBack: widget.onBack,
        trailing: HelpButton(
          onPressed: () => unawaited(
            context.push(Routes.helpFor(jobId: job.jobId, taskId: widget.taskId ?? _view.checkInTask?.task.taskId)),
          ),
        ),
      ),
      body: ScreenBody(
        content: [
          PositionMap(
            pin: pin,
            radiusM: policy.radiusM,
            height: 205,
            lat: reading?.lat,
            lng: reading?.lng,
            distanceM: evaluation?.distanceM,
            accuracyM: reading?.accuracyM,
          ),
          if (retrying || evaluation == null)
            const AlertBox(
              key: Key('alert.searching'),
              tone: Tone.blue,
              icon: LucideIcons.loader,
              title: 'Getting a new reading…',
              message: 'Stay outdoors with a clear view of the sky.',
              liveRegion: true,
            )
          else
            AlertTextBox(locationAlert(evaluation), key: const Key('alert.reason'), liveRegion: true),
          if (reviewed)
            const AlertBox(
              key: Key('alert.reviewed'),
              tone: Tone.yellow,
              icon: LucideIcons.shieldAlert,
              title: 'Site review requested',
              message: 'Capture is allowed. Each photo is flagged for review until the office confirms the site pin.',
            ),
          Panel(
            children: [
              const HeadingWithPill(title: 'GPS reading'),
              const SizedBox(height: 6),
              ...dividedRows([
                ReadingRow(
                  label: 'Reported accuracy',
                  value: switch (reading?.accuracyM) {
                    null => 'Not available',
                    final metres => FieldFormatters.accuracy(metres),
                  },
                  tone: evaluation?.accuracyOk == false ? Tone.red : null,
                  icon: evaluation?.accuracyOk == false ? 'alert-circle' : null,
                ),
                ReadingRow(
                  label: 'Fix age',
                  value: evaluation?.fixAge == null ? 'Not available' : FieldFormatters.fixAge(evaluation!.fixAge!),
                  tone: stale ? Tone.yellow : null,
                  icon: stale ? 'clock-3' : null,
                ),
                ReadingRow(
                  label: 'Precise location',
                  value: switch (snapshot?.access) {
                    null => 'Checking…',
                    LocationAccess.granted => 'On',
                    LocationAccess.preciseOff => 'Approximate only',
                    LocationAccess.denied || LocationAccess.serviceOff => 'Required',
                  },
                  tone: noAccess ? Tone.red : null,
                  icon: noAccess ? 'alert-circle' : null,
                ),
              ]),
            ],
          ),
          Text(
            'Check the address and enable precise location. Wait for a new reading. '
            'Report an incorrect site pin to your administrator.',
            style: TextStyle(fontSize: 13, color: SolaraTokens.of(context).muted),
          ),
          if (code == LocationCode.mockLocation)
            Text(
              "A site review can't replace a simulated location.",
              style: TextStyle(fontSize: 13, color: SolaraTokens.of(context).muted),
            ),
        ],
        bottom: [
          if (noAccess && !retrying)
            PrimaryButton(
              key: const Key('alert.settings'),
              label: 'Open settings',
              icon: LucideIcons.settings,
              onPressed: () => unawaited(ref.read(devicePermissionsGatewayProvider).openSettings()),
            )
          else
            PrimaryButton(
              key: const Key('alert.retry'),
              label: 'Retry GPS',
              icon: LucideIcons.locateFixed,
              loading: retrying,
              onPressed: _retry,
            ),
          if (canRequest && job.permissions.canRaiseIssue)
            SecondaryButton(
              key: const Key('alert.review'),
              label: 'Request site review',
              icon: LucideIcons.flag,
              onPressed: retrying ? null : () => unawaited(_requestReview(snapshot!)),
            ),
        ],
      ),
    );
  }
}
