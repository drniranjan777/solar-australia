import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/field/field_providers.dart';
import 'corrections_providers.dart';

/// A returned task whose new evidence the server has, but which is not
/// resubmitted yet.
typedef ReadyCorrection = ({String issueId, String label});

final readyCorrectionsProvider = Provider.autoDispose.family<List<ReadyCorrection>, String>((ref, jobId) {
  final view = ref.watch(jobViewProvider(jobId)).value;
  if (view == null) return const [];
  return [
    for (final task in view.tasks)
      if (task.task.isMine)
        if (task.task.openIssue case final issue? when issue.isCorrection)
          if (ref.watch(correctionAnswersProvider((jobId: jobId, issueId: issue.issueId))) case final answers?
              when answers.canResubmit && answers.open.any((slot) => slot.takenAfterRequest))
            (issueId: issue.issueId, label: task.task.label),
  ];
});
