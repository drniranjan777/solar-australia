import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/models/field_feeds.dart';
import '../../../../core/network/api_error.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../jobs/application/jobs_providers.dart';
import '../../../jobs/presentation/shared/app_sheet.dart';
import '../../application/corrections_providers.dart';

/// Every attempt of a task, newest first. Earlier ones are never replaced.
Future<void> showTaskHistory(BuildContext context, {required String jobId, required String taskId}) =>
    showAppSheet<void>(
      context,
      title: 'Task history',
      children: (_) => [
        _History(jobId: jobId, taskId: taskId),
        const AlertBox(
          tone: Tone.blue,
          icon: LucideIcons.info,
          message: 'Earlier attempts and the notes of the reviewer are kept.',
        ),
      ],
    );

class _History extends ConsumerWidget {
  const _History({required this.jobId, required this.taskId});

  final String jobId;
  final String taskId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final history = ref.watch(taskHistoryProvider(taskId));
    if (history.isLoading) return const SkeletonPanel(semanticLabel: 'Loading the history');
    if (history.hasError) {
      final error = history.error;
      return FeedProblem(
        error: error is ApiError ? error : ApiError.invalidResponse(),
        failureTitle: "Couldn't load the history.",
        onRetry: () => ref.invalidate(taskHistoryProvider(taskId)),
      );
    }
    final items = history.requireValue;
    if (items.isEmpty) {
      return const EmptyPanel(title: 'No attempts yet', message: 'Submitted evidence of this task appears here.');
    }
    final time = ref.watch(jobTimeProvider(jobId));
    return Panel(
      divided: true,
      children: [
        for (final item in items)
          _AttemptRow(item: item, when: time.dateTime(item.submittedAt ?? item.receivedAt, year: false)),
      ],
    );
  }
}

class _AttemptRow extends StatelessWidget {
  const _AttemptRow({required this.item, required this.when});

  final AttemptHistoryItem item;
  final String when;

  static ({String label, Tone tone, String icon}) _state(String status) => switch (status) {
        'accepted' => (label: 'Accepted', tone: Tone.green, icon: 'circle-check'),
        'returned' => (label: 'Returned', tone: Tone.red, icon: 'alert-circle'),
        'on_hold' => (label: 'On hold', tone: Tone.yellow, icon: 'shield-alert'),
        'superseded' => (label: 'Replaced', tone: Tone.neutral, icon: 'rotate-ccw'),
        'draft' => (label: 'Not submitted', tone: Tone.neutral, icon: 'circle-dashed'),
        'conflict' => (label: 'Held for review', tone: Tone.yellow, icon: 'shield-alert'),
        _ => (label: 'In review', tone: Tone.yellow, icon: 'clock-3'),
      };

  @override
  Widget build(BuildContext context) {
    final state = _state(item.status);
    final counts = item.receivedCount == null || item.requiredCount == null
        ? null
        : '${item.receivedCount} of ${item.requiredCount} received';
    final muted = TextStyle(fontSize: 13, color: SolaraTokens.of(context).muted);
    return MergeSemantics(
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 10),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 10,
              runSpacing: 4,
              children: [
                Text('Attempt ${item.label}', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
                Pill(label: state.label, tone: state.tone, icon: lucideIcon(state.icon)),
              ],
            ),
            const SizedBox(height: 4),
            Text([when, ?item.byName].join(' • '), style: muted),
            if (counts != null || item.issueReference != null)
              Text([?counts, if (item.issueReference != null) 'For ${item.issueReference}'].join(' • '), style: muted),
          ],
        ),
      ),
    );
  }
}
