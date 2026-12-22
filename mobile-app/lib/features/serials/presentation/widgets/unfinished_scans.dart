import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/field_providers.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../domain/serial_units.dart';

/// Label photos of [tasks] whose serial was never saved, e.g. because the app
/// was closed on M14. The user finishes or discards them.
class UnfinishedScans extends ConsumerWidget {
  const UnfinishedScans({super.key, required this.view, required this.tasks});

  final JobView view;
  final List<EquipmentTaskView> tasks;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final drafts = ref.watch(draftCapturesProvider).value ?? const [];
    final alerts = <Widget>[];
    for (final draft in drafts.where((d) => d.row.jobId == view.job.jobId)) {
      final entry = tasks.where((t) => t.task.task.taskId == draft.row.taskId).firstOrNull;
      final slot = entry?.slots.where((s) => s.slot.slotId == draft.row.slotId).firstOrNull;
      if (entry == null || slot == null) continue;
      final line = lineOf(view.package, entry.task.task, slot.slot);
      alerts.add(AlertBox(
        tone: Tone.yellow,
        icon: LucideIcons.scanLine,
        title: 'Unfinished scan',
        message: '${unitShortLabel(line, entry.task, slot.slot)} has a label photo without a saved serial.',
        action: SecondaryButton(
          label: 'Finish scan',
          onPressed: () => context.push(Routes.scanResult(view.job.jobId, draft.row.taskId, draft.id)),
        ),
      ));
    }
    if (alerts.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final (index, alert) in alerts.indexed) ...[if (index > 0) const SizedBox(height: 10), alert],
      ],
    );
  }
}
