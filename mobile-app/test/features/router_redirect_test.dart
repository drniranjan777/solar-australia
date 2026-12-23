import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/network/api_client.dart';
import 'package:solara_field/core/routing/redirect.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/signing/customer_mode.dart';
import 'package:solara_field/core/signing/signing_repository.dart';
import 'package:solara_field/features/auth/application/auth_controller.dart';
import 'package:solara_field/features/auth/domain/auth_models.dart';

import '../support/fakes.dart';

void main() {
  final me = Me.fromJson(meJson());

  String? redirect(AuthState auth, String location) =>
      resolveRedirect(auth: auth, uri: Uri.parse(location), appLinkScheme: 'solara');

  group('app links', () {
    test('invitation and reset links map to in-app paths', () {
      expect(appLinkLocation(Uri.parse('solara://activate?token=abc123')), '/activate?token=abc123');
      expect(appLinkLocation(Uri.parse('solara://reset-password?token=t1')), '/reset-password?token=t1');
      expect(appLinkLocation(Uri.parse('solara://activate/')), '/activate');
    });

    test('unknown targets open the start route', () {
      expect(appLinkLocation(Uri.parse('solara://home')), Routes.splash);
      expect(appLinkLocation(Uri.parse('solara://jobs/SL-1048')), Routes.splash);
    });

    test('app links are rewritten whatever the auth state', () {
      expect(redirect(const AuthRestoring(), 'solara://activate?token=abc'), '/activate?token=abc');
      expect(redirect(const AuthSignedOut(), 'solara://activate?token=abc'), '/activate?token=abc');
    });
  });

  group('while restoring', () {
    test('only the splash and deep-linkable screens are shown', () {
      expect(redirect(const AuthRestoring(), '/'), isNull);
      expect(redirect(const AuthRestoring(), '/activate?token=abc'), isNull);
      expect(redirect(const AuthRestoring(), '/reset-password'), isNull);
      expect(redirect(const AuthRestoring(), '/home'), Routes.splash);
      expect(redirect(const AuthRestoring(), '/sign-in'), Routes.splash);
    });
  });

  group('signed out', () {
    test('public screens are allowed', () {
      for (final path in ['/sign-in', '/sign-in/mfa', '/reset-password', '/activate']) {
        expect(redirect(const AuthSignedOut(), path), isNull, reason: path);
      }
    });

    test('everything else goes to sign-in', () {
      for (final path in ['/', '/home', '/profile', '/permissions', '/unknown']) {
        expect(redirect(const AuthSignedOut(), path), Routes.signIn, reason: path);
      }
    });
  });

  test('ids in a requested path never reach the signed-out locations', () {
    for (final path in ['/job/job-1', '/job/job-1/task/t/camera?slot=s', '/customer/req-1']) {
      expect(redirect(const AuthSignedOut(), path), Routes.signIn, reason: path);
      expect(redirect(const AuthRestoring(), path), Routes.splash, reason: path);
    }
  });

  group('customer mode', () {
    final signedIn = AuthSignedIn(me: me);
    final running = CustomerModeLocked(
      jobId: 'j',
      requestId: 'r',
      session: CustomerSession(CustomerSigningApi(ApiClient(Dio()), 'token')),
    );
    const closed = CustomerModeLocked(jobId: 'j', requestId: 'r');
    String? locked(CustomerModeState mode, AuthState auth, String location) =>
        resolveRedirect(auth: auth, customerMode: mode, uri: Uri.parse(location), appLinkScheme: 'solara');

    test('a running session shows its own steps and nothing else', () {
      expect(locked(running, signedIn, '/customer/r'), isNull);
      expect(locked(running, signedIn, '/customer/r/sign'), isNull);
      for (final path in ['/', '/home', '/job/j', '/job/j/signatures', '/alerts', '/customer/other', '/customer/r2', 'solara://activate?token=x']) {
        expect(locked(running, signedIn, path), '/customer/r', reason: path);
      }
    });

    test('an ended session leaves only the closed screen', () {
      expect(locked(closed, signedIn, '/customer/r/closed'), isNull);
      for (final path in ['/', '/home', '/customer/r', '/customer/r/sign', '/job/j']) {
        expect(locked(closed, signedIn, path), '/customer/r/closed', reason: path);
      }
    });

    test('losing the staff session does not interrupt the customer', () {
      expect(locked(running, const AuthSignedOut(), '/customer/r/sign'), isNull);
      expect(locked(closed, const AuthSignedOut(), '/customer/r/closed'), Routes.signIn);
    });

    test('nothing is shown while the lock is being read', () {
      expect(locked(const CustomerModeRestoring(), signedIn, '/home'), Routes.splash);
      expect(locked(const CustomerModeRestoring(), signedIn, '/'), isNull);
    });
  });

  group('signed in', () {
    test('nested job paths are allowed', () {
      final auth = AuthSignedIn(me: me);
      for (final path in [Routes.checklist('j'), Routes.camera('j', 't', slotId: 's'), Routes.offline, Routes.help]) {
        expect(redirect(auth, path), isNull, reason: path);
      }
      expect(redirect(AuthSignedIn(me: me, needsDeviceSetup: true), Routes.job('j')), Routes.permissions);
      expect(redirect(auth, '/customer/r'), Routes.home, reason: 'only Customer mode opens it');
    });

    test('device setup comes first', () {
      final auth = AuthSignedIn(me: me, needsDeviceSetup: true);
      expect(redirect(auth, '/home'), Routes.permissions);
      expect(redirect(auth, '/sign-in'), Routes.permissions);
      expect(redirect(auth, '/permissions'), isNull);
    });

    test('finished device setup leads home', () {
      expect(redirect(AuthSignedIn(me: me), Routes.permissions), Routes.home);
    });

    test('tabs and permissions from the profile are allowed; public and unknown paths go home', () {
      final auth = AuthSignedIn(me: me);
      for (final path in ['/home', '/jobs', '/sync', '/alerts', '/profile', Routes.permissionsFromProfile]) {
        expect(redirect(auth, path), isNull, reason: path);
      }
      for (final path in ['/', '/sign-in', '/activate?token=x', '/reset-password', '/nowhere']) {
        expect(redirect(auth, path), Routes.home, reason: path);
      }
    });
  });
}
