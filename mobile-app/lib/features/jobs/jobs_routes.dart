import 'package:go_router/go_router.dart';

import '../../core/field/models/field_feeds.dart';
import '../../core/routing/routes.dart';
import 'domain/checklist_rows.dart';
import 'presentation/alerts/alerts_screen.dart';
import 'presentation/checklist/checklist_screen.dart';
import 'presentation/contacts/contacts_screen.dart';
import 'presentation/help/help_screen.dart';
import 'presentation/home/today_screen.dart';
import 'presentation/job/job_screen.dart';
import 'presentation/list/jobs_screen.dart';
import 'presentation/offline/offline_screen.dart';
import 'presentation/profile/profile_screen.dart';
import 'presentation/sync/sync_centre_screen.dart';

/// The five tabs, in `HomeShell` order.
final List<StatefulShellBranch> jobsTabBranches = [
  StatefulShellBranch(routes: [GoRoute(path: Routes.home, builder: (context, state) => const TodayScreen())]),
  StatefulShellBranch(routes: [
    GoRoute(
      path: Routes.jobs,
      builder: (context, state) {
        final tab = state.uri.queryParameters['tab'];
        return JobsScreen(scope: JobScope.values.where((s) => s.name == tab).firstOrNull ?? JobScope.today);
      },
    ),
  ]),
  StatefulShellBranch(routes: [GoRoute(path: Routes.sync, builder: (context, state) => const SyncCentreScreen())]),
  StatefulShellBranch(routes: [GoRoute(path: Routes.alerts, builder: (context, state) => const AlertsScreen())]),
  StatefulShellBranch(routes: [GoRoute(path: Routes.profile, builder: (context, state) => const ProfileScreen())]),
];

String _jobId(GoRouterState state) => state.pathParameters['jobId']!;

/// Screens pushed above the tabs: M04, M05/M34/M36, M33, M26 and M31.
final List<RouteBase> jobsRoutes = [
  GoRoute(path: Routes.jobPath, builder: (context, state) => JobScreen(jobId: _jobId(state))),
  GoRoute(
    path: Routes.checklistPath,
    builder: (context, state) =>
        ChecklistScreen(jobId: _jobId(state), kind: ChecklistKind.parse(state.uri.queryParameters['view'])),
  ),
  GoRoute(path: Routes.contactsPath, builder: (context, state) => ContactsScreen(jobId: _jobId(state))),
  GoRoute(path: Routes.jobSyncPath, builder: (context, state) => SyncCentreScreen(jobId: _jobId(state))),
  GoRoute(
    path: Routes.help,
    builder: (context, state) =>
        HelpScreen(jobId: state.uri.queryParameters['job'], taskId: state.uri.queryParameters['task']),
  ),
  GoRoute(path: Routes.offline, builder: (context, state) => const OfflineScreen()),
];
