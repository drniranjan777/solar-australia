import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/network/api_error.dart';
import '../../../core/signing/signature_strokes.dart';
import '../../../core/signing/signature_widgets.dart';
import '../../../core/signing/signing_models.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/time/server_clock.dart';
import '../../../core/time/site_time.dart';
import '../../../core/widgets/widgets.dart';
import '../application/customer_flow.dart';
import 'customer_page.dart';

/// M20, and M40 after "Clear". Shown only while [view] has a declaration.
class CustomerSignScreen extends ConsumerStatefulWidget {
  const CustomerSignScreen({super.key, required this.view, required this.onReview});

  final SigningView view;
  final VoidCallback onReview;

  @override
  ConsumerState<CustomerSignScreen> createState() => _CustomerSignScreenState();
}

class _CustomerSignScreenState extends ConsumerState<CustomerSignScreen> {
  late final SignatureDraft _draft;
  late final Timer _clockTimer;
  bool _cleared = false;

  /// Moment of "Confirm and finish"; the time on screen stands still until the
  /// answer arrives.
  DateTime? _signedAt;
  ({String title, String message})? _error;

  @override
  void initState() {
    super.initState();
    _draft = ref.read(signatureDraftProvider)..addListener(_changed);
    _clockTimer = Timer.periodic(const Duration(seconds: 10), (_) {
      if (_signedAt == null) setState(() {});
    });
  }

  @override
  void dispose() {
    _clockTimer.cancel();
    _draft.removeListener(_changed);
    super.dispose();
  }

  void _changed() {
    if (mounted) setState(() {});
  }

  void _clear() {
    _cleared = true;
    _error = null;
    _draft.reset();
  }

  Future<void> _confirm() async {
    final signedAt = ref.read(clockProvider)();
    final flow = ref.read(customerFlowProvider.notifier);
    setState(() {
      _signedAt = signedAt;
      _error = null;
    });
    try {
      final ink = await _draft.pad.export(inkColour: SignaturePad.ink, strokeWidth: SignaturePad.strokeWidth);
      if (!mounted) return;
      await flow.sign(widget.view, ink, signedAt: signedAt);
    } on SignatureTooLargeException {
      _fail("Your signature wasn't sent", 'This signature is too detailed to send. Clear it and sign again.');
    } on ApiError catch (error) {
      if (error.refusedByApi) {
        _fail(
          "Your signature wasn't sent",
          error.fieldError('strokes') ?? error.fieldError('imagePng') ?? error.userMessage,
        );
      } else {
        // It may have arrived. The drawing is kept, and the next attempt finds
        // out whether the server already has it.
        _fail(
          "Your signature wasn't confirmed",
          error.fromApi ? error.userMessage : 'Check your connection and try again.',
        );
      }
    } finally {
      if (mounted) setState(() => _signedAt = null);
    }
  }

  void _fail(String title, String message) {
    if (mounted) setState(() => _error = (title: title, message: message));
  }

  @override
  Widget build(BuildContext context) {
    final view = widget.view;
    final declaration = view.declaration!;
    if (_cleared) {
      return SignatureClearedView(
        headerPill: secureLinkPill,
        subtitle: '${view.jobNumber ?? view.jobName ?? 'Your installation'} / Declaration v${declaration.version}',
        message: 'You have cleared the signature. Review the declaration before signing again.',
        returnLabel: 'Return to declaration',
        onReturn: () => setState(() => _cleared = false),
      );
    }
    final submitting = _signedAt != null;
    final pad = _draft.pad;
    final minInk = view.minInk;
    // Without limits from the server, the server alone decides.
    final enoughInk = pad.isNotEmpty && (minInk == null || pad.hasEnoughInk(minInk));
    final time = SiteTime(view.timezone);
    final now = _signedAt ?? ref.read(clockProvider)();

    return CustomerPage(
      content: [
        ScreenTitle(
          title: view.signerName ?? view.customerName ?? 'Your signature',
          subtitle: '${view.jobName ?? view.jobNumber ?? 'Your installation'} / Declaration v${declaration.version}',
        ),
        const AlertBox(
          tone: Tone.green,
          icon: LucideIcons.circleCheck,
          title: 'Private signing session',
          message: 'Your signature applies only to the installation record you just reviewed.',
        ),
        ConsentRow(
          key: const Key('customer.consent'),
          text: declaration.consentText,
          value: _draft.consent,
          onChanged: submitting ? null : (value) => _draft.consent = value,
        ),
        SignatureField(
          controller: pad,
          label: 'Sign with your finger',
          onClear: _clear,
          timeLabel: '${time.longDate(now)} • ${time.timeWithZone(now)}',
          enabled: !submitting,
          errorText:
              pad.isNotEmpty && !enoughInk ? 'Your signature is too short. Sign again using more of the box.' : null,
        ),
        if (_error case final error?)
          AlertBox(
            key: const Key('customer.signError'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            title: error.title,
            message: error.message,
            liveRegion: true,
          ),
      ],
      bottom: [
        PrimaryButton(
          key: const Key('customer.confirm'),
          label: 'Confirm and finish',
          icon: LucideIcons.check,
          loading: submitting,
          onPressed: _draft.consent && enoughInk && !submitting ? () => unawaited(_confirm()) : null,
        ),
        LinkButton(
          key: const Key('customer.review'),
          label: 'Review details',
          onPressed: submitting ? null : widget.onReview,
        ),
      ],
    );
  }
}
