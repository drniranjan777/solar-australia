import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/field_providers.dart';
import '../../../../core/field/job_package_repository.dart';
import '../../../../core/field/models/field_feeds.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/utils/formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../shared/app_sheet.dart';
import '../shared/status_pill.dart';
import '../shared/storage_alert.dart';

/// Downloads [jobs] for offline use and reports each one (M42).
Future<void> showPrepareOfflineSheet(BuildContext context, List<JobListItem> jobs, {int left = 0}) async {
  final ready = await showModalBottomSheet<int>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => PrepareOfflineSheet(jobs: jobs, left: left),
  );
  if (ready != null && ready > 0 && context.mounted) {
    showAppSnackBar(context, '${Formatters.count(ready, 'job')} ready offline');
  }
}

class PrepareOfflineSheet extends ConsumerStatefulWidget {
  const PrepareOfflineSheet({super.key, required this.jobs, this.left = 0});

  final List<JobListItem> jobs;

  /// Jobs without a saved copy that exceed the office's limit for one run.
  final int left;

  @override
  ConsumerState<PrepareOfflineSheet> createState() => _PrepareOfflineSheetState();
}

class _PrepareOfflineSheetState extends ConsumerState<PrepareOfflineSheet> {
  late final Map<String, PrepareState> _states = {for (final j in widget.jobs) j.jobId: PrepareState.waiting};
  final Map<String, String> _errors = {};
  StreamSubscription<PrepareProgress>? _running;

  @override
  void initState() {
    super.initState();
    _download([for (final j in widget.jobs) j.jobId]);
  }

  @override
  void dispose() {
    unawaited(_running?.cancel());
    super.dispose();
  }

  void _download(List<String> jobIds) {
    _running = ref.read(jobPackageRepositoryProvider).prepareOffline(jobIds).listen(
      (progress) => setState(() {
        _states.addAll(progress.states);
        _errors.addAll({for (final e in progress.errors.entries) e.key: e.value.userMessage});
      }),
      onDone: () {
        if (!mounted) return;
        setState(() => _running = null);
        announce(context, '$_ready of ${widget.jobs.length} jobs ready offline');
      },
    );
  }

  int get _ready => _states.values.where((s) => s == PrepareState.ready).length;

  @override
  Widget build(BuildContext context) {
    final failed = [for (final e in _states.entries) if (e.value == PrepareState.failed) e.key];
    return SheetBody(
      title: 'Prepare offline jobs',
      closeLabel: null,
      children: [
        ?storageAlert(ref),
        Panel(
          divided: true,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          children: [
            for (final job in widget.jobs)
              ListItemRow(
                title: [job.jobNumber, job.address.suburb].nonNulls.join(' • '),
                subtitle: _states[job.jobId] == PrepareState.failed ? _errors[job.jobId] : null,
                trailing: switch (_states[job.jobId]!) {
                  PrepareState.waiting =>
                    const RowPill(label: 'Waiting', tone: Tone.neutral, icon: LucideIcons.clock3),
                  PrepareState.downloading =>
                    const RowPill(label: 'Downloading', tone: Tone.blue, icon: LucideIcons.loader),
                  PrepareState.ready =>
                    const RowPill(label: 'Ready', tone: Tone.green, icon: LucideIcons.circleCheck),
                  PrepareState.failed =>
                    const RowPill(label: 'Failed', tone: Tone.red, icon: LucideIcons.circleAlert),
                },
              ),
          ],
        ),
        if (widget.left > 0)
          Text(
            'These are the next ${Formatters.count(widget.jobs.length, 'job')}. Prepare again afterwards for '
            'the other ${widget.left}.',
            key: const Key('prepare.left'),
          ),
        if (_running == null && failed.isNotEmpty)
          SecondaryButton(
            key: const Key('prepare.retry'),
            label: 'Retry',
            icon: LucideIcons.refreshCw,
            onPressed: () => setState(() {
              _errors.clear();
              _download(failed);
            }),
          ),
        PrimaryButton(
          key: const Key('prepare.done'),
          label: 'Done',
          icon: LucideIcons.check,
          loading: _running != null,
          onPressed: () => Navigator.of(context).pop(_ready),
        ),
      ],
    );
  }
}
