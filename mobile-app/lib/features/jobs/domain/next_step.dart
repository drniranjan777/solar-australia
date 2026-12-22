import '../../../core/field/models/job_package.dart';
import '../../../core/field/rules/job_view.dart';
import '../../../core/routing/routes.dart';
import '../../../core/signing/signing_models.dart';
import '../../signatures/domain/signature_text.dart';

/// A step that is not a capture: `(label, Lucide key, location)`.
typedef JobStep = ({String label, String icon, String location});

/// Job statuses after a hand-off that is still with the office.
const Set<String> submittedJobStatuses = {'field_submitted', 'in_review'};

/// What the user does next on a job besides capturing: answer returned work,
/// send the field work, or look at its receipt.
JobStep? officeStep(JobView view) {
  final jobId = view.job.jobId;
  final next = view.nextAction;
  return switch (next.type) {
    NextActionType.resubmit when next.issueId != null =>
      (label: next.label, icon: 'alert-circle', location: Routes.correction(jobId, next.issueId!)),
    NextActionType.handoff => beforeYouLeave(view),
    _ when submittedJobStatuses.contains(view.job.status) =>
      (label: 'View receipt', icon: 'cloud-check', location: Routes.submissionReceipt(jobId, 'latest')),
    _ => null,
  };
}

JobStep beforeYouLeave(JobView view) =>
    (label: 'Before you leave', icon: 'clipboard-check', location: Routes.beforeYouLeave(view.job.jobId));

/// The user's own declaration that still waits for a signature. A designer
/// checks the design first (M25).
JobStep? signingStep(JobView view) {
  final own = view.package.signatures.where((s) => s.isMine && isOpenRequest(SignatureStatus.parse(s.status))).firstOrNull;
  return own == null ? null : (label: 'Review and sign', icon: 'signature', location: declarationLocation(view.job.jobId, own));
}

String declarationLocation(String jobId, PackageSignature signature) =>
    SignerRole.parse(signature.signerRole) == SignerRole.designer
        ? Routes.designReview(jobId)
        : Routes.declaration(jobId, signature.requestId);

/// On the job as the designer only: there is no evidence to record.
bool isDesignerOnly(JobView view) => view.job.myRoles.toSet().difference(const {'designer'}).isEmpty && view.job.myRoles.isNotEmpty;
