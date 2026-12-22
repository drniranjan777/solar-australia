import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/routing/routes.dart';

/// Back to whatever opened this screen; to the job when nothing did (alert or
/// restored location). Screens with an unsaved scan intercept it first.
void leaveScreen(BuildContext context, String jobId) {
  final navigator = Navigator.of(context);
  if (navigator.canPop()) {
    navigator.maybePop();
  } else {
    context.go(Routes.job(jobId));
  }
}

/// Opens the slot list of an equipment line: the one already underneath, or a
/// new one in place of the current screen. Decided before an asynchronous save
/// so that it still works when the save replaced the calling widget.
class SlotListNavigation {
  SlotListNavigation.of(BuildContext context, this._jobId, this._lineId) : _router = GoRouter.of(context);

  final GoRouter _router;
  final String _jobId;
  final String? _lineId;

  void open() {
    final lineId = _lineId;
    if (lineId == null) return _router.go(Routes.job(_jobId));
    final location = Routes.equipment(_jobId, lineId);
    final stack = _router.routerDelegate.currentConfiguration.matches;
    if (stack.length > 1 && stack[stack.length - 2].matchedLocation == location) {
      _router.pop();
    } else {
      _router.pushReplacement(location);
    }
  }
}

void showSlotList(BuildContext context, String jobId, String lineId) =>
    SlotListNavigation.of(context, jobId, lineId).open();

/// Header action opening field help for the job and task in view.
class HelpAction extends StatelessWidget {
  const HelpAction({super.key, required this.jobId, this.taskId, this.onCamera = false});

  final String jobId;
  final String? taskId;
  final bool onCamera;

  @override
  Widget build(BuildContext context) => IconButton(
        tooltip: 'Field help',
        onPressed: () => context.push(Routes.helpFor(jobId: jobId, taskId: taskId)),
        icon: Icon(
          onCamera ? LucideIcons.circleQuestionMark : LucideIcons.ellipsis,
          size: 21,
          color: onCamera ? Colors.white : null,
        ),
      );
}
