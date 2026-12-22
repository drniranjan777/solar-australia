import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/feed_repository.dart';
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/models/field_feeds.dart';
import '../../../../core/platform/external_apps.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../auth/application/auth_controller.dart';
import '../../application/jobs_providers.dart';
import '../../domain/checklist_rows.dart';
import '../../domain/job_text.dart';
import '../shared/app_sheet.dart';
import '../shared/help_button.dart';
import '../shared/job_gate.dart';

/// M33 — Site contacts. Numbers appear only when the server sends them.
class ContactsScreen extends ConsumerWidget {
  const ContactsScreen({super.key, required this.jobId});

  final String jobId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final feed = ref.watch(contactsFeedProvider(jobId)).value ?? const Feed<JobContacts>(refreshing: true);
    void reload() => ref.invalidate(contactsFeedProvider(jobId));
    final contacts = feed.data;
    final error = feed.error;

    final view = ref.watch(jobViewProvider(jobId)).value;

    final ScreenParts parts;
    if (view != null && isLockedRecord(view.job)) {
      // The office closed the job, so its contacts are no longer shared.
      parts = (
        content: const [
          AlertBox(
            key: Key('contacts.locked'),
            tone: Tone.neutral,
            icon: LucideIcons.lock,
            title: 'This job is closed',
            message: 'Contact details are available only while the work is open. Contact your office instead.',
            liveRegion: true,
          ),
        ],
        bottom: [
          PrimaryButton(label: 'Back to jobs', icon: LucideIcons.briefcase, onPressed: () => context.go(Routes.jobs)),
        ],
      );
    } else if (contacts != null) {
      parts = (
        content: [
          ScreenTitle(
            title: contacts.jobName ?? contacts.jobNumber,
            subtitle: [
              contacts.jobNumber,
              [contacts.suburb, contacts.state].nonNulls.join(', '),
            ].where((s) => s.isNotEmpty).join(' • '),
          ),
          if (error != null)
            OfflineNotice(
              updatedLabel: ref.watch(companyTimeProvider).timeWithZone(feed.fetchedAt!),
              error: error,
            ),
          _CustomerPanel(jobId: jobId, contacts: contacts),
          _TeamPanel(jobId: jobId, contacts: contacts),
          const AlertBox(
            tone: Tone.blue,
            icon: LucideIcons.info,
            title: 'Use for this job only',
            message: 'Contact details are available while you are assigned to the installation.',
          ),
        ],
        bottom: const [],
      );
    } else if (error == null) {
      parts = (content: const [SkeletonPanel(lines: 4, semanticLabel: 'Loading contacts')], bottom: const []);
    } else if (error.statusCode == 404) {
      parts = (
        content: const [
          AlertBox(
            key: Key('job.removed'),
            tone: Tone.yellow,
            icon: LucideIcons.userX,
            title: "You're no longer assigned to this job",
            message: 'Contact details are available only while you are assigned.',
            liveRegion: true,
          ),
        ],
        bottom: [
          PrimaryButton(label: 'Back to jobs', icon: LucideIcons.briefcase, onPressed: () => context.go(Routes.jobs)),
        ],
      );
    } else if (error.isNetworkProblem) {
      parts = (
        content: [
          AlertBox(
            key: const Key('contacts.offline'),
            tone: Tone.yellow,
            icon: LucideIcons.wifiOff,
            title: 'Contacts need a connection',
            message: 'Connect once to save the contacts of this job on your device.',
            action: Align(
              alignment: Alignment.centerLeft,
              child: LinkButton(label: 'Retry', icon: LucideIcons.refreshCw, onPressed: reload),
            ),
          ),
        ],
        bottom: const [],
      );
    } else {
      parts = (
        content: [FeedProblem(error: error, failureTitle: "Couldn't load contacts.", onRetry: reload)],
        bottom: const [],
      );
    }

    return ScreenScaffold(
      header: AppHeader(
        title: 'Site contacts',
        onBack: () => goBack(context, fallback: Routes.job(jobId)),
        trailing: HelpButton(jobId: jobId),
      ),
      body: ScreenBody(
        onRefresh: () async {
          reload();
          await ref.read(contactsFeedProvider(jobId).future);
        },
        content: parts.content,
        bottom: parts.bottom,
      ),
    );
  }
}

/// Opens the dialler; shows the number when the device cannot call.
Future<void> callContact(BuildContext context, WidgetRef ref, {required String name, required ContactPhone phone}) async {
  final opened = await ref.read(externalAppsProvider).dial(phone.e164);
  if (opened || !context.mounted) return;
  await showAppSheet<void>(
    context,
    title: 'Call $name',
    children: (_) => [
      const Text("This device can't place calls. Use another phone and dial:"),
      Panel(children: [Text(phone.display, style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w700))]),
    ],
  );
}

/// Opens a new text message; shows the number when the device cannot send one.
Future<void> messageContact(BuildContext context, WidgetRef ref, {required String name, required ContactPhone phone}) async {
  final opened = await ref.read(externalAppsProvider).message(phone.e164);
  if (opened || !context.mounted) return;
  await showAppSheet<void>(
    context,
    title: 'Message $name',
    children: (_) => [
      const Text("This device can't send text messages. Use another phone and write to:"),
      Panel(children: [Text(phone.display, style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w700))]),
    ],
  );
}

class _CustomerPanel extends ConsumerWidget {
  const _CustomerPanel({required this.jobId, required this.contacts});

  final String jobId;
  final JobContacts contacts;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final name = contacts.customerName;
    final phone = contacts.customerPhone;
    // Tells a withheld number apart from one that was never recorded.
    final shared = ref.watch(jobViewProvider(jobId)).value?.job.permissions.canSeeContacts ?? true;
    return Panel(
      title: 'Customer',
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
      children: [
        if (name == null)
          const Padding(padding: EdgeInsets.only(bottom: 12), child: Text('No customer is recorded for this job.'))
        else if (phone == null)
          ListItemRow(
            leading: const Mark(icon: LucideIcons.userRound, tone: Tone.neutral),
            title: name,
            subtitle: shared ? 'No phone number on record' : "Contact details aren't shared with your role.",
          )
        else
          ListItemRow(
            key: const Key('contacts.customer'),
            leading: const Mark(icon: LucideIcons.phone, tone: Tone.blue),
            title: name,
            subtitle: phone.display,
            trailing: const Pill(label: 'Call', tone: Tone.blue, icon: LucideIcons.phone),
            semanticLabel: 'Call $name, ${phone.display}',
            onTap: () => callContact(context, ref, name: name, phone: phone),
          ),
      ],
    );
  }
}

class _TeamPanel extends ConsumerWidget {
  const _TeamPanel({required this.jobId, required this.contacts});

  final String jobId;
  final JobContacts contacts;

  static IconData _iconFor(String roleLabel) => switch (contactOrder(roleLabel)) {
        0 => LucideIcons.wrench,
        1 => LucideIcons.pencilRuler,
        2 => LucideIcons.zap,
        _ => LucideIcons.hardHat,
      };

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    final me = auth is AuthSignedIn ? auth.me.user.id : null;
    final office = contacts.companyContact;
    final team = contacts.team.where((p) => p.userId != me && p.userId != office?.userId).toList()
      ..sort((a, b) => contactOrder(a.roleLabel).compareTo(contactOrder(b.roleLabel)));
    final people = [
      if (office != null && office.userId != me) (person: office, icon: LucideIcons.userRound),
      for (final person in team) (person: person, icon: _iconFor(person.roleLabel)),
    ];
    return Panel(
      title: 'Team',
      divided: true,
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
      children: [
        if (people.isEmpty)
          const Padding(padding: EdgeInsets.only(bottom: 12), child: Text('Nobody else is assigned to this job.')),
        for (final (:person, :icon) in people)
          ListItemRow(
            key: Key('contact.${person.userId}'),
            leading: Mark(icon: icon),
            title: person.name,
            subtitle: person.roleLabel,
            onTap: () => _showPerson(context, ref, person),
          ),
      ],
    );
  }

  Future<void> _showPerson(BuildContext context, WidgetRef ref, ContactPerson person) {
    final phone = person.phone;
    final due = person.dueAt;
    final facts = [
      if (person.assignmentSummary.isNotEmpty)
        KeyValueRow(label: 'Assigned work', value: person.assignmentSummary.join(', ')),
      if (due != null)
        KeyValueRow(label: 'Due', value: ref.read(jobTimeProvider(jobId)).dateTime(due, year: false)),
      if (phone != null) KeyValueRow(label: 'Phone', value: phone.display),
    ];
    return showAppSheet<void>(
      context,
      title: person.name,
      children: (sheetContext) => [
        Text(person.isLead ? '${person.roleLabel} • Lead' : person.roleLabel),
        if (facts.isNotEmpty) Panel(divided: true, children: facts),
        if (phone == null)
          const AlertBox(tone: Tone.neutral, icon: LucideIcons.info, message: 'Contact through the office.')
        else
          ButtonPair(
            first: SecondaryButton(
              key: const Key('contact.message'),
              label: 'Message',
              icon: LucideIcons.messageSquare,
              onPressed: () {
                Navigator.of(sheetContext).pop();
                messageContact(context, ref, name: person.name, phone: phone);
              },
            ),
            second: PrimaryButton(
              key: const Key('contact.call'),
              label: 'Call',
              icon: LucideIcons.phone,
              onPressed: () {
                Navigator.of(sheetContext).pop();
                callContact(context, ref, name: person.name, phone: phone);
              },
            ),
          ),
      ],
    );
  }
}
