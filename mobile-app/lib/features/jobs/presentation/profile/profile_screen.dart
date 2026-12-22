import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/field_providers.dart';
import '../../../../core/providers.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/utils/formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../auth/application/auth_controller.dart';
import '../shared/help_button.dart';
import 'credentials_panels.dart';
import 'security_screen.dart';

/// M24 — My profile (tab Profile): who is signed in, device links, app
/// version and sign out.
class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});

  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> {
  bool _signingOut = false;

  Future<void> _signOut() async {
    final auth = ref.read(authControllerProvider);
    final waiting = auth is AuthSignedIn ? await ref.read(syncQueueProvider).pendingCount(auth.me.user.id) : 0;
    if (!mounted) return;
    if (waiting > 0) {
      final confirmed = await showConfirmDialog(
        context,
        title: 'Sign out?',
        message: waiting == 1
            ? "1 item hasn't uploaded. It stays encrypted on this device and uploads after you sign in again."
            : "$waiting items haven't uploaded. They stay encrypted on this device and upload after you sign in "
                'again.',
        confirmLabel: 'Sign out',
        cancelLabel: 'Stay signed in',
        destructive: true,
      );
      if (!confirmed || !mounted) return;
    }
    setState(() => _signingOut = true);
    try {
      await ref.read(authControllerProvider.notifier).signOut();
    } finally {
      if (mounted) setState(() => _signingOut = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    if (auth is! AuthSignedIn) return const SizedBox.shrink();
    final me = auth.me;
    final config = ref.watch(appConfigProvider);
    final appInfo = ref.watch(appInfoProvider);
    final tokens = SolaraTokens.of(context);
    final roles = me.roles.map((role) => role.name).join(', ');
    final roleLine = [if (roles.isNotEmpty) roles, ?me.company?.tradingName].join(' • ');

    return ScreenScaffold(
      header: AppHeader(
        title: 'My profile',
        onBack: () => context.go(Routes.home),
        backTooltip: 'Today',
        trailing: const HelpButton(),
      ),
      body: ScreenBody(
        onRefresh: () {
          ref.invalidate(fieldProfileProvider);
          return ref.read(authControllerProvider.notifier).refreshProfile().catchError((Object _) {});
        },
        content: [
          MergeSemantics(
            child: Row(
              children: [
                UserAvatar(initials: me.user.initials, size: 48),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        me.user.fullName,
                        key: const Key('profile.name'),
                        style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                      ),
                      if (roleLine.isNotEmpty)
                        Text(roleLine, key: const Key('profile.role'), style: TextStyle(fontSize: 12, color: tokens.muted)),
                    ],
                  ),
                ),
              ],
            ),
          ),
          if (auth.offline)
            const AlertBox(
              tone: Tone.yellow,
              icon: LucideIcons.wifiOff,
              title: "You're offline",
              message: 'Showing your saved profile. It refreshes when you reconnect.',
            ),
          ...credentialPanels(ref),
          Panel(
            title: 'Device and account',
            divided: true,
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
            children: [
              ListItemRow(
                key: const Key('profile.security'),
                leading: const Mark(icon: LucideIcons.lockKeyhole),
                title: 'Security',
                subtitle: 'Password and signed-in devices',
                onTap: () => openSecurity(context),
              ),
              ListItemRow(
                key: const Key('profile.sync'),
                leading: const Mark(icon: LucideIcons.cloudUpload),
                title: 'Sync centre',
                subtitle: 'Check device storage',
                onTap: () => context.go(Routes.sync),
              ),
              ListItemRow(
                key: const Key('profile.permissions'),
                leading: const Mark(icon: LucideIcons.mapPin),
                title: 'Permissions',
                subtitle: 'Location and camera',
                onTap: () => context.push(Routes.permissionsFromProfile),
              ),
              ListItemRow(
                key: const Key('profile.help'),
                leading: const Mark(icon: LucideIcons.lifeBuoy),
                title: 'Help',
                subtitle: 'Evidence and GPS',
                onTap: () => context.push(Routes.help),
              ),
            ],
          ),
          Panel(
            title: 'Account',
            divided: true,
            children: [
              if (me.user.email.isNotEmpty) KeyValueRow(label: 'Email', value: me.user.email),
              if (me.user.mobile != null) KeyValueRow(label: 'Mobile', value: Formatters.auMobile(me.user.mobile!)),
              if (me.company != null) KeyValueRow(label: 'Company', value: me.company!.tradingName),
              KeyValueRow(label: 'App version', value: appInfo.displayVersion),
              if (!config.environment.isProduction) KeyValueRow(label: 'Environment', value: config.environment.label),
            ],
          ),
        ],
        bottom: [
          SecondaryButton(
            key: const Key('profile.signOut'),
            label: 'Sign out',
            icon: LucideIcons.logOut,
            loading: _signingOut,
            onPressed: _signOut,
          ),
        ],
      ),
    );
  }
}
