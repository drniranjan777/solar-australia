import 'package:material_ui/material_ui.dart';

import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../domain/location_copy.dart';

class StatusPill extends StatelessWidget {
  const StatusPill(this.status, {super.key, this.elevated = false});

  final StatusText status;
  final bool elevated;

  @override
  Widget build(BuildContext context) =>
      Pill(label: status.label, tone: status.tone, icon: lucideIcon(status.icon), elevated: elevated);
}

class AlertTextBox extends StatelessWidget {
  const AlertTextBox(this.alert, {super.key, this.liveRegion = false});

  final AlertText alert;
  final bool liveRegion;

  @override
  Widget build(BuildContext context) => AlertBox(
        tone: alert.tone,
        icon: lucideIcon(alert.icon),
        title: alert.title,
        message: alert.message,
        liveRegion: liveRegion,
      );
}

/// Heading with a pill at the end; the pill moves below it at large text.
class HeadingWithPill extends StatelessWidget {
  const HeadingWithPill({super.key, required this.title, this.pill});

  final String title;
  final Widget? pill;

  @override
  Widget build(BuildContext context) => SizedBox(
        width: double.infinity,
        child: Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 10,
          runSpacing: 6,
          children: [
            Semantics(header: true, child: Text(title, style: Theme.of(context).textTheme.titleMedium)),
            ?pill,
          ],
        ),
      );
}

/// [rows] with a line between them, as in the key and value lists of the design.
List<Widget> dividedRows(List<Widget> rows) => [
      for (final (index, row) in rows.indexed) ...[if (index > 0) const Divider(height: 1), row],
    ];

/// Label and value of a reading. A value outside its limit gets an icon and
/// colour next to its text.
class ReadingRow extends StatelessWidget {
  const ReadingRow({super.key, required this.label, required this.value, this.tone, this.icon});

  final String label;
  final String value;
  final Tone? tone;
  final String? icon;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    final colour = tone == null ? tokens.ink : tokens.tone(tone!).foreground;
    return MergeSemantics(
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(vertical: 9),
        child: Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 15,
          runSpacing: 2,
          children: [
            Text(label, style: TextStyle(fontSize: 13, color: tokens.muted)),
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (icon != null) ...[Icon(lucideIcon(icon), size: 14, color: colour), const SizedBox(width: 5)],
                Flexible(
                  child: Text(value, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: colour)),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
