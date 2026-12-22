import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/documents/document_models.dart';
import '../../../../core/documents/document_screen.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/widgets/widgets.dart';
import '../../domain/certificate.dart';
import '../shared/app_sheet.dart';

/// What the office has on record for a document task, with the file itself.
Future<void> showDocumentStatus(
  BuildContext context, {
  required String title,
  required JobDocument document,
  required SiteTime time,
}) {
  final status = documentStatus(document);
  final reason = document.returnReason?.trim() ?? '';
  final navigator = Navigator.of(context);
  return showAppSheet<void>(
    context,
    title: title,
    children: (sheetContext) => [
      Align(
        alignment: Alignment.centerLeft,
        child: Pill(label: status.state, tone: status.tone, icon: lucideIcon(status.icon)),
      ),
      if (document.displayState == 'returned' && reason.isNotEmpty)
        AlertBox(
          key: const Key('document.reason'),
          tone: Tone.red,
          icon: LucideIcons.circleAlert,
          title: 'Returned by the office',
          message: reason,
        ),
      Panel(
        key: const Key('document.status'),
        divided: true,
        children: [
          KeyValueRow(label: 'File', value: document.fileName),
          KeyValueRow(label: 'Version', value: document.versionLabel),
          KeyValueRow(label: 'Uploaded', value: time.dateTime(document.uploadedAt)),
          if (document.uploadedByName case final name?) KeyValueRow(label: 'Uploaded by', value: name),
        ],
      ),
      if (document.canOpen)
        LinkButton(
          key: const Key('document.open'),
          label: 'Open',
          icon: LucideIcons.fileText,
          onPressed: () {
            Navigator.of(sheetContext).pop();
            navigator.push(MaterialPageRoute<void>(
              builder: (_) => DocumentScreen(
                documentId: document.documentId,
                fileName: document.fileName,
                versionLabel: document.versionLabel,
              ),
            ));
          },
        )
      else
        Text(document.displayState == 'blocked'
            ? 'The file failed the safety check and cannot be opened.'
            : 'The file can be opened after the safety check.'),
    ],
  );
}
