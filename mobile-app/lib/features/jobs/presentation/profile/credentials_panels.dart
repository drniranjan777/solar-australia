import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/feed_repository.dart';
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/models/field_profile.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/utils/formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../application/jobs_providers.dart';

/// M24 "Credentials": one panel per credential, read only. A copy that could
/// not be refreshed says how old it is.
List<Widget> credentialPanels(WidgetRef ref) {
  final feed = ref.watch(fieldProfileProvider).value ?? const Feed<FieldProfile>(refreshing: true);
  final profile = feed.data;
  final error = feed.error;
  if (profile == null) {
    return [
      if (error == null)
        const SkeletonPanel(semanticLabel: 'Loading credentials')
      else
        FeedProblem(
          key: const Key('profile.credentials.problem'),
          error: error,
          failureTitle: "Couldn't load your credentials.",
          onRetry: () => ref.invalidate(fieldProfileProvider),
        ),
    ];
  }
  return [
    if (error != null && feed.fetchedAt != null && !feed.isOffline)
      OfflineNotice(
        updatedLabel: ref.watch(companyTimeProvider).timeWithZone(feed.fetchedAt!),
        error: error,
      ),
    if (profile.credentials.isEmpty)
      Panel(
        key: const Key('profile.credentials.none'),
        title: 'Credentials',
        children: [
          Text(
            profile.credentialsRequired
                ? 'No credentials are recorded for you. Contact your administrator.'
                : 'No credentials required for your role',
          ),
        ],
      ),
    for (final (i, credential) in profile.credentials.indexed)
      Panel(
        key: Key('credential.${credential.credentialId}'),
        title: i == 0 ? 'Credentials' : 'Other credential',
        trailing: credentialPill(credential.status),
        divided: true,
        children: [
          KeyValueRow(label: 'Type', value: credential.typeLabel),
          KeyValueRow(label: 'Number', value: credential.number),
          if (credential.scopeLabel != null) KeyValueRow(label: 'Scope', value: credential.scopeLabel!),
          if (credential.state != null) KeyValueRow(label: 'State', value: credential.state!),
          if (credential.validTo != null)
            KeyValueRow(label: 'Valid to', value: Formatters.date(credential.validTo!)),
        ],
      ),
  ];
}

Pill credentialPill(CredentialStatus status) => switch (status) {
      CredentialStatus.verified => const Pill(label: 'Verified', tone: Tone.green, icon: LucideIcons.circleCheck),
      CredentialStatus.expiring => const Pill(label: 'Expires soon', tone: Tone.yellow, icon: LucideIcons.clock3),
      CredentialStatus.expired => const Pill(label: 'Expired', tone: Tone.red, icon: LucideIcons.circleAlert),
      CredentialStatus.pending =>
        const Pill(label: 'Pending verification', tone: Tone.yellow, icon: LucideIcons.clock3),
      CredentialStatus.rejected => const Pill(label: 'Rejected', tone: Tone.red, icon: LucideIcons.circleX),
      CredentialStatus.unknown => const Pill(label: 'Recorded', tone: Tone.neutral, icon: LucideIcons.circle),
    };
