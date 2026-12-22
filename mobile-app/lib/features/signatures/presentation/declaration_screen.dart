import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/issues/report_service.dart';
import '../../../core/signing/signing_models.dart';
import '../../../core/widgets/widgets.dart';
import 'shared/declaration_sign_screen.dart';
import 'shared/signature_navigation.dart';
import 'shared/signature_report_sheet.dart';

/// M18, M44 and M53 (cleared state M38): the request decides which role signs.
class DeclarationScreen extends ConsumerWidget {
  const DeclarationScreen({super.key, required this.jobId, required this.requestId});

  final String jobId;
  final String requestId;

  static DeclarationCopy copyOf(SignerRole role) => switch (role) {
        SignerRole.installer => const DeclarationCopy(
            title: 'Installer declaration',
            panelTitle: 'Review before signing',
            reportLabel: 'Report incorrect details',
          ),
        SignerRole.designer => const DeclarationCopy(
            title: 'Designer sign-off',
            panelTitle: 'Declaration',
            reportLabel: 'Request a correction',
            longDate: true,
          ),
        SignerRole.electrician => const DeclarationCopy(
            title: 'Electrician sign-off',
            panelTitle: 'Declaration',
            reportLabel: 'Request a correction',
            longDate: true,
          ),
        SignerRole.customer || SignerRole.unknown => const DeclarationCopy(
            title: 'Declaration',
            panelTitle: 'Declaration',
            reportLabel: 'Request a correction',
          ),
      };

  void _report(BuildContext context, WidgetRef ref, SignatureRequest request) => unawaited(showSignatureReportSheet(
        context,
        ref,
        SignatureReportTarget(
          jobId: request.jobId,
          jobNumber: request.jobNumber,
          requestId: request.requestId,
          label: '${request.roleLabel} declaration v${request.declarationVersion}',
          title: copyOf(request.role).reportLabel,
          type: SignatureIssueType.declarationIssue,
          reasons: request.role.reportReasons,
        ),
      ));

  @override
  Widget build(BuildContext context, WidgetRef ref) => DeclarationSignScreen(
        jobId: jobId,
        requestId: requestId,
        copyOf: copyOf,
        onSigned: (context, receipt) {
          showAppSnackBar(context, 'Declaration v${receipt.declarationVersion} signed.');
          backToSignatures(context, jobId);
        },
        onReport: (context, request) => _report(context, ref, request),
      );
}
