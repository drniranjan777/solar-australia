import 'package:material_ui/material_ui.dart';

import '../../../../core/widgets/widgets.dart';

/// Scrollable bottom sheet with a heading, content and a Close link.
Future<T?> showAppSheet<T>(
  BuildContext context, {
  required String title,
  required List<Widget> Function(BuildContext sheetContext) children,
}) =>
    showModalBottomSheet<T>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (sheetContext) => SheetBody(title: title, children: children(sheetContext)),
    );

class SheetBody extends StatelessWidget {
  const SheetBody({super.key, required this.title, required this.children, this.closeLabel = 'Close'});

  final String title;
  final List<Widget> children;

  /// Null when [children] bring their own closing button.
  final String? closeLabel;

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(18, 0, 18, 24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Semantics(header: true, child: Text(title, style: Theme.of(context).textTheme.headlineSmall)),
            for (final child in children) ...[const SizedBox(height: 15), child],
            if (closeLabel != null) ...[
              const SizedBox(height: 6),
              LinkButton(label: closeLabel!, onPressed: () => Navigator.of(context).pop()),
            ],
          ],
        ),
      );
}
