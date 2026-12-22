import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../platform/device_auth.dart';
import '../time/server_clock.dart';
import 'customer_mode.dart';

/// Wraps every Customer mode screen: system back does nothing, the screen is
/// kept out of screenshots and the app switcher, and the session ends after
/// [idle] without a touch, also when the app was in the background meanwhile.
/// Screens report input that is no touch on the page with [reportActivity].
///
/// Pass the server's `SigningView.idleMinutes`; null until it is known and on
/// the closed screen.
class CustomerModeFrame extends ConsumerStatefulWidget {
  const CustomerModeFrame({super.key, required this.child, this.idle});

  final Widget child;
  final Duration? idle;

  /// Starts the idle time again, for typing on the screen keyboard or a choice
  /// from a menu.
  static void reportActivity(BuildContext context) =>
      context.getInheritedWidgetOfExactType<_CustomerActivity>()?.onActivity();

  @override
  ConsumerState<CustomerModeFrame> createState() => _CustomerModeFrameState();
}

class _CustomerModeFrameState extends ConsumerState<CustomerModeFrame> with WidgetsBindingObserver {
  /// Read in [initState]: [dispose] may not use `ref` any more.
  late final ScreenProtection _protection;
  late DateTime _lastTouch = ref.read(clockProvider)();
  Timer? _timer;

  /// Frames on screen; the next step of the flow mounts before this one leaves.
  static int _mounted = 0;

  @override
  void initState() {
    super.initState();
    _protection = ref.read(screenProtectionProvider);
    WidgetsBinding.instance.addObserver(this);
    if (_mounted++ == 0) unawaited(_protection.set(on: true));
    _arm();
  }

  @override
  void didUpdateWidget(CustomerModeFrame oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.idle != widget.idle) _arm();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Timers stand still while the app is suspended.
    if (state == AppLifecycleState.resumed) _arm();
  }

  void _touched() {
    _lastTouch = ref.read(clockProvider)();
    _arm();
  }

  void _arm() {
    _timer?.cancel();
    final idle = widget.idle;
    if (idle == null) return;
    final left = idle - ref.read(clockProvider)().difference(_lastTouch);
    _timer = Timer(left.isNegative ? Duration.zero : left, () {
      if (mounted) unawaited(ref.read(customerModeProvider.notifier).endSession());
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    if (--_mounted == 0) unawaited(_protection.set(on: false));
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: false,
        child: Listener(
          behavior: HitTestBehavior.translucent,
          onPointerDown: (_) => _touched(),
          child: _CustomerActivity(onActivity: _touched, child: widget.child),
        ),
      );
}

class _CustomerActivity extends InheritedWidget {
  const _CustomerActivity({required this.onActivity, required super.child});

  final VoidCallback onActivity;

  @override
  bool updateShouldNotify(_CustomerActivity oldWidget) => false;
}
