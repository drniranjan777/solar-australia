import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show ProviderOrFamily;

import '../../../core/issues/issue_providers.dart';
import '../../../core/issues/report_service.dart';
import '../../auth/application/auth_controller.dart';
import '../../jobs/application/jobs_providers.dart';

/// May start customer signing on this phone or send the customer a link. The
/// server checks it again.
final canRequestSignaturesProvider = Provider.autoDispose<bool>((ref) {
  final auth = ref.watch(authControllerProvider);
  return auth is AuthSignedIn && auth.me.can('signatures.request');
});

typedef SignatureReportKey = ({String jobId, String? requestId});

/// Declaration reports of this device, newest first, without those the user
/// set aside. With a request id all of that request; without one only those
/// the office does not have yet.
final signatureReportsProvider = Provider.autoDispose.family<List<ReportRecord>, SignatureReportKey>((ref, key) {
  final reports = ref.watch(jobReportsProvider(key.jobId)).value ?? const <ReportRecord>[];
  return [
    for (final report in reports)
      if (report.row.requestId != null && (report.isAcknowledged || report.queueItem != null))
        if (key.requestId == null ? !report.isAcknowledged : report.row.requestId == key.requestId) report,
  ];
});

/// Reads [provider] again when the connection comes back while a screen is open.
void refreshOnReconnect(WidgetRef ref, ProviderOrFamily provider) =>
    ref.listen<bool>(isOnlineProvider, (before, online) {
      if (online && before == false) ref.invalidate(provider);
    });
