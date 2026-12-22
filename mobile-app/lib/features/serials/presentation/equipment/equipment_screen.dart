import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/field_providers.dart';
import '../../../../core/field/models/job_package.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../jobs/presentation/shared/job_gate.dart';
import '../widgets/serials_navigation.dart';
import 'inverter_evidence_view.dart';
import 'serial_slots_view.dart';

/// Evidence of one equipment line: M50 for an inverter, M10 for the numbered
/// serials of batteries and panels.
class EquipmentScreen extends ConsumerWidget {
  const EquipmentScreen({super.key, required this.jobId, required this.lineId});

  final String jobId;
  final String lineId;

  @override
  Widget build(BuildContext context, WidgetRef ref) => SavedJobGate(
        jobId: jobId,
        title: 'Equipment',
        onBack: () => leaveScreen(context, jobId),
        builder: (context, view, notice) {
          final equipment = view.equipment().where((e) => e.line.equipmentLineId == lineId).firstOrNull;
          if (equipment == null) {
            return ScreenScaffold(
              header: AppHeader(title: 'Equipment', onBack: () => leaveScreen(context, jobId)),
              body: ScreenBody(
                content: const [
                  EmptyPanel(title: 'Equipment not found', message: 'This equipment is no longer part of the job.'),
                ],
                bottom: [SecondaryButton(label: 'Back to job', onPressed: () => context.go(Routes.job(jobId)))],
              ),
            );
          }
          Future<void> refresh() => ref.refresh(jobRefreshProvider(jobId).future);
          return equipment.line.category == EquipmentCategory.inverter
              ? InverterEvidenceView(view: view, equipment: equipment, notice: notice, onRefresh: refresh)
              : SerialSlotsView(view: view, equipment: equipment, notice: notice, onRefresh: refresh);
        },
      );
}
