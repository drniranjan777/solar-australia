import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Tells the app that something new may be waiting on the server.
///
/// A push provider (FCM, APNs) plugs in here: its messages carry no business
/// data, they only emit a signal and the app reads `/field/notifications`.
abstract interface class PushGateway {
  /// Emits when notifications should be read. Listened to only while a user is
  /// signed in and the app is on screen.
  Stream<void> get signals;
}

/// Works without any push provider: asks the server at a fixed interval while
/// the app is open. Nothing arrives while it is closed.
class PollingPushGateway implements PushGateway {
  const PollingPushGateway({this.interval = const Duration(minutes: 2)});

  /// A technical polling rate, not a business rule.
  final Duration interval;

  @override
  Stream<void> get signals => Stream<void>.periodic(interval);
}

final pushGatewayProvider = Provider<PushGateway>((ref) => const PollingPushGateway());
