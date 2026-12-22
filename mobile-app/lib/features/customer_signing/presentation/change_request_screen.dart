import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/network/api_error.dart';
import '../../../core/signing/customer_mode_frame.dart';
import '../../../core/signing/signing_models.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/widgets/widgets.dart';
import '../application/customer_flow.dart';
import 'customer_page.dart';

/// M39: the customer says what is wrong instead of signing.
class ChangeRequestScreen extends ConsumerStatefulWidget {
  const ChangeRequestScreen({super.key, required this.view, required this.onBack});

  final SigningView view;
  final VoidCallback onBack;

  /// Limit of the API (`DeclineDto.comment`).
  static const int commentMaxLength = 500;

  /// This reason needs a comment (field-app-2 M39).
  static const String otherReason = 'other';
  static const int otherMinLength = 5;

  @override
  ConsumerState<ChangeRequestScreen> createState() => _ChangeRequestScreenState();
}

class _ChangeRequestScreenState extends ConsumerState<ChangeRequestScreen> {
  final TextEditingController _comment = TextEditingController();
  String? _reason;
  bool _checked = false;
  bool _sending = false;
  String? _serverCommentError;
  String? _failure;

  @override
  void dispose() {
    _comment.dispose();
    super.dispose();
  }

  bool get _commentRequired => _reason == ChangeRequestScreen.otherReason;

  String? get _reasonError => _checked && _reason == null ? 'Choose what looks wrong.' : null;

  String? get _commentError =>
      _serverCommentError ??
      (_checked && _commentRequired && _comment.text.trim().length < ChangeRequestScreen.otherMinLength
          ? 'Tell us what needs to change.'
          : null);

  void _edited() {
    CustomerModeFrame.reportActivity(context);
    setState(() => _serverCommentError = null);
  }

  Future<void> _send() async {
    setState(() {
      _checked = true;
      _serverCommentError = null;
      _failure = null;
    });
    final problem = _reasonError ?? _commentError;
    if (problem != null) return announce(context, problem);
    FocusScope.of(context).unfocus();
    setState(() => _sending = true);
    final comment = _comment.text.trim();
    try {
      await ref
          .read(customerFlowProvider.notifier)
          .decline(reasonCode: _reason!, comment: comment.isEmpty ? null : comment);
    } on ApiError catch (error) {
      if (!mounted) return;
      setState(() {
        _serverCommentError = error.fieldError('comment');
        if (_serverCommentError == null) {
          _failure = error.fromApi ? error.userMessage : 'Check your connection and try again.';
        }
      });
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return CustomerPage(
      content: [
        const ScreenTitle(title: 'Tell us what looks wrong', subtitle: 'No signature will be recorded.'),
        Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // The visible label is read with the field.
            ExcludeSemantics(child: Text('Reason', style: theme.textTheme.labelMedium)),
            const SizedBox(height: 7),
            Semantics(
              container: true,
              label: 'Reason',
              child: DropdownButtonFormField<String>(
                key: const Key('change.reason'),
                initialValue: _reason,
                isExpanded: true,
                itemHeight: null,
                hint: const Text('Choose a reason'),
                icon: const Icon(LucideIcons.chevronDown, size: 18),
                style: theme.textTheme.bodyMedium,
                decoration: InputDecoration(errorText: _reasonError),
                items: [
                  for (final reason in widget.view.declineReasons)
                    DropdownMenuItem(value: reason.code, child: Text(reason.label)),
                ],
                onChanged: _sending
                    ? null
                    : (value) {
                        _reason = value;
                        _edited();
                      },
              ),
            ),
          ],
        ),
        FieldInput(
          label: _commentRequired ? 'Comment' : 'Comment (optional)',
          fieldKey: const Key('change.comment'),
          controller: _comment,
          enabled: !_sending,
          minLines: 2,
          maxLines: 6,
          maxLength: ChangeRequestScreen.commentMaxLength,
          showCounter: true,
          textCapitalization: TextCapitalization.sentences,
          onChanged: (_) => _edited(),
          errorText: _commentError,
        ),
        const AlertBox(
          tone: Tone.blue,
          icon: LucideIcons.info,
          title: 'Your installer will review',
          message: 'You will need a new signing request if your installation record changes.',
        ),
        if (_failure case final message?)
          AlertBox(
            key: const Key('change.error'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            title: "Your request wasn't sent",
            message: message,
            liveRegion: true,
          ),
      ],
      bottom: [
        PrimaryButton(
          key: const Key('change.send'),
          label: 'Send and close',
          icon: LucideIcons.send,
          loading: _sending,
          onPressed: _sending ? null : () => unawaited(_send()),
        ),
        LinkButton(
          key: const Key('change.back'),
          label: 'Back to summary',
          onPressed: _sending ? null : widget.onBack,
        ),
      ],
    );
  }
}
