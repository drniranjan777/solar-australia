import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/capture/location_gateway.dart';
import '../../../../core/capture/location_policy.dart';
import '../../../../core/field/models/job_package.dart';
import '../../../../core/time/server_clock.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/utils/field_formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../../core/theme/solara_tokens.dart';

/// Rebuilds every second, so the time and the age of the fix stay true.
mixin _Ticking<T extends ConsumerStatefulWidget> on ConsumerState<T> {
  late final Timer _timer = Timer.periodic(const Duration(seconds: 1), (_) => setState(() {}));

  @override
  void initState() {
    super.initState();
    _timer.isActive;
  }

  @override
  void dispose() {
    _timer.cancel();
    super.dispose();
  }
}

LocationEvaluation? _evaluate(WidgetRef ref, JobPackage package, PackageTask task) {
  final location = ref.watch(liveLocationProvider).value;
  if (location == null) return null;
  return evaluateLocation(
    location: location,
    pin: package.job.site?.pin,
    policy: task.locationPolicy,
    now: ref.watch(clockProvider)(),
  );
}

/// Live GPS state over the viewfinder. It informs; it never blocks the shutter.
class GpsPill extends ConsumerStatefulWidget {
  const GpsPill({super.key, required this.package, required this.task});

  final JobPackage package;
  final PackageTask task;

  @override
  ConsumerState<GpsPill> createState() => _GpsPillState();
}

class _GpsPillState extends ConsumerState<GpsPill> with _Ticking {
  @override
  Widget build(BuildContext context) {
    final evaluation = _evaluate(ref, widget.package, widget.task);
    final accuracy = evaluation?.accuracyM;
    final (label, tone) = switch (evaluation?.code) {
      null => ('Finding GPS', Tone.neutral),
      LocationCode.permissionDenied || LocationCode.noFix => ('No GPS', Tone.red),
      LocationCode.preciseOff => ('Precise location is off', Tone.yellow),
      LocationCode.mockLocation => ('Simulated location', Tone.red),
      LocationCode.staleFix => ('GPS stale', Tone.yellow),
      LocationCode.accuracyUnknown => ('GPS accuracy unknown', Tone.yellow),
      LocationCode.lowAccuracy => ('GPS ${FieldFormatters.accuracy(accuracy!)}', Tone.yellow),
      _ => ('GPS ${FieldFormatters.accuracy(accuracy!)}', Tone.green),
    };
    return Pill(
      label: label,
      tone: tone,
      icon: accuracy == null ? LucideIcons.locateOff : LucideIcons.locateFixed,
      elevated: true,
    );
  }
}

/// `18 m from site` and the site-local time.
class LiveDistanceRow extends ConsumerStatefulWidget {
  const LiveDistanceRow({super.key, required this.package, required this.task});

  final JobPackage package;
  final PackageTask task;

  @override
  ConsumerState<LiveDistanceRow> createState() => _LiveDistanceRowState();
}

class _LiveDistanceRowState extends ConsumerState<LiveDistanceRow> with _Ticking {
  @override
  Widget build(BuildContext context) {
    final evaluation = _evaluate(ref, widget.package, widget.task);
    final outside = evaluation?.withinRadius == false;
    final distance = evaluation?.distanceM;
    final text = distance == null && evaluation?.reading != null
        ? 'No site pin'
        : '${FieldFormatters.fromSite(distance)}${outside ? ' • outside the site area' : ''}';
    return Wrap(
      alignment: WrapAlignment.spaceBetween,
      spacing: 12,
      runSpacing: 4,
      children: [
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(LucideIcons.mapPin, size: 16, color: outside ? const Color(0xFFFFB4B7) : Colors.white),
            const SizedBox(width: 7),
            Flexible(child: Text(text, style: TextStyle(color: outside ? const Color(0xFFFFB4B7) : null))),
          ],
        ),
        Text(SiteTime(widget.package.job.site?.timezone).timeWithZone(ref.watch(clockProvider)())),
      ],
    );
  }
}
