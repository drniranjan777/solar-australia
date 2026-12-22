import 'package:material_ui/material_ui.dart';

import '../../../core/signing/signature_widgets.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/utils/formatters.dart';
import '../../../core/widgets/widgets.dart';
import '../domain/terms_document.dart';

/// Published terms in their exact wording, each with its own tick box. Nothing
/// is ticked in advance.
class TermsPanel extends StatelessWidget {
  const TermsPanel({
    super.key,
    required this.documents,
    required this.accepted,
    required this.onChanged,
    this.errorText,
  });

  final List<TermsDocument> documents;

  /// Ids of the ticked documents.
  final Set<String> accepted;

  /// Null while it can't be changed.
  final void Function(String documentId, bool accepted)? onChanged;
  final String? errorText;

  @override
  Widget build(BuildContext context) {
    final change = onChanged;
    final error = errorText;
    return Panel(
      key: const Key('activate.terms'),
      title: 'Terms of use',
      spacing: 12,
      children: [
        const Text('Read and accept the current terms to activate your account.', style: TextStyle(fontSize: 13)),
        for (final document in documents) ...[
          _Document(document: document),
          ConsentRow(
            key: Key('activate.accept.${document.id}'),
            text: 'I have read and accept the ${document.kindLabel} (version ${document.versionNo})',
            value: accepted.contains(document.id),
            onChanged: change == null ? null : (value) => change(document.id, value),
          ),
        ],
        if (error != null)
          Semantics(
            liveRegion: true,
            child: Text(error, style: TextStyle(fontSize: 12.5, color: SolaraTokens.of(context).danger)),
          ),
      ],
    );
  }
}

class _Document extends StatefulWidget {
  const _Document({required this.document});

  final TermsDocument document;

  @override
  State<_Document> createState() => _DocumentState();
}

class _DocumentState extends State<_Document> {
  final _scroll = ScrollController();

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    final document = widget.document;
    final from = document.effectiveFrom;
    final small = Theme.of(context).textTheme.bodySmall;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(document.title, style: const TextStyle(fontWeight: FontWeight.w700)),
        Text(
          'Version ${document.versionNo}${from == null ? '' : ' • Effective ${Formatters.date(from)}'}',
          style: small,
        ),
        const SizedBox(height: 8),
        Container(
          constraints: const BoxConstraints(maxHeight: 220),
          decoration: BoxDecoration(
            border: Border.all(color: tokens.fieldBorder),
            borderRadius: BorderRadius.circular(8),
          ),
          child: Scrollbar(
            controller: _scroll,
            thumbVisibility: true,
            child: SingleChildScrollView(
              controller: _scroll,
              primary: false,
              padding: const EdgeInsets.all(12),
              child: Text(document.body, key: Key('activate.terms.${document.id}'), style: const TextStyle(fontSize: 13)),
            ),
          ),
        ),
        const SizedBox(height: 6),
        Text('Document hash ${document.bodySha256}', style: small?.copyWith(fontSize: 10.5)),
      ],
    );
  }
}
