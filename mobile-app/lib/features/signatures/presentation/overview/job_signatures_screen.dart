import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/feed_repository.dart';
import '../../../../core/network/api_error.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/signing/customer_mode.dart';
import '../../../../core/signing/signing_models.dart';
import '../../../../core/signing/signing_providers.dart';
import '../../../../core/signing/signing_repository.dart';
import '../../../../core/sync/field_actions.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/server_clock.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../jobs/application/jobs_providers.dart';
import '../../../jobs/presentation/shared/help_button.dart';
import '../../application/signatures_providers.dart';
import '../../domain/signature_text.dart';
import '../shared/saved_copy_notice.dart';
import '../shared/signature_reports.dart';
import 'customer_signing_alert.dart';
import 'signer_row.dart';

/// M17 — Signatures: who has signed the current declaration, and the start of
/// customer signing. The server decides the order.
class JobSignaturesScreen extends ConsumerStatefulWidget {
  const JobSignaturesScreen({super.key, required this.jobId});

  final String jobId;

  @override
  ConsumerState<JobSignaturesScreen> createState() => _JobSignaturesScreenState();
}

class _JobSignaturesScreenState extends ConsumerState<JobSignaturesScreen> {
  JobSignatures? _before;

  /// Version of a declaration that replaced one with signatures.
  int? _replacedBy;
  bool _starting = false;
  String? _error;

  String get _jobId => widget.jobId;

  void _refresh() => ref.invalidate(jobSignaturesProvider(_jobId));

  void _onFeed(Feed<JobSignatures>? feed) {
    final next = feed?.data;
    if (next == null) return;
    final before = _before;
    _before = next;
    final version = next.declarationVersion;
    final old = before?.declarationVersion;
    if (version != null && old != null && version > old && before!.signedCount > 0) {
      setState(() => _replacedBy = version);
    }
  }

  /// Own request only. The designer reviews the design first.
  void _openOwn(JobSigner signer) => unawaited(context.push(
        signer.role == SignerRole.designer ? Routes.designReview(_jobId) : Routes.declaration(_jobId, signer.requestId!),
      ));

  Future<void> _handOver(JobSignatures signatures, String requestId) async {
    final customer = signatures.customer;
    final link = customer.activeLink;
    final sentAt = link?.sentAt;
    final confirmed = await showConfirmDialog(
      context,
      title: 'Hand the device to ${customer.name ?? 'the customer'}?',
      message: [
        'The app locks to the signing view until you unlock it.',
        if (link != null && !link.isHandover)
          sentAt == null
              ? 'The link sent earlier will stop working.'
              : 'The link sent ${dayAndTime(SiteTime(signatures.timezone), sentAt)} will stop working.',
      ].join(' '),
      confirmLabel: 'Start handover',
    );
    if (!confirmed || !mounted) return;
    setState(() {
      _starting = true;
      _error = null;
    });
    try {
      // The router leaves this screen by itself once the app is locked.
      await ref.read(customerModeProvider.notifier).start(jobId: _jobId, requestId: requestId);
    } on ApiError catch (error) {
      if (!mounted) return;
      setState(() => _error = _handoverProblem(error));
      if (error.refusedByApi) _refresh();
    } finally {
      if (mounted) setState(() => _starting = false);
    }
  }

  static String _handoverProblem(ApiError error) => switch (error.code) {
        'CUSTOMER_LOCKED' =>
          'Customer signing is locked. ${waitingForText(waitingForOf(error.details)) ?? error.userMessage}',
        'ALREADY_SIGNED' => 'The customer has already signed this declaration.',
        'DOCUMENT_CHANGED' => 'The declaration was updated. Check the signatures before handing over the device.',
        _ when !error.fromApi => "Customer signing wasn't started. Check your connection and try again.",
        _ => error.userMessage,
      };

  @override
  Widget build(BuildContext context) {
    final provider = jobSignaturesProvider(_jobId);
    ref.listen(provider, (_, next) => _onFeed(next.value));
    refreshOnReconnect(ref, provider);
    final feed = ref.watch(provider).value;
    final signatures = feed?.data;
    final error = feed?.error;
    return ScreenScaffold(
      header: AppHeader(
        title: 'Signatures',
        onBack: () => goBack(context, fallback: Routes.checklist(_jobId)),
        trailing: HelpButton(jobId: _jobId),
      ),
      body: ScreenBody(
        onRefresh: () async {
          _refresh();
          await ref.read(provider.future);
        },
        content: [
          if (signatures != null)
            ..._content(feed!, signatures)
          else if (error != null)
            FeedProblem(error: error, failureTitle: "We couldn't load the signatures", onRetry: _refresh)
          else
            const SkeletonPanel(lines: 4, semanticLabel: 'Loading signatures'),
          SignatureReports(jobId: _jobId),
        ],
        bottom: signatures == null ? const [] : _actions(feed!, signatures),
      ),
    );
  }

  List<Widget> _content(Feed<JobSignatures> feed, JobSignatures signatures) {
    final time = SiteTime(signatures.timezone);
    final version = signatures.declarationVersion;
    final own = signatures.ownRequest;
    return [
      ScreenTitle(
        title: version == null ? 'No declaration yet' : 'Declaration v$version',
        subtitle: version == null
            ? signatures.jobNumber
            : '${signatures.jobNumber} / ${signatures.signedCount} of ${signatures.requiredCount} signatures',
      ),
      if (feed.error != null) SavedCopyNotice(feed: feed, time: time, onRetry: _refresh),
      if (_replacedBy case final replaced?)
        AlertBox(
          key: const Key('signatures.updated'),
          tone: Tone.red,
          icon: LucideIcons.circleAlert,
          title: 'Declaration updated to v$replaced',
          message: 'Earlier signatures must be repeated.',
          liveRegion: true,
        ),
      if (own != null)
        AlertBox(
          key: const Key('signatures.own'),
          tone: Tone.blue,
          icon: LucideIcons.signature,
          title: 'Your signature is needed',
          message: own.role == SignerRole.designer
              ? 'Review the design, then sign your declaration.'
              : 'Review and sign the ${own.roleLabel.toLowerCase()} declaration.',
          onTap: () => _openOwn(own),
        ),
      if (signatures.signers.isEmpty)
        const EmptyPanel(
          title: 'No signatures to collect',
          message: 'The office has not issued a declaration for this job.',
          icon: LucideIcons.signature,
        )
      else
        Panel(
          divided: true,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 5),
          children: [
            for (final (index, signer) in signatures.signers.indexed)
              SignerRow(
                key: Key('signer.${signer.role.name}.$index'),
                signer: signer,
                time: time,
                now: ref.read(clockProvider)(),
                onOpenOwn: signer.isCurrentUser && signer.requestId != null ? () => _openOwn(signer) : null,
              ),
          ],
        ),
      CustomerSigningAlert(signatures: signatures, canRequest: ref.watch(canRequestSignaturesProvider)),
      if (_error case final error?)
        AlertBox(
          key: const Key('signatures.error'),
          tone: Tone.red,
          icon: LucideIcons.circleAlert,
          message: error,
          liveRegion: true,
        ),
    ];
  }

  List<Widget> _actions(Feed<JobSignatures> feed, JobSignatures signatures) {
    final customer = signatures.customer;
    final requestId = customer.requestId;
    if (signatures.customerSigned || requestId == null || !ref.watch(canRequestSignaturesProvider)) return const [];
    final online = ref.watch(isOnlineProvider) && !feed.isOffline;
    final enabled = online && customer.unlocked && !_starting;
    final link = customer.activeLink;
    final resend = link != null && !link.isHandover;
    return [
      PrimaryButton(
        key: const Key('signatures.handover'),
        label: online ? 'Hand over to customer' : FieldAction.customerHandover.connectLabel!,
        icon: online ? LucideIcons.smartphone : LucideIcons.wifiOff,
        loading: _starting,
        onPressed: enabled ? () => unawaited(_handOver(signatures, requestId)) : null,
      ),
      SecondaryButton(
        key: const Key('signatures.sendLink'),
        label: !online
            ? FieldAction.signingLink.connectLabel!
            : resend
                ? 'Resend secure link'
                : 'Send secure link',
        icon: online ? LucideIcons.mail : LucideIcons.wifiOff,
        onPressed: enabled ? () => unawaited(context.push(Routes.requestSignature(_jobId))) : null,
      ),
      if (resend)
        Text(
          'Current link expires ${dayAndTime(SiteTime(signatures.timezone), link.expiresAt)}. '
          'Sending a new link cancels it.',
          key: const Key('signatures.activeLink'),
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 12, color: SolaraTokens.of(context).muted),
        ),
    ];
  }
}
