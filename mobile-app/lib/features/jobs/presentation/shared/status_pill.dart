import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/models/field_job.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/utils/formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../application/jobs_providers.dart';

/// Pill at the end of a list row. Its width is capped, so the row's text keeps
/// room at a large text size.
class RowPill extends StatelessWidget {
  const RowPill({super.key, required this.label, required this.tone, required this.icon});

  final String label;
  final Tone tone;
  final IconData icon;

  @override
  Widget build(BuildContext context) => ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 130),
        child: Pill(label: label, tone: tone, icon: icon),
      );
}

/// Status of a job as the server words it.
class JobStatusPill extends StatelessWidget {
  const JobStatusPill(this.status, {super.key});

  final StatusChip status;

  @override
  Widget build(BuildContext context) => Pill(label: status.label, tone: status.tone, icon: lucideIcon(status.icon));
}

/// "Offline" beside a job heading; counts then come from this device.
class OfflinePill extends StatelessWidget {
  const OfflinePill({super.key});

  @override
  Widget build(BuildContext context) =>
      const Pill(label: 'Offline', tone: Tone.neutral, icon: LucideIcons.wifiOff);
}

/// `2 records waiting to upload` on a job card, so progress counted by the
/// server does not look as if local work was lost. Hidden when all is sent.
class WaitingToUpload extends ConsumerWidget {
  const WaitingToUpload({super.key, required this.jobId});

  final String jobId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final waiting = ref.watch(waitingRecordsProvider(jobId));
    if (waiting == 0) return const SizedBox.shrink();
    final color = SolaraTokens.of(context).tone(Tone.yellow).foreground;
    return Row(
      children: [
        Icon(LucideIcons.clock3, size: 14, color: color),
        const SizedBox(width: 6),
        Expanded(
          child: Text(
            '${Formatters.count(waiting, 'record')} waiting to upload',
            style: TextStyle(fontSize: 12, color: color),
          ),
        ),
      ],
    );
  }
}

/// Texts and pills at both ends of a line that wrap instead of overflowing.
class SpreadRow extends StatelessWidget {
  const SpreadRow({super.key, required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) => SizedBox(
        width: double.infinity,
        child: Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 8,
          runSpacing: 6,
          children: children,
        ),
      );
}
