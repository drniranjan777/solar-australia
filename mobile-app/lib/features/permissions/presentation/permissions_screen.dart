import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/logging/app_logger.dart';
import '../../../core/routing/routes.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/widgets/widgets.dart';
import '../../auth/application/auth_controller.dart';
import '../../../core/sync/sync_controller.dart';
import '../../jobs/presentation/shared/help_button.dart';
import '../application/device_setup_service.dart';
import '../domain/device_permission.dart';

/// M02 — Device permissions. Shown on first run (and whenever a required
/// permission is undecided) and from Profile → Permissions.
class PermissionsScreen extends ConsumerStatefulWidget {
  const PermissionsScreen({super.key, this.fromProfile = false});

  final bool fromProfile;

  @override
  ConsumerState<PermissionsScreen> createState() => _PermissionsScreenState();
}

class _PermissionsScreenState extends ConsumerState<PermissionsScreen> {
  static final AppLogger _log = AppLogger('permissions');

  PermissionSnapshot? _snapshot;
  DevicePermission? _requesting;
  bool _continuing = false;
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(onResume: _reload);
    _reload();
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    super.dispose();
  }

  Future<void> _reload() async {
    try {
      final snapshot = await ref.read(deviceSetupServiceProvider).snapshot();
      if (mounted) setState(() => _snapshot = snapshot);
    } catch (error, stackTrace) {
      _log.error('Could not read permission statuses', error, stackTrace);
    }
  }

  bool get _busy => _requesting != null || _continuing;

  Future<void> _onRowTap(DevicePermission permission) async {
    final gateway = ref.read(devicePermissionsGatewayProvider);
    final current = _snapshot?[permission] ?? PermissionAccess.notRequested;
    if (current == PermissionAccess.blocked) {
      await gateway.openSettings();
      return;
    }
    setState(() => _requesting = permission);
    try {
      final result = await gateway.request(permission);
      if (!mounted) return;
      setState(() => _snapshot = PermissionSnapshot({...?_snapshot?.access, permission: result}));
      if (result == PermissionAccess.blocked && current == PermissionAccess.denied) await gateway.openSettings();
    } finally {
      if (mounted) setState(() => _requesting = null);
    }
  }

  Future<void> _allowAndContinue() async {
    final auth = ref.read(authControllerProvider);
    if (auth is! AuthSignedIn || _busy) return;
    setState(() => _continuing = true);
    try {
      final gateway = ref.read(devicePermissionsGatewayProvider);
      var snapshot = _snapshot ?? await ref.read(deviceSetupServiceProvider).snapshot();
      for (final permission in DevicePermission.values) {
        if (snapshot[permission] != PermissionAccess.notRequested) continue;
        if (mounted) setState(() => _requesting = permission);
        final result = await gateway.request(permission);
        snapshot = PermissionSnapshot({...snapshot.access, permission: result});
        if (mounted) setState(() => _snapshot = snapshot);
      }
      await ref.read(deviceSetupServiceProvider).complete(
            userId: auth.me.user.id,
            companyId: auth.me.company?.id,
            snapshot: snapshot,
          );
      unawaited(ref.read(syncControllerProvider.notifier).kick());
      if (!mounted) return;
      if (widget.fromProfile) {
        context.canPop() ? context.pop() : context.go(Routes.profile);
      } else {
        ref.read(authControllerProvider.notifier).deviceSetupCompleted();
      }
    } catch (error, stackTrace) {
      _log.error('Device setup failed', error, stackTrace);
      if (mounted) showAppSnackBar(context, "Couldn't save your choices. Try again.");
    } finally {
      if (mounted) {
        setState(() {
          _requesting = null;
          _continuing = false;
        });
      }
    }
  }

  Future<void> _back() async {
    if (widget.fromProfile) {
      context.canPop() ? context.pop() : context.go(Routes.profile);
      return;
    }
    final signOut = await showConfirmDialog(
      context,
      title: 'Sign out?',
      message: 'You need to finish device setup before you can use the field app.',
      confirmLabel: 'Sign out',
      cancelLabel: 'Stay',
      destructive: true,
    );
    if (signOut) await ref.read(authControllerProvider.notifier).signOut();
  }

  @override
  Widget build(BuildContext context) {
    final snapshot = _snapshot;
    return PopScope(
      canPop: widget.fromProfile,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _back();
      },
      child: ScreenScaffold(
        header: AppHeader(
          title: 'Device permissions',
          onBack: _back,
          backTooltip: widget.fromProfile ? 'Back' : 'Sign out',
          // Field help opens only once device setup is done; "Troubleshoot access" covers setup.
          trailing: widget.fromProfile ? const HelpButton() : null,
        ),
        body: ScreenBody(
          content: [
            const ScreenTitle(title: 'Ready for site work', subtitle: 'Allow these features when a task needs them.'),
            Panel(
              divided: true,
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              children: [
                for (final permission in DevicePermission.values)
                  _PermissionRow(
                    key: Key('permission.${permission.name}'),
                    permission: permission,
                    access: snapshot?[permission],
                    busy: _requesting == permission,
                    onTap: _busy || snapshot == null || snapshot[permission] == PermissionAccess.allowed
                        ? null
                        : () => _onRowTap(permission),
                  ),
              ],
            ),
            const AlertBox(
              tone: Tone.green,
              icon: LucideIcons.circleCheck,
              title: LocationNotice.title,
              message: LocationNotice.body,
            ),
            const Panel(
              title: 'Offline work',
              children: [
                Text('Download assigned jobs while connected. Photos remain encrypted on this device until they sync.'),
              ],
            ),
          ],
          bottom: [
            PrimaryButton(
              key: const Key('permissions.continue'),
              label: 'Allow and continue',
              icon: LucideIcons.check,
              loading: _continuing,
              onPressed: snapshot == null ? null : _allowAndContinue,
            ),
            LinkButton(
              label: 'Troubleshoot access',
              onPressed: _busy ? null : () => showPermissionHelp(context, ref),
            ),
          ],
        ),
      ),
    );
  }
}

class _PermissionRow extends StatelessWidget {
  const _PermissionRow({super.key, required this.permission, required this.access, required this.busy, this.onTap});

  final DevicePermission permission;
  final PermissionAccess? access;
  final bool busy;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final (title, subtitle, icon) = switch (permission) {
      DevicePermission.camera => ('Camera', 'Photos and label scans', LucideIcons.camera),
      DevicePermission.location => ('Precise location', 'At capture and check-in', LucideIcons.locateFixed),
      DevicePermission.notifications => ('Notifications', 'Assignments and returns', LucideIcons.bell),
    };
    final pill = switch (access) {
      null => null,
      PermissionAccess.allowed => const Pill(label: 'Allowed', tone: Tone.green, icon: LucideIcons.circleCheck),
      PermissionAccess.notRequested => const Pill(label: 'Allow', tone: Tone.yellow, icon: LucideIcons.clock3),
      PermissionAccess.denied ||
      PermissionAccess.blocked =>
        const Pill(label: 'Not allowed', tone: Tone.red, icon: LucideIcons.circleAlert),
      PermissionAccess.approximate =>
        const Pill(label: 'Approximate only', tone: Tone.yellow, icon: LucideIcons.triangleAlert),
    };
    final markTone = switch (access) {
      PermissionAccess.allowed => Tone.green,
      PermissionAccess.denied || PermissionAccess.blocked => Tone.red,
      _ => Tone.yellow,
    };
    final hint = switch (access) {
      PermissionAccess.blocked => 'Opens Settings',
      PermissionAccess.notRequested || PermissionAccess.denied || PermissionAccess.approximate => 'Asks for access',
      _ => null,
    };
    return ListItemRow(
      leading: Mark(icon: icon, tone: markTone),
      title: title,
      subtitle: subtitle,
      showChevron: false,
      semanticLabel: [title, subtitle, if (pill != null) pill.label, ?hint].join(', '),
      trailing: busy
          ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2))
          : pill,
      onTap: onTap,
    );
  }
}

/// Help sheet for "Troubleshoot access": how to recover each permission,
/// with a shortcut to the app's settings.
Future<void> showPermissionHelp(BuildContext context, WidgetRef ref) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (sheetContext) {
      final theme = Theme.of(sheetContext);
      const steps = [
        (
          LucideIcons.camera,
          'Camera not allowed',
          'Open Settings, choose Solara Field and turn on Camera. Evidence photos and label scans need it.'
        ),
        (
          LucideIcons.locateFixed,
          'Location not allowed or approximate',
          'Open Settings, choose Solara Field, allow location while using the app and turn on Precise location.'
        ),
        (
          LucideIcons.bell,
          'No notifications',
          'Open Settings, choose Solara Field and allow notifications to hear about new assignments and returns.'
        ),
      ];
      return SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(18, 0, 18, 24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Semantics(header: true, child: Text('Troubleshoot access', style: theme.textTheme.headlineSmall)),
            const SizedBox(height: 4),
            Text(
              'Solara Field only uses these features at work events. You can change them at any time.',
              style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant),
            ),
            const SizedBox(height: 15),
            Panel(
              divided: true,
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              children: [
                for (final (icon, title, body) in steps)
                  ListItemRow(leading: Mark(icon: icon, tone: Tone.blue), title: title, subtitle: body),
              ],
            ),
            const SizedBox(height: 15),
            PrimaryButton(
              label: 'Open settings',
              icon: LucideIcons.settings,
              onPressed: () async {
                Navigator.of(sheetContext).pop();
                await ref.read(devicePermissionsGatewayProvider).openSettings();
              },
            ),
            const SizedBox(height: 6),
            LinkButton(label: 'Close', onPressed: () => Navigator.of(sheetContext).pop()),
          ],
        ),
      );
    },
  );
}
