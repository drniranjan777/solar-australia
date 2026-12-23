import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../logging/app_logger.dart';

/// Tells the app that something new may be waiting on the server.
///
/// Messages are only a signal: the app always reads `/field/notifications`
/// itself and never acts on what a message contains.
abstract interface class PushGateway {
  /// Emits when notifications should be read. Listened to only while a user is
  /// signed in and the app is on screen.
  Stream<void> get signals;

  /// This phone's address at the push provider: the current one, then every
  /// new one. Empty without a provider.
  Stream<String> get tokens;

  /// Emits when the user opened the app from a notification.
  Stream<void> get opened;

  /// Gives up the address, so nothing sent to it arrives any more.
  Future<void> forget();
}

/// Works without any push provider: asks the server at a fixed interval while
/// the app is open. Nothing arrives while it is closed.
class PollingPushGateway implements PushGateway {
  const PollingPushGateway({this.interval = const Duration(minutes: 2)});

  /// A technical polling rate, not a business rule.
  final Duration interval;

  @override
  Stream<void> get signals => Stream<void>.periodic(interval);

  @override
  Stream<String> get tokens => const Stream.empty();

  @override
  Stream<void> get opened => const Stream.empty();

  @override
  Future<void> forget() async {}
}

/// Firebase Cloud Messaging (and Apple Push through it). The system shows the
/// notification while the app is closed or in the background; on screen, the
/// alerts are refreshed. Polling continues, because delivery is best effort.
///
/// Uses the token calls on purpose: the newer register() returns an installation
/// id and switches tokens off, while the server addresses messages by token.
class FirebasePushGateway implements PushGateway {
  const FirebasePushGateway(this._messaging, {this._polling = const PollingPushGateway()});

  static final AppLogger _log = AppLogger('push');

  final FirebaseMessaging _messaging;
  final PushGateway _polling;

  @override
  Stream<void> get signals => Stream<void>.multi((events) {
        final sources = [
          _polling.signals.listen(events.add),
          FirebaseMessaging.onMessage.listen((_) => events.add(null)),
        ];
        events.onCancel = () => Future.wait([for (final source in sources) source.cancel()]);
      });

  @override
  Stream<String> get tokens async* {
    try {
      // ignore: deprecated_member_use, see the class comment
      final token = await _messaging.getToken();
      if (token != null) yield token;
    } catch (error) {
      // No Google Play services, no connection, or no APNs address yet.
      _log.warning('No push address yet', error.runtimeType);
    }
    // ignore: deprecated_member_use, see the class comment
    yield* _messaging.onTokenRefresh.handleError((Object error) => _log.warning('Push address failed', error.runtimeType));
  }

  @override
  Stream<void> get opened async* {
    if (await _messaging.getInitialMessage() != null) yield null;
    yield* FirebaseMessaging.onMessageOpenedApp;
  }

  @override
  Future<void> forget() async {
    try {
      // ignore: deprecated_member_use, see the class comment
      await _messaging.deleteToken();
    } catch (error) {
      // The server also stops sending once the session has ended.
      _log.warning('Push address could not be deleted', error.runtimeType);
    }
  }
}

/// Firebase when this build has its configuration file (see README), polling
/// otherwise.
Future<PushGateway> openPushGateway() async {
  try {
    await Firebase.initializeApp();
    return FirebasePushGateway(FirebaseMessaging.instance);
  } catch (error) {
    AppLogger('push').info('Push is not set up in this build; asking the server instead');
    return const PollingPushGateway();
  }
}

final pushGatewayProvider = Provider<PushGateway>((ref) => const PollingPushGateway());
