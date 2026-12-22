import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../documents/renderer_copies.dart';
import '../logging/app_logger.dart';
import '../network/api_error.dart';
import '../network/json_reader.dart';
import '../platform/device_auth.dart';
import '../providers.dart';
import 'signature_strokes.dart';
import 'signing_models.dart';
import 'signing_providers.dart';
import 'signing_repository.dart';

/// Whether the phone is in a customer's hands.
sealed class CustomerModeState {
  const CustomerModeState();
}

/// Start-up: whether a lock was left behind is not known yet.
final class CustomerModeRestoring extends CustomerModeState {
  const CustomerModeRestoring();
}

final class CustomerModeOff extends CustomerModeState {
  const CustomerModeOff();
}

/// Only the customer's signing screens may be shown until a staff member
/// unlocks the app.
final class CustomerModeLocked extends CustomerModeState {
  const CustomerModeLocked({required this.jobId, required this.requestId, this.session, this.requestSent = false});

  final String jobId;
  final String requestId;

  /// Null once the session was closed, and after the app was restarted: the
  /// token is never stored.
  final CustomerSession? session;

  /// The session ended with a request to the installer (M39): M41 says so.
  final bool requestSent;
}

/// The running signing session. Everything in it is dropped with the session.
class CustomerSession {
  CustomerSession(this._api);

  final CustomerSigningApi _api;
  bool _signingUnanswered = false;

  /// A signature was sent and nobody has said yet whether it arrived.
  bool get signatureUnconfirmed => _signingUnanswered;

  Future<SigningView> view() => _api.view();

  Future<Uint8List> document() => _api.document();

  Future<void> decline({required String reasonCode, String? comment}) =>
      _api.decline(reasonCode: reasonCode, comment: comment);

  /// Null when an earlier attempt, whose answer was lost, had been accepted:
  /// the customer has signed, but the confirmation details are not available.
  /// While that cannot be found out, [signatureUnconfirmed] stays true.
  Future<CustomerSignatureReceipt?> sign(
    SigningDeclaration declaration,
    SignatureInk ink, {
    required DateTime signedAt,
  }) async {
    try {
      return await _api.sign(declaration, ink, signedAt: signedAt);
    } on ApiError catch (error) {
      if (!error.refusedByApi && error.kind != ApiErrorKind.unauthorised) {
        _signingUnanswered = true;
        rethrow;
      }
      if (_signingUnanswered && await _wasSigned()) {
        _signingUnanswered = false;
        return null;
      }
      rethrow;
    }
  }

  /// False also without an answer; the flow asks again.
  Future<bool> _wasSigned() async {
    try {
      return (await _api.view()).state == SigningSessionState.signed;
    } on ApiError {
      return false;
    }
  }
}

/// What to show for a failed call of the customer's session.
enum SigningProblem {
  /// No answer: what was drawn is kept and can be sent again.
  connection,

  /// The record changed after it was opened (`DOCUMENT_CHANGED`).
  changed,

  /// Professional signatures are missing (`CUSTOMER_LOCKED`).
  waiting,

  /// Used, expired, revoked, closed or unknown: this session is over.
  ended,

  /// Wrong input; the message says what.
  rejected;

  static SigningProblem of(ApiError error) {
    if (error.code == 'DOCUMENT_CHANGED') return changed;
    if (error.code == 'CUSTOMER_LOCKED') return waiting;
    if (!error.fromApi || error.isTransient) return connection;
    if (const {401, 404, 410}.contains(error.statusCode) || error.code.startsWith('LINK_')) return ended;
    return rejected;
  }
}

final customerModeProvider =
    NotifierProvider<CustomerModeController, CustomerModeState>(CustomerModeController.new);

/// Locks the app to the signing view while a customer holds the phone.
///
/// The lock is stored before the first customer screen appears, so closing or
/// killing the app never leads back to staff data: the app then opens on the
/// closed session and asks for authentication.
class CustomerModeController extends Notifier<CustomerModeState> {
  static const String _key = 'customer_mode.v1';
  static final AppLogger _log = AppLogger('customer-mode');

  @override
  CustomerModeState build() {
    Future.microtask(_restore);
    return const CustomerModeRestoring();
  }

  Future<void> _restore() async {
    CustomerModeState restored = const CustomerModeOff();
    try {
      final stored = await ref.read(preferencesStoreProvider).read(_key);
      if (stored != null) {
        final json = jsonDecode(stored) as Map<String, Object?>;
        restored = CustomerModeLocked(jobId: json.requireString('jobId'), requestId: json.requireString('requestId'));
      }
    } on FormatException {
      restored = const CustomerModeLocked(jobId: '', requestId: 'closed');
    }
    if (ref.mounted && state is CustomerModeRestoring) state = restored;
  }

  /// "Start handover" (M17). Needs a connection. Throws the `ApiError` of the
  /// server and changes nothing when the session can't start. Afterwards the
  /// router shows `Routes.customerReview(requestId)` by itself.
  Future<void> start({required String jobId, required String requestId}) async {
    final handover = await ref.read(signingRepositoryProvider).handover(jobId, requestId: requestId);
    await ref.read(preferencesStoreProvider).write(_key, jsonEncode({'jobId': jobId, 'requestId': requestId}));
    if (!ref.mounted) return;
    state = CustomerModeLocked(
      jobId: jobId,
      requestId: requestId,
      session: CustomerSession(CustomerSigningApi(ref.read(apiClientProvider), handover.token)),
    );
  }

  /// Ends the session and drops everything the customer saw. The app stays
  /// locked. Without a connection the server session expires by itself.
  /// [requestSent] after a decline, for the message on M41.
  Future<void> endSession({bool requestSent = false}) async {
    final current = state;
    if (current is! CustomerModeLocked || current.session == null) return;
    final session = current.session!;
    state = CustomerModeLocked(jobId: current.jobId, requestId: current.requestId, requestSent: requestSent);
    unawaited(ref.read(rendererCopiesProvider).sweep());
    try {
      await session._api.close();
    } on ApiError catch (error) {
      _log.info('Session closed on this device only: ${error.code}');
    }
  }

  /// "Return to app" with fingerprint, face or screen lock.
  Future<DeviceAuthResult> unlockWithDevice(String reason) async {
    final result = await ref.read(deviceAuthProvider).confirm(reason);
    if (result == DeviceAuthResult.confirmed) await _unlock();
    return result;
  }

  /// "Return to app" with the password of the signed-in user; needs a
  /// connection. Throws `ApiError` with `fieldErrors['password']` when wrong.
  Future<void> unlockWithPassword(String password) async {
    await ref.read(apiClientProvider).postNoContent('/auth/password/confirm', body: {'password': password});
    await _unlock();
  }

  /// Somebody signed in with their own credentials, which proves as much. Not
  /// for a stored session that was merely restored.
  Future<void> releaseAfterSignIn() async {
    if (state is CustomerModeLocked) await _unlock();
  }

  Future<void> _unlock() async {
    unawaited(endSession());
    await ref.read(preferencesStoreProvider).delete(_key);
    if (ref.mounted) state = const CustomerModeOff();
  }
}
