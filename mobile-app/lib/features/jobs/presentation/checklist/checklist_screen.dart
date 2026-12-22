import 'package:material_ui/material_ui.dart';

import '../../../../core/field/rules/job_view.dart';
import '../../domain/checklist_rows.dart';
import '../shared/job_gate.dart';
import 'electrical_view.dart';
import 'installer_view.dart';
import 'technician_view.dart';

/// The job checklist: M05, or M34 and M36 for technicians and electricians.
class ChecklistScreen extends StatelessWidget {
  const ChecklistScreen({super.key, required this.jobId, this.kind});

  final String jobId;

  /// Null follows the user's roles on the job.
  final ChecklistKind? kind;

  ChecklistKind _kindOf(JobView? view) =>
      kind ?? (view == null ? ChecklistKind.installer : ChecklistKind.forRoles(view.job.myRoles));

  @override
  Widget build(BuildContext context) => JobGate(
        jobId: jobId,
        titleOf: (view) => switch (_kindOf(view)) {
          ChecklistKind.installer => 'Job checklist',
          ChecklistKind.technician => 'Technician tasks',
          ChecklistKind.electrician => 'Electrical checks',
        },
        builder: (context, ref, view, notices) => switch (_kindOf(view)) {
          ChecklistKind.installer => installerChecklist(context, ref, view, notices),
          ChecklistKind.technician => technicianChecklist(context, view, notices),
          ChecklistKind.electrician => electricalChecklist(context, ref, view, notices),
        },
      );
}
