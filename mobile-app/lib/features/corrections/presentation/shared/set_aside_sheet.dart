import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/local_evidence.dart';
import '../../../../core/sync/sync_controller.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../jobs/application/jobs_providers.dart';
import '../../application/corrections_providers.dart';
import '../../domain/set_aside.dart';

/// Confirms setting aside a refused record that was recorded again. Returns
/// true once it is done.
Future<bool> showSetAsideSheet(BuildContext context, {required String jobId, required SetAsideOption option}) async =>
    await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _SetAsideSheet(jobId: jobId, option: option),
    ) ??
    false;

/// "Set aside" for the refused record behind a queue item; nothing when there
/// is no later record that takes its place. For the item sheet of M13.
class SetAsideButton extends ConsumerWidget {
  const SetAsideButton({super.key, required this.jobId, required this.itemId, this.onDone});

  final String jobId;
  final String itemId;
  final VoidCallback? onDone;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final option = ref.watch(setAsideOptionsProvider(jobId)).where((o) => o.itemIds.contains(itemId)).firstOrNull;
    if (option == null) return const SizedBox.shrink();
    return SecondaryButton(
      key: const Key('setAside.open'),
      label: 'Set aside',
      icon: LucideIcons.archive,
      onPressed: () async {
        if (await showSetAsideSheet(context, jobId: jobId, option: option)) onDone?.call();
      },
    );
  }
}

class _SetAsideSheet extends ConsumerStatefulWidget {
  const _SetAsideSheet({required this.jobId, required this.option});

  final String jobId;
  final SetAsideOption option;

  @override
  ConsumerState<_SetAsideSheet> createState() => _SetAsideSheetState();
}

class _SetAsideSheetState extends ConsumerState<_SetAsideSheet> {
  bool _working = false;
  String? _error;

  Future<void> _confirm() async {
    setState(() {
      _working = true;
      _error = null;
    });
    var done = false;
    var message = 'This item changed meanwhile, so nothing was set aside. Check it again.';
    try {
      done = await ref.read(setAsideServiceProvider).setAside(widget.jobId, widget.option.itemIds.first);
    } catch (_) {
      message = 'The item could not be set aside. Nothing was changed. Try again.';
    }
    if (done) unawaited(ref.read(syncControllerProvider.notifier).kick());
    if (!mounted) return;
    if (done) {
      announce(context, 'Item set aside');
      return Navigator.of(context).pop(true);
    }
    setState(() {
      _working = false;
      _error = message;
    });
  }

  @override
  Widget build(BuildContext context) {
    final option = widget.option;
    final time = ref.watch(jobTimeProvider(widget.jobId));
    final captured = option.capture?.row.capturedAt ?? option.serial!.row.capturedAt;
    final received = option.replacementState.isAcknowledged || option.replacementState == LocalSyncState.held;
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(18, 0, 18, 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Semantics(
            header: true,
            child: Text('Set this item aside?', style: Theme.of(context).textTheme.headlineSmall),
          ),
          const SizedBox(height: 15),
          Panel(
            title: option.label,
            divided: true,
            children: [
              KeyValueRow(label: 'Refused item', value: time.dateTime(captured, year: false)),
              KeyValueRow(label: 'Recorded again', value: time.dateTime(option.replacedAt, year: false)),
              KeyValueRow(label: 'New record', value: received ? 'Received by the office' : 'Waiting to upload'),
            ],
          ),
          const SizedBox(height: 15),
          AlertBox(
            tone: Tone.blue,
            icon: LucideIcons.info,
            title: 'Nothing is deleted',
            message: option.capture == null
                ? 'The refused serial leaves the upload queue. It stays in the records of this device.'
                : 'The refused item leaves the upload queue. Its original photo and details stay on this device, and the '
                    'step is recorded for the office.',
          ),
          if (_error != null) ...[
            const SizedBox(height: 15),
            AlertBox(
              key: const Key('setAside.error'),
              tone: Tone.red,
              icon: LucideIcons.circleAlert,
              message: _error,
              liveRegion: true,
            ),
          ],
          const SizedBox(height: 15),
          PrimaryButton(
            key: const Key('setAside.confirm'),
            label: 'Set aside',
            icon: LucideIcons.archive,
            loading: _working,
            onPressed: () => unawaited(_confirm()),
          ),
          const SizedBox(height: 8),
          SecondaryButton(label: 'Keep in the queue', onPressed: _working ? null : () => Navigator.of(context).pop(false)),
        ],
      ),
    );
  }
}
