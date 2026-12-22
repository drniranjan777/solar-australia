import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/capture/check_in_service.dart';
import '../../../../core/capture/location_gateway.dart';
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/models/job_package.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';

/// Asks for the reason and note of a site review and saves the request.
/// Returns true once it is in the queue.
Future<bool> showSiteReviewSheet(
  BuildContext context, {
  required JobPackage package,
  required String arrivalId,
  required LocationSnapshot location,
}) async =>
    await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (context) => _SiteReviewForm(package: package, arrivalId: arrivalId, location: location),
    ) ??
    false;

extension on SiteReviewReason {
  String get label => switch (this) {
        SiteReviewReason.pinIncorrect => 'Site pin is in the wrong place',
        SiteReviewReason.gpsUnreliable => 'GPS is unreliable at this site',
        SiteReviewReason.other => 'Other',
      };
}

class _SiteReviewForm extends ConsumerStatefulWidget {
  const _SiteReviewForm({required this.package, required this.arrivalId, required this.location});

  final JobPackage package;
  final String arrivalId;

  /// Reading at the moment the form was opened; it is the one being disputed.
  final LocationSnapshot location;

  @override
  ConsumerState<_SiteReviewForm> createState() => _SiteReviewFormState();
}

class _SiteReviewFormState extends ConsumerState<_SiteReviewForm> {
  final TextEditingController _note = TextEditingController();
  SiteReviewReason? _reason;
  bool _submitted = false;
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  String? get _reasonError => _submitted && _reason == null ? 'Choose a reason.' : null;

  String? get _noteError => _submitted && _note.text.trim().length < CheckInService.noteMinLength
      ? 'Describe the problem in at least ${CheckInService.noteMinLength} characters.'
      : null;

  Future<void> _send() async {
    setState(() {
      _submitted = true;
      _error = null;
    });
    final problem = _reasonError ?? _noteError;
    if (problem != null) return announce(context, problem);
    setState(() => _saving = true);
    try {
      await ref.read(checkInServiceProvider).requestSiteReview(
            package: widget.package,
            arrivalId: widget.arrivalId,
            reason: _reason!,
            note: _note.text,
            location: widget.location,
          );
      if (mounted) Navigator.of(context).pop(true);
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = 'The request could not be saved on this device. Try again.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tokens = SolaraTokens.of(context);
    return SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(18, 18, 18, 18 + MediaQuery.viewInsetsOf(context).bottom),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Semantics(header: true, child: Text('Request site review', style: theme.textTheme.titleMedium)),
          const SizedBox(height: 4),
          Text(
            'The office checks the site pin. Your GPS reading is sent as measured.',
            style: TextStyle(fontSize: 13, color: tokens.muted),
          ),
          const SizedBox(height: 12),
          Text('Reason', style: theme.textTheme.labelMedium),
          RadioGroup<SiteReviewReason>(
            groupValue: _reason,
            onChanged: (value) => setState(() => _reason = value),
            child: Column(
              children: [
                for (final reason in SiteReviewReason.values)
                  RadioListTile<SiteReviewReason>(
                    key: Key('review.${reason.name}'),
                    value: reason,
                    title: Text(reason.label, style: const TextStyle(fontSize: 14)),
                    contentPadding: EdgeInsets.zero,
                  ),
              ],
            ),
          ),
          if (_reasonError != null) Text(_reasonError!, style: TextStyle(fontSize: 12, color: tokens.danger)),
          const SizedBox(height: 12),
          FieldInput(
            label: 'Note',
            fieldKey: const Key('review.note'),
            controller: _note,
            minLines: 3,
            maxLines: 6,
            maxLength: CheckInService.noteMaxLength,
            showCounter: true,
            autocorrect: true,
            textCapitalization: TextCapitalization.sentences,
            onChanged: (_) => setState(() {}),
            hintText: 'What is wrong with the location?',
            errorText: _noteError,
          ),
          if (_error != null) ...[
            const SizedBox(height: 8),
            AlertBox(tone: Tone.red, icon: LucideIcons.circleAlert, message: _error, liveRegion: true),
          ],
          const SizedBox(height: 12),
          PrimaryButton(
            key: const Key('review.send'),
            label: 'Send request',
            icon: LucideIcons.flag,
            loading: _saving,
            onPressed: () => unawaited(_send()),
          ),
          const SizedBox(height: 8),
          SecondaryButton(label: 'Cancel', onPressed: _saving ? null : () => Navigator.of(context).pop(false)),
        ],
      ),
    );
  }
}
