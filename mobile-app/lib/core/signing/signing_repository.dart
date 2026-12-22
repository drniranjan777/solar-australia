import 'dart:typed_data';

import '../field/feed_repository.dart';
import '../field/field_api.dart';
import '../field/user_scope.dart';
import '../network/api_client.dart';
import '../network/json_reader.dart';
import '../sync/field_actions.dart';
import '../sync/pending_actions.dart';
import '../time/site_time.dart';
import 'signature_strokes.dart';
import 'signing_models.dart';

/// Declarations and signature requests of the signed-in user, and the start of
/// customer signing. Signing order and eligibility are decided by the server.
class SigningRepository {
  SigningRepository({
    required this._client,
    required this._feeds,
    required this._actions,
    required this._scope,
  });

  final ApiClient _client;
  final FeedRepository _feeds;
  final PendingActionStore _actions;
  final UserScope _scope;

  /// M17; cached.
  Stream<Feed<JobSignatures>> signatures(String jobId) => _feeds.read(
        'signatures.$jobId',
        () => _client.getJson('/field/jobs/$jobId/signatures'),
        JobSignatures.fromJson,
      );

  /// M18, M44, M53; the cached copy can be read but not signed.
  Stream<Feed<SignatureRequest>> request(String requestId) => _feeds.read(
        'signature-request.$requestId',
        () => _client.getJson('/field/signature-requests/$requestId'),
        SignatureRequest.fromJson,
      );

  /// M25; cached. 403 `NOT_JOB_DESIGNER` for anyone else.
  Stream<Feed<DesignReview>> designReview(String jobId) => _feeds.read(
        'design-review.$jobId',
        () => _client.getJson('/field/jobs/$jobId/design-review'),
        DesignReview.fromJson,
      );

  /// Signs exactly the version in [request]. A repeat after a lost answer
  /// returns the first signature. Throws `ApiError`: `DOCUMENT_CHANGED`,
  /// `ALREADY_SIGNED`, `CREDENTIAL_INVALID`, `CANNOT_SIGN`,
  /// `WORDING_NOT_CONFIGURED`, `SIGNATURE_TOO_SMALL`.
  Future<SignatureReceipt> sign(SignatureRequest request, SignatureInk ink, {required DateTime signedAt}) =>
      _actions.run(
        _scope,
        FieldAction.professionalSignature,
        request.requestId,
        (id) => FieldApi.parse(
          () => _client.postJson('/field/signature-requests/${request.requestId}/signatures', body: {
            'clientSignatureId': id,
            'consent': true,
            'consentTextVersion': request.consentTextVersion,
            'documentHash': request.documentHash,
            ...ink.toJson(),
            'signedAtDevice': isoWithOffset(signedAt),
          }),
          SignatureReceipt.fromJson,
        ),
      );

  /// M37. Never cached: it names the customer's contact details.
  Future<LinkOptions> linkOptions(String jobId) => FieldApi.parse(
        () => _client.getJson('/field/jobs/$jobId/customer-signing/link-options'),
        LinkOptions.fromJson,
      );

  /// Sends a link; an earlier one stops working. Throws `CUSTOMER_LOCKED`
  /// (see [waitingForOf]), `ALREADY_SIGNED`, `DOCUMENT_CHANGED`,
  /// `CHANNEL_UNAVAILABLE`.
  Future<SentLink> sendLink(
    String jobId, {
    required String signatureRequestId,
    required String channel,
    required int ttlHours,
  }) =>
      _actions.run(
        _scope,
        FieldAction.signingLink,
        signatureRequestId,
        (id) => FieldApi.parse(
          () => _client.postJson('/field/jobs/$jobId/customer-signing/links', body: {
            'clientRequestId': id,
            'signatureRequestId': signatureRequestId,
            'channel': channel,
            'ttlHours': ttlHours,
          }),
          SentLink.fromJson,
        ),
      );

  /// Single-use token of a signing session on this phone. Only
  /// `CustomerModeController.start` may call this: the token stays in memory.
  Future<({String token, DateTime expiresAt})> handover(String jobId, {String? requestId}) => FieldApi.parse(
        () => _client.postJson('/field/jobs/$jobId/customer-signing/handover', body: {'signatureRequestId': ?requestId}),
        (json) => (token: json.requireString('signingToken'), expiresAt: json.requireDateTime('expiresAt')),
      );
}

/// Roles still to sign, from a `CUSTOMER_LOCKED` answer.
List<String> waitingForOf(Map<String, Object?> details) => details.stringList('waitingFor');

/// The customer's signing session (`/signing/{token}`), without any staff
/// credentials. Its errors never end the staff session.
class CustomerSigningApi {
  CustomerSigningApi(this._client, this._token);

  final ApiClient _client;
  final String _token;

  String get _base => '/signing/$_token';

  Future<SigningView> view() =>
      FieldApi.parse(() => _client.getJson(_base, authenticated: false), SigningView.fromJson);

  /// The complete declaration as PDF.
  Future<Uint8List> document() => _client.getBytes('$_base/document', authenticated: false);

  Future<CustomerSignatureReceipt> sign(
    SigningDeclaration declaration,
    SignatureInk ink, {
    required DateTime signedAt,
  }) =>
      FieldApi.parse(
        () => _client.postJson('$_base/signature', authenticated: false, body: {
          'consent': true,
          'consentTextVersion': declaration.consentTextVersion,
          'documentHash': declaration.documentHash,
          ...ink.toJson(),
          'signedAtClient': isoWithOffset(signedAt),
        }),
        CustomerSignatureReceipt.fromJson,
      );

  Future<void> decline({required String reasonCode, String? comment}) => _client.postNoContent(
        '$_base/decline',
        authenticated: false,
        body: {'reasonCode': reasonCode, 'comment': ?comment},
      );

  Future<void> close() => _client.postNoContent('$_base/close', authenticated: false);
}
