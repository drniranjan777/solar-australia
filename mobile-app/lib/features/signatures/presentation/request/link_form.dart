import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/network/api_error.dart';
import '../../../../core/signing/signing_models.dart';
import '../../../../core/signing/signing_providers.dart';
import '../../../../core/signing/signing_repository.dart';
import '../../../../core/sync/field_actions.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/server_clock.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../jobs/application/jobs_providers.dart';
import '../../domain/signature_text.dart';
import '../shared/form_fields.dart';
import '../shared/signature_navigation.dart';

/// Channel and lifetime of a signing link (M37). Contacts come from the
/// customer record and cannot be changed here.
class LinkForm extends ConsumerStatefulWidget {
  const LinkForm({super.key, required this.jobId, required this.options});

  final String jobId;
  final LinkOptions options;

  @override
  ConsumerState<LinkForm> createState() => _LinkFormState();
}

typedef _Problem = ({String? title, String message});

class _LinkFormState extends ConsumerState<LinkForm> {
  static const String _askOffice = 'Ask the office to update the customer.';

  String? _channel;
  int? _ttlHours;
  bool _sending = false;
  _Problem? _problem;

  /// When the options on screen were read. A link older than this is not a new one.
  late DateTime _readAt;

  LinkOptions get _options => widget.options;

  @override
  void initState() {
    super.initState();
    _applyOptions();
  }

  @override
  void didUpdateWidget(LinkForm old) {
    super.didUpdateWidget(old);
    if (!identical(old.options, _options)) _applyOptions();
  }

  /// Keeps a choice only while the server still offers it.
  void _applyOptions() {
    _readAt = ref.read(clockProvider)();
    bool offered(String? value) => _options.channels.any((c) => c.available && c.value == value);
    if (!offered(_channel)) _channel = offered(_options.defaultChannel) ? _options.defaultChannel : null;
    if (!_options.ttlHours.contains(_ttlHours)) {
      _ttlHours = _options.ttlHours.contains(_options.defaultTtlHours) ? _options.defaultTtlHours : null;
    }
  }

  Future<bool> _confirmReplacement(ActiveSigningLink link) {
    final sentAt = link.sentAt;
    return showConfirmDialog(
      context,
      title: 'Send a new link?',
      message: link.isHandover
          ? 'The signing session that is open on a phone will end.'
          : sentAt == null
              ? 'The link sent earlier will stop working.'
              : 'The link sent ${dayAndTime(SiteTime(_options.timezone), sentAt)} will stop working.',
      confirmLabel: 'Send new link',
    );
  }

  Future<void> _send(String channel, int ttlHours) async {
    final active = _options.activeLink;
    if (active != null && !await _confirmReplacement(active)) return;
    if (!mounted) return;
    setState(() {
      _sending = true;
      _problem = null;
    });
    final repository = ref.read(signingRepositoryProvider);
    Future<SentLink> send() => repository.sendLink(
          widget.jobId,
          signatureRequestId: _options.signatureRequestId,
          channel: channel,
          ttlHours: ttlHours,
        );
    try {
      var link = await send();
      // The answer to an earlier attempt that was lost: that link is the one
      // the user just chose to replace, or it no longer works.
      if (link.sentAt.isBefore(_readAt)) link = await send();
      if (!mounted) return;
      ref.invalidate(jobSignaturesProvider(widget.jobId));
      showAppSnackBar(context, sentLinkText(link));
      backToSignatures(context, widget.jobId);
    } on ApiError catch (error) {
      if (!mounted) return;
      setState(() => _problem = _problemOf(error));
      if (error.refusedByApi) {
        ref
          ..invalidate(linkOptionsProvider(widget.jobId))
          ..invalidate(jobSignaturesProvider(widget.jobId));
      }
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  static _Problem _problemOf(ApiError error) {
    const failed = "We couldn't send the link";
    if (!error.fromApi) {
      return (
        title: "We couldn't confirm that the link was sent",
        message: 'Check your connection and try again. The customer does not get the same link twice.',
      );
    }
    final reference = error.requestId;
    return switch (error.code) {
      'CUSTOMER_LOCKED' => (
          title: 'Customer signing locked',
          message: waitingForText(waitingForOf(error.details)) ?? error.userMessage,
        ),
      'DOCUMENT_CHANGED' => (
          title: 'Declaration updated',
          message: 'The new version needs new professional signatures first.',
        ),
      'ALREADY_SIGNED' => (title: failed, message: 'The customer has already signed this declaration.'),
      // The server names the limit; it is not about attempts per minute.
      _ when error.statusCode == 429 && error.message.isNotEmpty => (title: failed, message: error.message),
      _ when error.refusedByApi => (title: failed, message: error.userMessage),
      _ => (title: failed, message: reference == null ? 'Try again.' : 'Try again. Reference $reference.'),
    };
  }

  List<Widget> _fields() {
    final options = _options;
    final channel = _channel;
    final ttlHours = _ttlHours;
    final email = options.recipientEmail;
    final mobile = options.recipientMobile;
    return [
      SelectField<String>(
        key: ValueKey(('channel', channel)),
        fieldKey: const Key('link.channel'),
        label: 'Delivery channel',
        value: channel,
        options: [
          for (final c in options.channels)
            (
              value: c.value,
              label: c.available ? c.label : '${c.label} (${c.unavailableReason ?? 'not available'})',
              enabled: c.available,
            ),
        ],
        onChanged: _sending ? null : (value) => setState(() => _channel = value),
        errorText: options.channels.any((c) => c.available) ? null : 'No channel is available. $_askOffice',
      ),
      if (channel != 'sms')
        ReadOnlyField(label: 'Email', value: email, errorText: email == null ? 'No email on record. $_askOffice' : null),
      if (channel != 'email')
        ReadOnlyField(
          label: 'Mobile',
          value: mobile,
          errorText: mobile == null ? 'No mobile on record. $_askOffice' : null,
        ),
      SelectField<int>(
        key: ValueKey(('expiry', ttlHours)),
        fieldKey: const Key('link.expiry'),
        label: 'Expires after',
        value: ttlHours,
        options: [for (final h in options.ttlHours) (value: h, label: linkLifetime(h), enabled: true)],
        onChanged: _sending ? null : (value) => setState(() => _ttlHours = value),
        errorText: options.ttlHours.isEmpty ? 'No link lifetimes are configured. Contact the office.' : null,
      ),
      const AlertBox(
        tone: Tone.blue,
        icon: LucideIcons.info,
        title: 'One-time access',
        message: 'Sending a new link revokes the previous link. The customer sees only their installation and '
            'declaration.',
      ),
      if (options.activeLink case final active? when !active.isHandover)
        Text(
          'Current link expires ${dayAndTime(SiteTime(options.timezone), active.expiresAt)}.',
          key: const Key('link.active'),
          style: TextStyle(fontSize: 12, color: SolaraTokens.of(context).muted),
        ),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final options = _options;
    final online = ref.watch(isOnlineProvider);
    final signed = options.status == SignatureStatus.signed;
    final channel = _channel;
    final ttlHours = _ttlHours;
    final ready = online && options.unlocked && !_sending;
    return ScreenBody(
      content: [
        ScreenTitle(
          title: 'Invite ${options.recipientName}',
          subtitle: '${options.jobNumber} / Declaration v${options.declarationVersion}',
        ),
        if (_problem case final problem?)
          AlertBox(
            key: const Key('link.problem'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            title: problem.title,
            message: problem.message,
            liveRegion: true,
          ),
        if (signed)
          const AlertBox(
            key: Key('link.signed'),
            tone: Tone.green,
            icon: LucideIcons.circleCheck,
            title: 'The customer has signed',
            message: 'No link is needed for this declaration.',
          )
        else ...[
          if (!options.unlocked)
            AlertBox(
              key: const Key('link.locked'),
              tone: Tone.neutral,
              icon: LucideIcons.lock,
              title: 'Customer signing locked',
              message: waitingForText(options.waitingFor) ?? options.lockReason ?? 'Contact the office.',
            ),
          ..._fields(),
        ],
      ],
      bottom: [
        if (!signed)
          PrimaryButton(
            key: const Key('link.send'),
            label: online ? 'Send secure link' : FieldAction.signingLink.connectLabel!,
            icon: online ? LucideIcons.send : LucideIcons.wifiOff,
            loading: _sending,
            onPressed: ready && channel != null && ttlHours != null ? () => unawaited(_send(channel, ttlHours)) : null,
          ),
      ],
    );
  }
}
