import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/feed_repository.dart';
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/models/field_feeds.dart';
import '../../../../core/network/api_error.dart';
import '../../../../core/widgets/widgets.dart';
import '../../domain/job_lists.dart';

/// Loads further pages of a job list below the cached first one.
mixin MoreJobs<T extends ConsumerStatefulWidget> on ConsumerState<T> {
  JobScope get moreScope;

  final List<JobListItem> _extra = [];
  DateTime? _base;
  String? _cursor;
  bool _loading = false;

  /// First page plus the pages loaded here. A refreshed first page starts over.
  List<JobListItem> withMore(Feed<JobListPage> feed) {
    if (feed.fetchedAt != _base) {
      _base = feed.fetchedAt;
      _extra.clear();
      _cursor = feed.data?.nextCursor;
    }
    return uniqueJobs([...?feed.data?.items, ..._extra]);
  }

  Future<void> _load() async {
    final base = _base;
    setState(() => _loading = true);
    try {
      final page = await ref.read(feedRepositoryProvider).jobsPage(moreScope, cursor: _cursor);
      if (!mounted || base != _base) return;
      _extra.addAll(page.items);
      _cursor = page.nextCursor;
    } on ApiError catch (error) {
      if (mounted) showAppSnackBar(context, error.isNetworkProblem ? 'Connect to load more jobs.' : error.userMessage);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Widget? moreButton() => _cursor == null
      ? null
      : SecondaryButton(
          key: const Key('jobs.more'),
          label: 'Show more jobs',
          icon: LucideIcons.chevronDown,
          loading: _loading,
          onPressed: _load,
        );
}
