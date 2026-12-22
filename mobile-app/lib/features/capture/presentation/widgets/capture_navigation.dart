import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/models/field_job.dart';
import '../../../../core/routing/routes.dart';
import '../../domain/evidence_flow.dart';

/// Back to whatever opened the screen; a deep link falls back to [fallback].
void leaveCapture(BuildContext context, String fallback) {
  if (context.canPop()) {
    context.pop();
  } else {
    context.go(fallback);
  }
}

/// Ends the guided sequence on the checklist without stacking a second one.
void returnToChecklist(BuildContext context, String jobId, FieldJob? job) {
  final matches = GoRouter.of(context).routerDelegate.currentConfiguration.matches;
  final below = matches.length < 2 ? null : matches[matches.length - 2].matchedLocation;
  if (below == Routes.checklist(jobId)) {
    context.pop();
  } else {
    context.pushReplacement(checklistLocation(jobId, job));
  }
}

/// Header action that opens the help for this job and task (M26).
class HelpButton extends StatelessWidget {
  const HelpButton({super.key, required this.onPressed, this.onDark = false});

  final VoidCallback onPressed;
  final bool onDark;

  @override
  Widget build(BuildContext context) => IconButton(
        tooltip: 'Help',
        onPressed: onPressed,
        icon: Icon(
          onDark ? LucideIcons.circleQuestionMark : LucideIcons.ellipsis,
          size: 21,
          color: onDark ? Colors.white : null,
        ),
      );
}
