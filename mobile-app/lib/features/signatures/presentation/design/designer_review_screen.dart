import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/documents/document_screen.dart';
import '../../../../core/field/feed_repository.dart';
import '../../../../core/issues/report_service.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/signing/signing_models.dart';
import '../../../../core/signing/signing_providers.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/utils/field_formatters.dart';
import '../../../../core/utils/formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../jobs/application/jobs_providers.dart';
import '../../../jobs/presentation/shared/help_button.dart';
import '../../application/signatures_providers.dart';
import '../../domain/signature_text.dart';
import '../shared/saved_copy_notice.dart';
import '../shared/signature_report_sheet.dart';
import '../shared/signature_reports.dart';

/// M25 — Designer review: the design figures and document the designer checks
/// before signing. No photos, serials or site details.
class DesignerReviewScreen extends ConsumerWidget {
  const DesignerReviewScreen({super.key, required this.jobId});

  final String jobId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final provider = designReviewProvider(jobId);
    refreshOnReconnect(ref, provider);
    void refresh() => ref.invalidate(provider);
    final feed = ref.watch(provider).value;
    final review = feed?.data;
    final error = feed?.error;
    return ScreenScaffold(
      header: AppHeader(
        title: 'Designer review',
        onBack: () => goBack(context, fallback: Routes.signatures(jobId)),
        trailing: HelpButton(jobId: jobId),
      ),
      body: ScreenBody(
        onRefresh: () async {
          refresh();
          await ref.read(provider.future);
        },
        content: [
          if (review != null)
            ..._content(feed!, review, ref.watch(jobTimeProvider(jobId)), refresh)
          else if (error == null)
            const SkeletonPanel(lines: 4, semanticLabel: 'Loading design review')
          else if (error.code == 'NOT_JOB_DESIGNER')
            const EmptyPanel(
              key: Key('design.notDesigner'),
              icon: LucideIcons.lock,
              title: 'Only the designer can open this',
              message: 'You are on this job in another role. Your own declaration is under Signatures.',
            )
          else
            FeedProblem(error: error, failureTitle: "We couldn't load the design review", onRetry: refresh),
        ],
        bottom: review == null ? const [] : _actions(context, ref, review),
      ),
    );
  }

  List<Widget> _content(Feed<DesignReview> feed, DesignReview review, SiteTime time, VoidCallback refresh) {
    final document = review.document;
    final requestId = review.signatureRequestId;
    return [
      _Designer(name: review.designerName, jobNumber: review.jobNumber),
      if (feed.error != null) SavedCopyNotice(feed: feed, time: time, onRetry: refresh),
      if (review.reSignRequired || review.status == SignatureStatus.invalidated)
        AlertBox(
          key: const Key('design.invalidated'),
          tone: Tone.red,
          icon: LucideIcons.circleAlert,
          title: 'Re-sign required',
          message: review.reSignRequired
              ? 'The job changed after you signed. Review the design again before you sign the new declaration.'
              : 'The job changed after this declaration was issued. Review the design again.',
        ),
      Panel(
        title: 'Design summary',
        divided: true,
        children: [
          KeyValueRow(label: 'PV array', value: review.pvArray),
          KeyValueRow(label: 'DC capacity', value: review.dcCapacity),
          KeyValueRow(label: 'Inverter', value: review.inverter),
          if (review.usableStorage case final storage?) KeyValueRow(label: 'Usable storage', value: storage),
          KeyValueRow(label: 'Plan revision', value: document?.versionLabel ?? 'Not uploaded'),
        ],
      ),
      if (document == null)
        const AlertBox(
          key: Key('design.noDocument'),
          tone: Tone.yellow,
          icon: LucideIcons.clock3,
          title: 'No design document yet',
          message: "The office hasn't uploaded the design for this job.",
        )
      else
        _DocumentTile(document: document, time: time),
      if (review.openMismatchReference case final reference?)
        AlertBox(
          key: const Key('design.mismatch'),
          tone: Tone.yellow,
          icon: LucideIcons.clock3,
          title: 'Mismatch reported • $reference',
          message: 'The office is checking it. Sign only when the design and the equipment match.',
        )
      else if (requestId == null)
        const AlertBox(
          key: Key('design.noRequest'),
          tone: Tone.neutral,
          icon: LucideIcons.lock,
          title: 'No declaration to sign yet',
          message: 'The office has not issued the designer declaration for this job.',
        )
      else if (review.status != SignatureStatus.signed)
        const AlertBox(
          tone: Tone.blue,
          icon: LucideIcons.info,
          title: 'Review this revision',
          message: 'Check the equipment against the design. Return discrepancies before signing.',
        ),
      if (requestId != null) SignatureReports(jobId: jobId, requestId: requestId),
    ];
  }

  List<Widget> _actions(BuildContext context, WidgetRef ref, DesignReview review) {
    final requestId = review.signatureRequestId;
    if (requestId == null) return const [];
    final signed = review.status == SignatureStatus.signed;
    final waiting = review.document == null && !signed;
    return [
      PrimaryButton(
        key: const Key('design.declaration'),
        label: signed
            ? 'View signed declaration'
            : waiting
                ? 'Waiting for design document'
                : 'Open designer declaration',
        icon: waiting ? LucideIcons.clock3 : LucideIcons.signature,
        onPressed: waiting ? null : () => unawaited(context.push(Routes.declaration(jobId, requestId))),
      ),
      if (isOpenRequest(review.status))
        SecondaryButton(
          key: const Key('design.report'),
          label: 'Report mismatch',
          icon: LucideIcons.flag,
          onPressed: () => unawaited(showSignatureReportSheet(
            context,
            ref,
            SignatureReportTarget(
              jobId: jobId,
              jobNumber: review.jobNumber,
              requestId: requestId,
              label: 'Designer review',
              title: 'Report mismatch',
              type: SignatureIssueType.designMismatch,
            ),
          )),
        ),
    ];
  }
}

class _Designer extends StatelessWidget {
  const _Designer({required this.name, required this.jobNumber});

  final String name;
  final String jobNumber;

  @override
  Widget build(BuildContext context) {
    final names = name.trim().split(RegExp(r'\s+'));
    return Row(
      children: [
        UserAvatar(initials: Formatters.initials(names.first, names.length > 1 ? names.last : null)),
        const SizedBox(width: 9),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Semantics(header: true, child: Text(name, style: const TextStyle(fontWeight: FontWeight.w700))),
              Text('Designer / $jobNumber', style: TextStyle(fontSize: 12, color: SolaraTokens.of(context).muted)),
            ],
          ),
        ),
      ],
    );
  }
}

class _DocumentTile extends StatelessWidget {
  const _DocumentTile({required this.document, required this.time});

  final DesignDocument document;
  final SiteTime time;

  @override
  Widget build(BuildContext context) => Panel(
        padding: const EdgeInsets.symmetric(horizontal: 13),
        children: [
          ListItemRow(
            key: const Key('design.document'),
            leading: const Mark(icon: LucideIcons.fileText, tone: Tone.neutral),
            title: document.fileName,
            subtitle: 'Uploaded ${time.dayMonth(document.uploadedAt)} • ${FieldFormatters.megabytes(document.sizeBytes)}',
            onTap: () => unawaited(Navigator.of(context).push(
              MaterialPageRoute<void>(builder: (_) => DocumentScreen(
                documentId: document.id,
                fileName: document.fileName,
                versionLabel: document.versionLabel,
              )),
            )),
          ),
        ],
      );
}
