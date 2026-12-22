import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/feed_repository.dart';
import '../../../../core/network/api_error.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/signing/signature_strokes.dart';
import '../../../../core/signing/signature_widgets.dart';
import '../../../../core/signing/signing_models.dart';
import '../../../../core/signing/signing_providers.dart';
import '../../../../core/sync/field_actions.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/server_clock.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../jobs/application/jobs_providers.dart';
import '../../../jobs/presentation/shared/help_button.dart';
import '../../application/signatures_providers.dart';
import '../../domain/signature_text.dart';
import 'replaced_declaration.dart';
import 'signature_reports.dart';

/// What differs between the installer, designer and electrician declaration.
/// The declaration and consent wording always come from the API.
@immutable
class DeclarationCopy {
  const DeclarationCopy({required this.title, required this.panelTitle, required this.reportLabel, this.longDate = false});

  /// Header, e.g. `Installer declaration`.
  final String title;

  /// Heading above the declaration, e.g. `Review before signing`.
  final String panelTitle;

  /// Link to the report form, e.g. `Report incorrect details`.
  final String reportLabel;

  /// `17 December 2026` instead of `17 Dec 2026` under the pad.
  final bool longDate;
}

/// Base of M18, M44 and M53 with the cleared state M38.
///
/// A signature binds to the version on screen. Only a version the server just
/// confirmed can be signed; when it changes, the drawing and the consent are
/// dropped and the new version is shown.
class DeclarationSignScreen extends ConsumerStatefulWidget {
  const DeclarationSignScreen({
    super.key,
    required this.jobId,
    required this.requestId,
    required this.copyOf,
    required this.onSigned,
    this.onReport,
  });

  final String jobId;
  final String requestId;

  /// Copy for the role the request turns out to have.
  final DeclarationCopy Function(SignerRole role) copyOf;

  /// Called once the server has recorded the signature.
  final void Function(BuildContext context, SignatureReceipt receipt) onSigned;

  /// Opens the report form; the link is hidden without it.
  final void Function(BuildContext context, SignatureRequest request)? onReport;

  @override
  ConsumerState<DeclarationSignScreen> createState() => _DeclarationSignScreenState();
}

class _DeclarationSignScreenState extends ConsumerState<DeclarationSignScreen> {
  final SignaturePadController _pad = SignaturePadController();
  final ScrollController _scroll = ScrollController();
  late final Timer _clockTimer;

  /// Version the signer is looking at.
  SignatureRequest? _shown;
  bool _consent = false;
  bool _cleared = false;
  bool _submitting = false;
  bool _changed = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _clockTimer = Timer.periodic(const Duration(seconds: 10), (_) {
      if (mounted && !_submitting) setState(() {});
    });
    _pad.addListener(_onInk);
  }

  @override
  void dispose() {
    _clockTimer.cancel();
    _pad
      ..removeListener(_onInk)
      ..dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _onInk() => setState(() {});

  /// Drops everything that belonged to another version or drawing.
  void _reset() {
    _consent = false;
    _error = null;
    if (_pad.isNotEmpty) _pad.clear();
  }

  void _onFeed(Feed<SignatureRequest>? feed) {
    final next = feed?.data;
    if (next == null) return;
    final before = _shown;
    setState(() {
      if (before != null && !before.bindsLike(next)) {
        if (_consent || _pad.isNotEmpty || _cleared) _changed = true;
        _cleared = false;
        _reset();
        _toTop();
      }
      _shown = next;
    });
  }

  void _toTop() => WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients) _scroll.jumpTo(0);
      });

  void _clear() => setState(() {
        _pad.clear();
        _consent = false;
        _error = null;
        _cleared = true;
      });

  Future<void> _confirm(SignatureRequest request) async {
    final signedAt = ref.read(clockProvider)();
    setState(() {
      _submitting = true;
      _error = null;
      _changed = false;
    });
    try {
      final ink = await _pad.export(inkColour: SignaturePad.ink, strokeWidth: SignaturePad.strokeWidth);
      final receipt = await ref.read(signingRepositoryProvider).sign(request, ink, signedAt: signedAt);
      ref
        ..invalidate(jobSignaturesProvider(widget.jobId))
        ..invalidate(signatureRequestProvider(widget.requestId));
      if (!mounted) return;
      _pad.clear();
      widget.onSigned(context, receipt);
    } on SignatureTooLargeException {
      if (mounted) setState(() => _error = 'This signature is too detailed to send. Clear it and sign again.');
    } on ApiError catch (error) {
      if (mounted) _refused(error);
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  void _refused(ApiError error) {
    switch (error.code) {
      case 'DOCUMENT_CHANGED':
        setState(() {
          _reset();
          _changed = true;
        });
        _toTop();
        ref.invalidate(signatureRequestProvider(widget.requestId));
      case 'ALREADY_SIGNED':
        _reset();
        ref.invalidate(signatureRequestProvider(widget.requestId));
      case 'CREDENTIAL_INVALID':
        setState(() => _error =
            "Your accreditation can't be verified for this job date. Contact your administrator.");
      default:
        // Without an answer the drawing is kept; the next attempt is
        // recognised by the server if this one did arrive.
        setState(() => _error = error.refusedByApi
            ? error.userMessage
            : "Your signature wasn't confirmed. Check your connection and try again.");
    }
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(signatureRequestProvider(widget.requestId), (_, next) => _onFeed(next.value));
    refreshOnReconnect(ref, signatureRequestProvider(widget.requestId));
    final feed = ref.watch(signatureRequestProvider(widget.requestId)).value;
    final request = _shown ??= feed?.data;

    if (request == null) {
      final error = feed?.error;
      return ScreenScaffold(
        header: AppHeader(title: 'Declaration', onBack: () => _back(context), trailing: HelpButton(jobId: widget.jobId)),
        body: ScreenBody(
          content: [
            if (error == null)
              const SkeletonPanel(semanticLabel: 'Loading declaration')
            else
              FeedProblem(
                error: error,
                failureTitle: "We couldn't load this declaration",
                onRetry: () => ref.invalidate(signatureRequestProvider(widget.requestId)),
              ),
          ],
        ),
      );
    }

    if (_cleared) {
      return SignatureClearedView(
        subtitle: '${request.jobNumber} / Declaration v${request.declarationVersion}',
        message: 'You have cleared the signature. Review the declaration before signing again.',
        returnLabel: 'Return to declaration',
        onReturn: () {
          setState(() => _cleared = false);
          _toTop();
        },
      );
    }
    return _declaration(context, request, feed);
  }

  void _back(BuildContext context) => goBack(context, fallback: Routes.signatures(widget.jobId));

  Widget _declaration(BuildContext context, SignatureRequest request, Feed<SignatureRequest>? feed) {
    final copy = widget.copyOf(request.role);
    final time = SiteTime(request.timezone);
    final muted = SolaraTokens.of(context).muted;
    final signed = request.status == SignatureStatus.signed;
    final replaced = request.status == SignatureStatus.invalidated;
    final readOnly = signed || replaced || !request.canSign;
    final unconfirmed = ref.watch(signatureUnconfirmedProvider(widget.requestId)).value ?? false;
    final online = ref.watch(isOnlineProvider) && !(feed?.isOffline ?? false);
    final confirmed = feed != null && !feed.refreshing && feed.error == null;
    final blocked = request.blockedReason;
    final ready = _consent && _pad.hasEnoughInk(request.minInk) && confirmed && !_submitting;
    final now = ref.read(clockProvider)();
    String stamp(DateTime at) =>
        copy.longDate ? '${time.longDate(at)} • ${time.timeWithZone(at)}' : time.dateTime(at);
    final report = widget.onReport;

    return ScreenScaffold(
      header: AppHeader(
        title: copy.title,
        onBack: () => _back(context),
        trailing: HelpButton(jobId: widget.jobId),
      ),
      body: ScreenBody(
        controller: _scroll,
        content: [
          ScreenTitle(
            title: request.signerName,
            subtitle: '${request.roleLabel} / ${request.jobNumber} / v${request.declarationVersion}',
          ),
          if (_changed && !replaced)
            AlertBox(
              key: const Key('declaration.changed'),
              tone: Tone.red,
              icon: LucideIcons.circleAlert,
              message: 'This declaration changed while you were reviewing. Review version '
                  'v${request.declarationVersion} before signing.',
              liveRegion: true,
            ),
          if (feed?.error case final error? when !feed!.isOffline)
            FeedProblem(
              error: error,
              failureTitle: "We couldn't check this declaration",
              onRetry: () => ref.invalidate(signatureRequestProvider(widget.requestId)),
            ),
          if (signed)
            Align(
              alignment: Alignment.centerLeft,
              child: Pill(
                key: const Key('declaration.signed'),
                label: request.signedAt == null ? 'Signed' : 'Signed ${time.dateTime(request.signedAt!)}',
                tone: Tone.green,
                icon: LucideIcons.circleCheck,
              ),
            ),
          if (replaced) ReplacedDeclarationAlert(request: request),
          if (unconfirmed && confirmed && !readOnly && !_submitting && _error == null)
            const AlertBox(
              key: Key('declaration.unconfirmed'),
              tone: Tone.yellow,
              icon: LucideIcons.clock3,
              title: "Your last signature wasn't confirmed",
              message: 'The server has not recorded it. Review the declaration and sign again.',
            ),
          if (!signed && !replaced && !request.canSign)
            AlertBox(
              key: const Key('declaration.blocked'),
              tone: Tone.red,
              icon: LucideIcons.circleAlert,
              title: "You can't sign this declaration",
              message: blocked ?? 'Contact your administrator.',
            ),
          Panel(
            title: copy.panelTitle,
            children: [
              Text(request.declarationText, key: const Key('declaration.text')),
              const SizedBox(height: 8),
              Text('Wording v${request.wordingVersion}', style: TextStyle(fontSize: 12, color: muted)),
              const SizedBox(height: 2),
              Text(
                'Document hash ${request.documentHash}',
                key: const Key('declaration.hash'),
                style: TextStyle(fontSize: 11, color: muted),
              ),
            ],
          ),
          if (!readOnly) ...[
            ConsentRow(
              key: const Key('declaration.consent'),
              text: request.consentText,
              value: _consent,
              onChanged: _submitting ? null : (value) => setState(() => _consent = value),
            ),
            SignatureField(
              controller: _pad,
              onClear: _clear,
              timeLabel: stamp(now),
              enabled: !_submitting,
              errorText: _pad.isNotEmpty && !_pad.hasEnoughInk(request.minInk) ? 'Add your signature in the box.' : null,
            ),
          ],
          SignatureReports(jobId: widget.jobId, requestId: widget.requestId),
          if (_error case final error?)
            AlertBox(
              key: const Key('declaration.error'),
              tone: Tone.red,
              icon: LucideIcons.circleAlert,
              message: error,
              liveRegion: true,
            ),
        ],
        bottom: [
          if (!readOnly)
            PrimaryButton(
              key: const Key('declaration.confirm'),
              label: online ? 'Confirm signature' : FieldAction.professionalSignature.connectLabel!,
              icon: online ? LucideIcons.signature : LucideIcons.wifiOff,
              loading: _submitting,
              onPressed: online && ready ? () => unawaited(_confirm(request)) : null,
            ),
          if (isOpenRequest(request.status) && report != null)
            LinkButton(
              key: const Key('declaration.report'),
              label: copy.reportLabel,
              icon: LucideIcons.flag,
              onPressed: _submitting ? null : () => report(context, request),
            ),
        ],
      ),
    );
  }
}
