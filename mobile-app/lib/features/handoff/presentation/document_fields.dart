import 'dart:ui' show PathMetric;

import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/documents/document_models.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/theme/solara_tokens.dart';
import '../domain/document_form.dart';

/// Dashed box that opens the system document picker (M52). Files only: there is
/// no camera or photo library here.
class DocumentDropZone extends StatelessWidget {
  const DocumentDropZone({
    super.key,
    required this.title,
    required this.detail,
    this.hint,
    this.onTap,
    this.busy = false,
  });

  final String title;
  final String detail;

  /// E.g. which version this will become.
  final String? hint;

  /// Null while the file can't be changed.
  final VoidCallback? onTap;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Semantics(
      button: true,
      enabled: onTap != null && !busy,
      child: CustomPaint(
        foregroundPainter: const _DashedOutline(),
        child: Material(
          color: const Color(0xFFF7F9FC),
          borderRadius: BorderRadius.circular(12),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            key: const Key('document.choose'),
            onTap: busy ? null : onTap,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 30),
              child: Column(
                children: [
                  if (busy)
                    const SizedBox.square(dimension: 29, child: CircularProgressIndicator(strokeWidth: 2.5))
                  else
                    Icon(LucideIcons.cloudUpload, size: 29, color: SolaraTokens.of(context).brand),
                  const SizedBox(height: 9),
                  Text(title, textAlign: TextAlign.center, style: theme.textTheme.titleMedium),
                  for (final line in [detail, ?hint]) ...[
                    const SizedBox(height: 2),
                    Text(line, textAlign: TextAlign.center, style: theme.textTheme.bodySmall),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _DashedOutline extends CustomPainter {
  const _DashedOutline();

  @override
  void paint(Canvas canvas, Size size) {
    final line = Paint()
      ..color = const Color(0xFF8FA0BA)
      ..strokeWidth = 1.5
      ..style = PaintingStyle.stroke;
    final outline = Path()
      ..addRRect(RRect.fromRectAndRadius((Offset.zero & size).deflate(0.75), const Radius.circular(12)));
    for (final PathMetric metric in outline.computeMetrics()) {
      for (var at = 0.0; at < metric.length; at += 8) {
        canvas.drawPath(metric.extractPath(at, at + 4.5), line);
      }
    }
  }

  @override
  bool shouldRepaint(_DashedOutline oldDelegate) => false;
}

class _Labelled extends StatelessWidget {
  const _Labelled({required this.label, required this.child});

  final String label;
  final Widget child;

  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Read together with the field.
          ExcludeSemantics(child: Text(label, style: Theme.of(context).textTheme.labelMedium)),
          const SizedBox(height: 7),
          child,
        ],
      );
}

/// A day chosen in the date dialog, which also takes typed dates.
class DayField extends StatelessWidget {
  const DayField({
    super.key,
    required this.label,
    required this.value,
    required this.today,
    required this.onChanged,
    this.errorText,
  });

  final String label;
  final DateTime? value;

  /// Last day that can be chosen.
  final DateTime today;

  /// Null while it can't be changed.
  final ValueChanged<DateTime>? onChanged;
  final String? errorText;

  Future<void> _choose(BuildContext context) async {
    final current = value;
    final chosen = await showDatePicker(
      context: context,
      initialDate: current == null || current.isAfter(today) ? today : current,
      firstDate: DateTime(1990),
      lastDate: today,
      helpText: label,
    );
    if (chosen != null) onChanged?.call(DateTime.utc(chosen.year, chosen.month, chosen.day));
  }

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    final day = value;
    final enabled = onChanged != null;
    return _Labelled(
      label: label,
      child: Semantics(
        container: true,
        button: true,
        enabled: enabled,
        label: label,
        child: InkWell(
          key: const Key('document.issueDate'),
          borderRadius: BorderRadius.circular(8),
          onTap: enabled ? () => _choose(context) : null,
          child: InputDecorator(
            isEmpty: day == null,
            decoration: InputDecoration(
              enabled: enabled,
              hintText: 'DD/MM/YYYY',
              errorText: errorText,
              suffixIcon: Icon(LucideIcons.calendarDays, size: 16, color: tokens.muted),
            ),
            child: day == null ? null : Text(formatDay(day), style: TextStyle(fontSize: 14, color: tokens.ink)),
          ),
        ),
      ),
    );
  }
}

/// "Document group". STC forms come from the office, so they are not offered.
class DocumentGroupField extends StatelessWidget {
  const DocumentGroupField({super.key, required this.value, required this.onChanged});

  final DocumentGroup value;
  final ValueChanged<DocumentGroup>? onChanged;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    final change = onChanged;
    return _Labelled(
      label: 'Document group',
      child: Semantics(
        container: true,
        label: 'Document group',
        child: DropdownButtonFormField<DocumentGroup>(
          key: const Key('document.group'),
          initialValue: value,
          isExpanded: true,
          icon: Icon(LucideIcons.chevronDown, size: 16, color: tokens.muted),
          style: TextStyle(fontFamily: AppTheme.fontFamily, fontSize: 14, color: tokens.ink),
          items: [for (final g in DocumentGroup.values) DropdownMenuItem(value: g, child: Text(g.label))],
          onChanged: change == null ? null : (group) => change(group ?? value),
        ),
      ),
    );
  }
}
