import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/documents/pdf_view.dart';
import '../../../core/network/api_error.dart';
import '../../../core/signing/signing_models.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/utils/field_formatters.dart';
import '../../../core/widgets/widgets.dart';
import '../application/customer_flow.dart';
import 'customer_page.dart';
import 'customer_signing_screen.dart';

/// `17 Dec 2026` from the calendar day `2026-12-17`, or null.
String? installedDate(String? day) {
  final date = day == null ? null : DateTime.tryParse(day);
  return date == null ? null : DateFormat('d MMM yyyy', 'en_US').format(date);
}

/// M19: the installation and the declaration, before signing.
class CustomerReviewScreen extends ConsumerStatefulWidget {
  const CustomerReviewScreen({
    super.key,
    required this.view,
    required this.changed,
    required this.onSign,
    required this.onChange,
  });

  final SigningView view;
  final bool changed;
  final VoidCallback onSign;
  final VoidCallback onChange;

  @override
  ConsumerState<CustomerReviewScreen> createState() => _CustomerReviewScreenState();
}

class _CustomerReviewScreenState extends ConsumerState<CustomerReviewScreen> {
  bool _opening = false;
  String? _documentError;

  /// The open PDF; memory only.
  Uint8List? _document;

  Future<void> _open() async {
    setState(() {
      _opening = true;
      _documentError = null;
    });
    try {
      final bytes = await ref.read(customerFlowProvider.notifier).document();
      if (mounted) setState(() => _document = bytes);
    } on ApiError {
      if (mounted) setState(() => _documentError = "The full declaration couldn't be opened. Try again.");
    } finally {
      if (mounted) setState(() => _opening = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final view = widget.view;
    final declaration = view.declaration;
    if (_document case final bytes? when declaration != null) {
      return _DeclarationDocument(
        bytes: bytes,
        declaration: declaration,
        onClose: () => setState(() => _document = null),
      );
    }
    final small = TextStyle(fontSize: 12, color: SolaraTokens.of(context).muted);
    return CustomerPage(
      content: [
        ScreenTitle(title: 'Review your installation', subtitle: 'Prepared by ${view.tenantName}'),
        if (widget.changed)
          AlertBox(
            key: const Key('customer.changed'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            title: 'This record has changed',
            message: declaration == null
                ? 'Review the details again.'
                : 'Nothing was signed. Review declaration v${declaration.version} before signing.',
            liveRegion: true,
          ),
        Panel(
          title: view.jobName ?? view.jobNumber ?? 'Your installation',
          divided: true,
          children: [
            KeyValueRow(label: 'Customer', value: view.customerName ?? 'Not recorded'),
            KeyValueRow(label: 'Address', value: view.addressShort ?? 'Not recorded'),
            if (view.solarKw case final kw? when kw > 0)
              KeyValueRow(label: 'Solar', value: FieldFormatters.kw(kw))
            else if (view.hasSolar)
              const KeyValueRow(label: 'Solar', value: 'Capacity not entered'),
            if (view.storageKwh case final kwh? when kwh > 0)
              KeyValueRow(label: 'Storage', value: FieldFormatters.kwh(kwh))
            else if (view.hasStorage)
              const KeyValueRow(label: 'Storage', value: 'Capacity not entered'),
            KeyValueRow(label: 'Installed', value: installedDate(view.installationDate) ?? 'Not recorded'),
            if (view.equipment.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 9),
                child: Text(view.equipment.join('\n'), style: const TextStyle(fontSize: 13, height: 1.5)),
              ),
          ],
        ),
        if (declaration == null)
          const AlertBox(
            key: Key('customer.noDeclaration'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            title: 'Declaration wording not configured',
            message: "This declaration can't be signed yet. Hand the device back to your installer.",
          )
        else
          Panel(
            title: 'Declaration • v${declaration.version}',
            children: [
              Text(declaration.summaryText, key: const Key('customer.declaration')),
              if (declaration.hasFullDocument)
                Align(
                  alignment: Alignment.centerLeft,
                  child: LinkButton(
                    key: const Key('customer.document'),
                    label: _opening ? 'Opening…' : 'Read the full declaration',
                    icon: LucideIcons.fileText,
                    onPressed: _opening ? null : () => unawaited(_open()),
                  ),
                )
              else
                const SizedBox(height: 8),
              if (_documentError case final error?) ...[
                AlertBox(
                  key: const Key('customer.documentError'),
                  tone: Tone.red,
                  icon: LucideIcons.circleAlert,
                  message: error,
                  liveRegion: true,
                ),
                const SizedBox(height: 8),
              ],
              Text('Wording v${declaration.wordingVersion}', style: small),
              Text('Document hash ${declaration.documentHash}', style: small),
            ],
          ),
        if (view.privacyNotice case final notice?)
          _PrivacyNotice(title: notice.title, body: notice.body, version: notice.versionNo),
        if (view.locked)
          const AlertBox(
            key: Key('customer.locked'),
            tone: Tone.yellow,
            icon: LucideIcons.clock3,
            title: 'Not ready to sign',
            message: "Your installer's team still needs to sign their declarations. "
                "You can review the details now and sign once they're done.",
          ),
      ],
      bottom: [
        PrimaryButton(
          key: const Key('customer.continue'),
          label: 'Continue to sign',
          icon: LucideIcons.arrowRight,
          onPressed: declaration == null || view.locked ? null : widget.onSign,
        ),
        SecondaryButton(
          key: const Key('customer.incorrect'),
          label: 'Details are incorrect',
          icon: LucideIcons.flag,
          onPressed: widget.onChange,
        ),
        const CloseSessionLink(),
      ],
    );
  }
}

/// Published privacy notice for customers, folded until it is asked for.
class _PrivacyNotice extends StatefulWidget {
  const _PrivacyNotice({required this.title, required this.body, required this.version});

  final String title;
  final String body;
  final int version;

  @override
  State<_PrivacyNotice> createState() => _PrivacyNoticeState();
}

class _PrivacyNoticeState extends State<_PrivacyNotice> {
  bool _open = false;

  @override
  Widget build(BuildContext context) => Panel(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
        children: [
          MergeSemantics(
            child: Semantics(
              expanded: _open,
              child: ListItemRow(
                key: const Key('customer.privacy'),
                title: widget.title,
                trailing: Icon(_open ? LucideIcons.chevronUp : LucideIcons.chevronDown, size: 18),
                onTap: () => setState(() => _open = !_open),
              ),
            ),
          ),
          if (_open)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Text('${widget.body}\n\nVersion ${widget.version}', style: const TextStyle(fontSize: 13)),
            ),
        ],
      );
}

/// The complete declaration as PDF, over the review.
class _DeclarationDocument extends StatelessWidget {
  const _DeclarationDocument({required this.bytes, required this.declaration, required this.onClose});

  final Uint8List bytes;
  final SigningDeclaration declaration;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, _) {
          if (!didPop) onClose();
        },
        child: ScreenScaffold(
          header: AppHeader(
            title: 'Declaration • v${declaration.version}',
            onBack: onClose,
            backTooltip: 'Back to summary',
          ),
          body: PdfPagesView(bytes: bytes, title: 'Declaration'),
        ),
      );
}
