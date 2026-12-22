import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/rules/job_view.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../auth/application/auth_controller.dart';
import '../../application/jobs_providers.dart';
import '../shared/status_pill.dart';

/// Who the focused checklist is for: avatar, name and `Technician / SL-1048`.
class MemberRow extends ConsumerWidget {
  const MemberRow({super.key, required this.view, required this.role});

  final JobView view;
  final String role;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    if (auth is! AuthSignedIn) return const SizedBox.shrink();
    final user = auth.me.user;
    return Row(
      children: [
        ExcludeSemantics(child: UserAvatar(initials: user.initials, size: 42)),
        const SizedBox(width: 12),
        Expanded(
          child: MergeSemantics(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(user.fullName, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
                Text(
                  '$role / ${view.job.jobNumber}',
                  style: TextStyle(fontSize: 12, color: SolaraTokens.of(context).muted),
                ),
              ],
            ),
          ),
        ),
        if (ref.watch(jobOfflineProvider(view.job.jobId)))
          ConstrainedBox(constraints: const BoxConstraints(maxWidth: 130), child: const OfflinePill()),
      ],
    );
  }
}
