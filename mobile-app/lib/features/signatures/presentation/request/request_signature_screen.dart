import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/network/api_error.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/signing/signing_providers.dart';
import '../../../../core/sync/field_actions.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../jobs/application/jobs_providers.dart';
import '../../../jobs/presentation/shared/help_button.dart';
import '../../application/signatures_providers.dart';
import 'link_form.dart';

/// M37 — Request signature: sends the customer a single-use link. Needs a
/// connection throughout, because the contact details are never saved here.
class RequestSignatureScreen extends ConsumerWidget {
  const RequestSignatureScreen({super.key, required this.jobId});

  final String jobId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final provider = linkOptionsProvider(jobId);
    refreshOnReconnect(ref, provider);
    final options = ref.watch(provider);
    final value = options.value;
    final error = options.error;
    final offline = !ref.watch(isOnlineProvider) || (error is ApiError && error.isNetworkProblem);
    return ScreenScaffold(
      header: AppHeader(
        title: 'Request signature',
        onBack: () => goBack(context, fallback: Routes.signatures(jobId)),
        trailing: HelpButton(jobId: jobId),
      ),
      // The form also stays while the options are read again.
      body: value != null
          ? LinkForm(jobId: jobId, options: value)
          : ScreenBody(
              content: [
                if (error != null && !options.isLoading)
                  FeedProblem(
                    error: error is ApiError ? error : ApiError.invalidResponse(),
                    failureTitle: "We couldn't load the customer's details",
                    onRetry: () => ref.invalidate(provider),
                  )
                else
                  const SkeletonPanel(lines: 4, semanticLabel: 'Loading customer details'),
              ],
              bottom: [
                if (offline)
                  PrimaryButton(
                    key: const Key('link.send'),
                    label: FieldAction.signingLink.connectLabel!,
                    icon: LucideIcons.wifiOff,
                  ),
              ],
            ),
    );
  }
}
