import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/field_providers.dart';
import '../../../../core/issues/issue_models.dart';
import '../../../../core/issues/issue_providers.dart';
import '../../../../core/network/api_error.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../jobs/application/jobs_providers.dart';
import '../../../jobs/presentation/shared/help_button.dart';
import '../../application/corrections_providers.dart';

typedef ScreenParts = ({List<Widget> content, List<Widget> bottom});

/// Reloads a request together with the job it belongs to.
Future<void> refreshIssue(WidgetRef ref, IssueKey key) async {
  ref
    ..invalidate(issueProvider(key.issueId))
    ..invalidate(jobRefreshProvider(key.jobId));
  await ref.read(jobRefreshProvider(key.jobId).future);
}

/// Frame of the correction screens: loads the request, shows the saved copy
/// meanwhile and covers the states without one.
class IssueGate extends ConsumerWidget {
  const IssueGate({
    super.key,
    required this.issueKey,
    required this.title,
    required this.onBack,
    required this.builder,
  });

  final IssueKey issueKey;
  final String title;
  final VoidCallback onBack;
  final ScreenParts Function(BuildContext context, WidgetRef ref, FieldIssue issue, IssueState state) builder;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(issueStateProvider(issueKey));
    // Keeps the checklist around the request current.
    ref
      ..watch(jobRefreshProvider(issueKey.jobId))
      ..watch(resubmissionSettlementProvider(issueKey.issueId));
    final issue = state.issue;
    final error = state.error;

    final ScreenParts parts;
    if (isIssueGone(error)) {
      parts = (
        content: const [
          AlertBox(
            key: Key('issue.gone'),
            tone: Tone.yellow,
            icon: LucideIcons.userX,
            title: "You're no longer assigned to this job",
            message: 'This request is not available to you. Evidence you already captured stays on this device.',
            liveRegion: true,
          ),
        ],
        bottom: [
          PrimaryButton(label: 'Back to jobs', icon: LucideIcons.briefcase, onPressed: () => context.go(Routes.jobs)),
        ],
      );
    } else if (issue != null) {
      final built = builder(context, ref, issue, state);
      parts = (
        content: [
          if (error != null)
            state.fetchedAt == null
                ? const AlertBox(
                    key: Key('issue.fromJob'),
                    tone: Tone.yellow,
                    icon: LucideIcons.wifiOff,
                    title: 'Offline',
                    message: 'Shown from the saved job. The rest loads when you reconnect.',
                  )
                : OfflineNotice(
                    key: const Key('issue.saved'),
                    updatedLabel: ref.watch(jobTimeProvider(issueKey.jobId)).timeWithZone(state.fetchedAt!),
                    error: error,
                  ),
          ...built.content,
        ],
        bottom: built.bottom,
      );
    } else if (error == null) {
      parts = (content: const [SkeletonPanel(lines: 4, semanticLabel: 'Loading the request')], bottom: const []);
    } else {
      parts = (
        content: [
          FeedProblem(
            error: error,
            failureTitle: "Couldn't load this request.",
            onRetry: () => unawaited(refreshIssue(ref, issueKey)),
          ),
        ],
        bottom: const [],
      );
    }
    return ScreenScaffold(
      header: AppHeader(
        title: title,
        onBack: onBack,
        trailing: HelpButton(jobId: issueKey.jobId, taskId: issue?.taskId),
      ),
      body: ScreenBody(
        onRefresh: () => refreshIssue(ref, issueKey),
        content: parts.content,
        bottom: parts.bottom,
      ),
    );
  }
}

/// The request, or its job, is no longer open to this user.
bool isIssueGone(ApiError? error) => error != null && error.refusedByApi && error.statusCode == 404;
