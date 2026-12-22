import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/routing/routes.dart';

/// Overflow action of every header: field help (M26) with the job and task in view.
class HelpButton extends StatelessWidget {
  const HelpButton({super.key, this.jobId, this.taskId});

  final String? jobId;
  final String? taskId;

  @override
  Widget build(BuildContext context) => IconButton(
        key: const Key('header.help'),
        tooltip: 'Field help',
        onPressed: () => context.push(Routes.helpFor(jobId: jobId, taskId: taskId)),
        icon: const Icon(LucideIcons.ellipsis, size: 21),
      );
}

/// Back to the previous screen, or to [fallback] when the app opened here.
void goBack(BuildContext context, {String fallback = Routes.home}) =>
    context.canPop() ? context.pop() : context.go(fallback);
