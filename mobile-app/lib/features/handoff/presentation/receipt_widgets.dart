import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/documents/document_models.dart';
import '../../../core/field/field_providers.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/widgets/widgets.dart';
import '../domain/document_receipt.dart';

/// "Assigned to" while no reviewer is designated.
const String officeTeam = 'Office review team';

/// Mark, title and line at the top of M56; read out when the state changes.
class ReceiptHead extends StatelessWidget {
  const ReceiptHead({super.key, required this.icon, required this.tone, required this.title, required this.subtitle});

  const ReceiptHead.received({super.key})
      : icon = LucideIcons.cloudCheck,
        tone = Tone.green,
        title = 'Submission received',
        subtitle = 'The office can now review your work.';

  final IconData icon;
  final Tone tone;
  final String title;
  final String subtitle;

  @override
  Widget build(BuildContext context) => Semantics(
        liveRegion: true,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            ExcludeSemantics(child: Mark(icon: icon, tone: tone)),
            const SizedBox(height: 15),
            ScreenTitle(title: title, subtitle: subtitle),
          ],
        ),
      );
}

/// Panel of M56, titled with the job number.
class ReceiptPanel extends ConsumerWidget {
  const ReceiptPanel({super.key, required this.jobId, required this.rows, this.jobNumber, this.suburb, this.document});

  final String jobId;
  final String? jobNumber;

  /// From the receipt; otherwise the saved job is asked.
  final String? suburb;
  final String? document;
  final List<Widget> rows;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final job = ref.watch(jobViewProvider(jobId)).value?.job;
    return Panel(
      title: job?.jobNumber ?? jobNumber ?? 'Your job',
      divided: true,
      children: [
        if (document != null) KeyValueRow(label: 'Document', value: document!),
        KeyValueRow(label: 'Site', value: suburb ?? job?.site?.address.suburb ?? 'Not available'),
        ...rows,
      ],
    );
  }
}

class WatchAlertsBox extends StatelessWidget {
  const WatchAlertsBox({super.key});

  @override
  Widget build(BuildContext context) => const AlertBox(
        key: Key('receipt.watchAlerts'),
        tone: Tone.green,
        icon: LucideIcons.circleCheck,
        title: 'Keep an eye on alerts',
        message: 'You will receive an update if anything needs attention.',
      );
}

/// Why the office does not have the document, and what to do.
class RefusedDocumentBox extends StatelessWidget {
  const RefusedDocumentBox({super.key, required this.record});

  final DocumentRecord record;

  @override
  Widget build(BuildContext context) {
    final duplicate = record.duplicateOf;
    return AlertBox(
      key: const Key('receipt.refused'),
      tone: duplicate == null ? Tone.red : Tone.yellow,
      icon: duplicate == null ? LucideIcons.circleAlert : LucideIcons.clock3,
      message: duplicate == null
          ? refusalText(record)
          : 'It is on the job as ${duplicate.fileName} (${duplicate.versionLabel}). '
              'Remove this copy, or choose another file.',
      liveRegion: true,
    );
  }
}
