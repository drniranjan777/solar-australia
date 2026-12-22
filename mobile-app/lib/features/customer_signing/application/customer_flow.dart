import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_error.dart';
import '../../../core/routing/routes.dart';
import '../../../core/signing/customer_mode.dart';
import '../../../core/signing/signature_strokes.dart';
import '../../../core/signing/signing_models.dart';

/// Steps of the customer's session and their path below
/// `Routes.customerReviewPath`.
enum CustomerStep {
  /// M19.
  review(null),

  /// M20 with the cleared state M40.
  sign('sign'),

  /// M39.
  change('change'),

  /// M21.
  complete('complete'),

  /// M54.
  unavailable('unavailable'),

  /// M41, the only step without a session.
  closed(Routes.customerClosedStep);

  const CustomerStep(this.segment);

  final String? segment;
}

/// What is known about the running session. Lives in memory only and is
/// dropped with the session.
@immutable
sealed class CustomerFlow {
  const CustomerFlow();
}

final class FlowLoading extends CustomerFlow {
  const FlowLoading();
}

/// The record could not be loaded; trying again may help.
final class FlowFailed extends CustomerFlow {
  const FlowFailed(this.error);

  final ApiError error;
}

final class FlowReady extends CustomerFlow {
  const FlowReady(this.view, {this.changed = false});

  final SigningView view;

  /// This version replaced the one the customer was looking at and has to be
  /// reviewed before it can be signed.
  final bool changed;

  bool get canSign => view.declaration != null && !view.locked && !changed;
}

final class FlowSigned extends CustomerFlow {
  const FlowSigned({this.receipt, this.firstName, this.timezone});

  /// Null when the answer of the server was lost.
  final CustomerSignatureReceipt? receipt;
  final String? firstName;
  final String? timezone;
}

enum UnavailableReason {
  /// Expired, used or unknown: the server does not say which.
  expired,

  /// The job or the declaration changed, so this session was withdrawn.
  changed,

  /// The answer to the signature was lost and the server cannot be asked now.
  unconfirmed,
}

final class FlowUnavailable extends CustomerFlow {
  const FlowUnavailable(this.reason);

  final UnavailableReason reason;
}

/// The step to show when [wanted] was asked for in state [flow].
CustomerStep stepFor(CustomerFlow flow, CustomerStep wanted) => switch (flow) {
      FlowLoading() || FlowFailed() => wanted,
      FlowSigned() => CustomerStep.complete,
      FlowUnavailable() => CustomerStep.unavailable,
      FlowReady(:final canSign) => switch (wanted) {
          CustomerStep.sign when canSign => wanted,
          CustomerStep.change => wanted,
          _ => CustomerStep.review,
        },
    };

/// Drawing and consent. Kept while the customer goes back to the review (M20
/// "Review details") and dropped with the session.
class SignatureDraft extends ChangeNotifier {
  SignatureDraft() {
    pad.addListener(notifyListeners);
  }

  final SignaturePadController pad = SignaturePadController();
  bool _consent = false;

  bool get consent => _consent;

  set consent(bool value) {
    _consent = value;
    notifyListeners();
  }

  void reset() {
    _consent = false;
    pad.clear();
  }

  @override
  void dispose() {
    pad.dispose();
    super.dispose();
  }
}

final signatureDraftProvider = Provider.autoDispose<SignatureDraft>((ref) {
  final draft = SignatureDraft();
  ref.onDispose(draft.dispose);
  return draft;
});

final customerFlowProvider =
    NotifierProvider.autoDispose<CustomerFlowController, CustomerFlow>(CustomerFlowController.new);

/// Runs the customer's session: loads the record and sends the signature or the
/// change request. Methods throw an [ApiError] only for problems the current
/// screen has to explain; everything else moves the flow.
class CustomerFlowController extends Notifier<CustomerFlow> {
  CustomerSession? _session;

  @override
  CustomerFlow build() {
    _session = ref.watch(
      customerModeProvider.select((mode) => mode is CustomerModeLocked ? mode.session : null),
    );
    if (_session != null) Future.microtask(_load);
    return const FlowLoading();
  }

  bool _isCurrent(CustomerSession session) => ref.mounted && identical(session, _session);

  Future<void> retry() => _load();

  /// The customer has seen the new version and moves on.
  void acknowledgeChange() {
    if (state case FlowReady(:final view, changed: true)) state = FlowReady(view);
  }

  Future<void> _load({bool changed = false}) async {
    if (!ref.mounted) return;
    final session = _session;
    if (session == null) return;
    state = const FlowLoading();
    try {
      final view = await session.view();
      if (_isCurrent(session)) _show(view, changed: changed);
    } on ApiError catch (error) {
      if (!_isCurrent(session)) return;
      state = switch (SigningProblem.of(error)) {
        SigningProblem.changed => const FlowUnavailable(UnavailableReason.changed),
        SigningProblem.ended => const FlowUnavailable(UnavailableReason.expired),
        _ => _unanswered(session, error),
      };
    }
  }

  /// No answer says nothing about the session: never "expired".
  static CustomerFlow _unanswered(CustomerSession session, ApiError error) =>
      session.signatureUnconfirmed ? const FlowUnavailable(UnavailableReason.unconfirmed) : FlowFailed(error);

  void _show(SigningView view, {bool changed = false}) {
    switch (view.state) {
      case SigningSessionState.ready:
        state = FlowReady(view, changed: changed);
      case SigningSessionState.signed:
        state = const FlowSigned();
      case SigningSessionState.declined:
        _end(requestSent: true);
      case SigningSessionState.closed:
        _end();
      // A session on this phone never asks for a code.
      case SigningSessionState.verify || SigningSessionState.unknown:
        state = const FlowUnavailable(UnavailableReason.expired);
    }
  }

  void _end({bool requestSent = false}) =>
      unawaited(ref.read(customerModeProvider.notifier).endSession(requestSent: requestSent));

  /// "Close session".
  void close() => _end();

  /// Signs exactly the version in [view], the one on screen.
  Future<void> sign(SigningView view, SignatureInk ink, {required DateTime signedAt}) async {
    final session = _session;
    if (session == null) return;
    try {
      final receipt = await session.sign(view.declaration!, ink, signedAt: signedAt);
      if (!_isCurrent(session)) return;
      ref.read(signatureDraftProvider).reset();
      state = FlowSigned(
        receipt: receipt,
        firstName: receipt?.signerFirstName ?? view.signerFirstName,
        timezone: view.timezone,
      );
    } on ApiError catch (error) {
      if (_isCurrent(session)) await _resolve(session, error);
    }
  }

  /// Sends the change request and closes the session (M39 to M41).
  Future<void> decline({required String reasonCode, String? comment}) async {
    final session = _session;
    if (session == null) return;
    try {
      await session.decline(reasonCode: reasonCode, comment: comment);
      if (_isCurrent(session)) _end(requestSent: true);
    } on ApiError catch (error) {
      if (_isCurrent(session)) await _resolve(session, error);
    }
  }

  /// The complete declaration, or null when the flow moved on instead.
  Future<Uint8List?> document() async {
    final session = _session;
    if (session == null) return null;
    try {
      final bytes = await session.document();
      return _isCurrent(session) ? bytes : null;
    } on ApiError catch (error) {
      if (_isCurrent(session)) await _resolve(session, error);
      return null;
    }
  }

  Future<void> _resolve(CustomerSession session, ApiError error) async {
    switch (SigningProblem.of(error)) {
      case SigningProblem.changed:
        ref.read(signatureDraftProvider).reset();
        await _load(changed: true);
      case SigningProblem.waiting:
        ref.read(signatureDraftProvider).reset();
        await _load();
      case SigningProblem.ended:
        ref.read(signatureDraftProvider).reset();
        await _resolveEnded(session);
      case SigningProblem.connection || SigningProblem.rejected:
        throw error;
    }
  }

  /// An earlier attempt whose answer was lost may be what used up the session.
  Future<void> _resolveEnded(CustomerSession session) async {
    final SigningView view;
    try {
      view = await session.view();
    } on ApiError catch (error) {
      if (!_isCurrent(session)) return;
      state = SigningProblem.of(error) == SigningProblem.connection
          ? _unanswered(session, error)
          : const FlowUnavailable(UnavailableReason.expired);
      return;
    }
    if (!_isCurrent(session)) return;
    if (view.state == SigningSessionState.ready) {
      state = const FlowUnavailable(UnavailableReason.expired);
    } else {
      _show(view);
    }
  }
}
