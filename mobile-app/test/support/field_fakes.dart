import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:dio/dio.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/capture/barcode_gateway.dart';
import 'package:solara_field/core/capture/camera_gateway.dart';
import 'package:solara_field/core/capture/location_gateway.dart';
import 'package:solara_field/core/capture/originals_vault.dart';
import 'package:solara_field/core/capture/storage_gateway.dart';
import 'package:solara_field/core/notifications/push_gateway.dart';
import 'package:solara_field/core/documents/document_picker.dart';
import 'package:solara_field/core/documents/pdf_view.dart';
import 'package:solara_field/core/platform/device_auth.dart';
import 'package:solara_field/core/platform/external_apps.dart';
import 'package:solara_field/core/sync/background_sync.dart';

import 'fakes.dart';
import 'field_fixtures.dart';
import 'signing_fixtures.dart';

/// A valid 16 x 12 JPEG.
final Uint8List testJpeg = base64Decode(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABQODxIPDRQSEBIXFRQYHjIhHhwcHj0sLiQySUBMS0dARkVQWnNiUFVtVkVGZIhlbXd7gYKBTmCNl4x9'
  'lnN+gXz/2wBDARUXFx4aHjshITt8U0ZTfHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHz/wAARCAAMABADASIA'
  'AhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEI'
  'I0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKj'
  'pKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcI'
  'CQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNE'
  'RUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna'
  '4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwAooorc5T//2Q==',
);

/// Camera without hardware. Every picture returns [image].
class FakeCameraGateway implements CameraGateway {
  FakeCameraGateway({Uint8List? image, this.problem, this.canSwitch = true}) : image = image ?? testJpeg;

  Uint8List image;

  /// Thrown by [open] when set.
  CameraProblem? problem;
  bool canSwitch;

  /// Thrown by the next shutter presses when set.
  Object? pictureError;

  /// Camera file handed over with each still.
  String? tempPath;
  final List<FakeCameraSession> sessions = [];

  FakeCameraSession get last => sessions.last;

  @override
  Future<CameraSession> open(CameraFacing facing) async {
    if (problem != null) throw CameraGatewayException(problem!);
    final session = FakeCameraSession(this, facing);
    sessions.add(session);
    return session;
  }
}

class FakeCameraSession implements CameraSession {
  FakeCameraSession(this._gateway, this.facing);

  final FakeCameraGateway _gateway;
  bool torch = false;
  bool disposed = false;
  int pictures = 0;

  @override
  final CameraFacing facing;

  @override
  bool get canSwitch => _gateway.canSwitch;

  @override
  Widget buildPreview() => const ColoredBox(key: Key('fake.preview'), color: Color(0xFF44606A));

  @override
  Future<bool> setTorch(bool on) async {
    torch = on;
    return facing == CameraFacing.rear;
  }

  @override
  Future<CameraStill> takePicture() async {
    pictures++;
    if (_gateway.pictureError != null) throw _gateway.pictureError!;
    return CameraStill(bytes: _gateway.image, tempPath: _gateway.tempPath, mimeType: 'image/jpeg');
  }

  @override
  Future<void> dispose() async => disposed = true;
}

/// Position source driven by the test. [current] is replayed to new listeners.
class FakeLocationGateway implements LocationGateway {
  FakeLocationGateway({this.granted = LocationAccess.granted, this.current});

  LocationAccess granted;
  LocationReading? current;
  final StreamController<LocationReading> _readings = StreamController<LocationReading>.broadcast();

  /// Screens listening now; must be 0 whenever no capture screen is open.
  int listeners = 0;

  void emit(LocationReading reading) {
    current = reading;
    _readings.add(reading);
  }

  @override
  Future<LocationAccess> access() async => granted;

  @override
  Stream<LocationReading> watch() {
    late final StreamController<LocationReading> out;
    StreamSubscription<LocationReading>? source;
    out = StreamController<LocationReading>(
      onListen: () {
        listeners++;
        if (current != null) out.add(current!);
        source = _readings.stream.listen(out.add);
      },
      onCancel: () async {
        listeners--;
        await source?.cancel();
      },
    );
    return out.stream;
  }
}

/// A reading near the fixture pin; pass [farLat] for an out-of-range one.
LocationReading reading({
  double lat = nearLat,
  double lng = pinLng,
  double? accuracyM = 6,
  DateTime? at,
  bool mock = false,
}) =>
    LocationReading(lat: lat, lng: lng, accuracyM: accuracyM, fixAt: (at ?? DateTime.now()).toUtc(), provider: 'fused', mock: mock);

class FakeBarcodeGateway implements BarcodeGateway {
  FakeBarcodeGateway([this.codes = const []]);

  /// Codes found in the next still.
  List<DecodedCode> codes;

  @override
  Future<List<DecodedCode>> decode(CameraStill still) async => codes;
}

class FakeStorageGateway implements StorageGateway {
  FakeStorageGateway({this.free = 8000000000});

  int? free;

  @override
  Future<int?> freeBytes() async => free;

  @override
  Future<void> excludeFromBackup(String path) async {}
}

/// Vault kept in memory, for tests that do not check the file format.
class InMemoryVault implements OriginalsVault {
  final Map<String, Uint8List> files = {};

  @override
  Future<String> write(String captureId, Uint8List bytes) async {
    final name = '$captureId.slrv';
    if (files.containsKey(name)) throw const VaultException('this original is already stored');
    files[name] = Uint8List.fromList(bytes);
    return name;
  }

  @override
  Future<Uint8List> read(String fileName) async =>
      files[fileName] ?? (throw const VaultException('the original is not on this device'));

  @override
  Future<Uint8List> readRange(String fileName, int start, int length) async =>
      Uint8List.sublistView(await read(fileName), start, start + length);

  @override
  Future<bool> exists(String fileName) async => files.containsKey(fileName);

  @override
  Future<void> delete(String fileName) async => files.remove(fileName);

  @override
  Future<void> sweep() async {}
}

class FakeExternalApps implements ExternalApps {
  bool available = true;
  final List<String> dialled = [];
  final List<String> messaged = [];
  final List<({double lat, double lng, String label})> maps = [];

  @override
  Future<bool> dial(String e164) async {
    dialled.add(e164);
    return available;
  }

  @override
  Future<bool> message(String e164) async {
    messaged.add(e164);
    return available;
  }

  @override
  Future<bool> openMap({required double lat, required double lng, required String label}) async {
    maps.add((lat: lat, lng: lng, label: label));
    return available;
  }
}

/// Answers "Return to app" with [result].
class FakeDeviceAuth implements DeviceAuth {
  DeviceAuthResult result = DeviceAuthResult.confirmed;
  final List<String> reasons = [];

  @override
  Future<DeviceAuthResult> confirm(String reason) async {
    reasons.add(reason);
    return result;
  }
}

class FakeScreenProtection implements ScreenProtection {
  bool on = false;

  @override
  Future<void> set({required bool on}) async => this.on = on;
}

class FakePickedDocument implements PickedDocument {
  FakePickedDocument(this.name, this.bytes);

  @override
  final String name;
  final Uint8List bytes;
  bool discarded = false;

  @override
  Future<int> length() async => bytes.length;

  @override
  Future<Uint8List> read() async => bytes;

  @override
  Future<void> discardTemp() async => discarded = true;
}

/// Hands over [next]; null is a closed picker.
class FakeDocumentPicker implements DocumentPicker {
  FakePickedDocument? next;
  int opened = 0;

  @override
  Future<PickedDocument?> pick() async {
    opened++;
    return next;
  }
}

/// Renders [pages] blank pages for anything that starts with `%PDF`.
class FakePdfRenderer implements PdfRenderer {
  int pages = 2;
  int openCount = 0;

  @override
  Future<PdfPages> open(Uint8List bytes) async {
    if (bytes.length < 4 || bytes[0] != 0x25) throw const FormatException('not a PDF');
    openCount++;
    return _FakePdfPages(this);
  }
}

class _FakePdfPages implements PdfPages {
  _FakePdfPages(this._renderer);

  final FakePdfRenderer _renderer;

  @override
  int get count => _renderer.pages;

  @override
  Future<Uint8List> render(int number, double width) async => testJpeg;

  @override
  Future<void> close() async => _renderer.openCount--;
}

class FakeBackgroundSync implements BackgroundSyncScheduler {
  int scheduled = 0;

  @override
  Future<void> schedule({Duration? initialDelay}) async => scheduled++;
}

class FakePushGateway implements PushGateway {
  final StreamController<void> _signals = StreamController<void>.broadcast();

  final StreamController<String> tokenChanges = StreamController<String>.broadcast();
  final StreamController<void> openings = StreamController<void>();

  /// Current address; null as without a push provider.
  String? token;
  int forgotten = 0;

  void signal() => _signals.add(null);

  @override
  Stream<void> get signals => _signals.stream;

  @override
  Stream<String> get tokens => Stream.multi((events) {
        if (token case final token?) events.add(token);
        final changes = tokenChanges.stream.listen(events.add);
        events.onCancel = changes.cancel;
      });

  @override
  Stream<void> get opened => openings.stream;

  @override
  Future<void> forget() async => forgotten++;
}

/// In-memory field API behind a [FakeHttpAdapter], following
/// `docs/contracts/field-api.md`. It stores uploads, assets, serials, attempts,
/// check-ins, site reviews, reports, documents, signatures and submissions, so
/// whole flows can be tested.
///
/// [override] answers a request first when it returns a response; use it to
/// script errors or lost connections.
class FakeFieldServer {
  FakeFieldServer({this.partSize}) : packages = {jobId: packageJson()};

  /// Multipart uploads with parts of this size; null sends single uploads.
  final int? partSize;

  /// Package body by job id. Change a body together with its `etag`.
  final Map<String, Map<String, Object?>> packages;
  Map<String, Object?>? me;
  Map<String, Object?> home = homeJson();
  Map<String, Object?> profile = profileJson();
  final Map<String, Map<String, Object?>> jobLists = {
    'today': jobListJson([jobListItemJson()]),
    'upcoming': jobListJson([]),
    'completed': jobListJson([]),
  };
  List<Map<String, Object?>> notifications = [];
  FutureOr<FakeResponse?> Function(RecordedRequest request)? override;

  /// Adds `Date` to every answer, like the real API.
  DateTime Function()? serverTime;

  /// `restrictedReason` for the next assets; answers 202.
  String? restrictAssets;

  /// Values already used on another job.
  final Set<String> takenSerials = {};

  final Map<String, FakeUpload> uploads = {};
  final Map<String, Map<String, Object?>> assets = {};
  final Map<String, Map<String, Object?>> serials = {};
  final Map<String, Map<String, Object?>> checkIns = {};
  final Map<String, Map<String, Object?>> siteReviews = {};
  final List<Map<String, Object?>> captureEvents = [];

  /// Client attempt id → server attempt id, and the submitted ones.
  final Map<String, String> attempts = {};
  final Set<String> submitted = {};
  final List<String> readNotifications = [];

  /// Corrections and holds by id; see [issueJson].
  final Map<String, Map<String, Object?>> issues = {};

  /// Accepted resubmissions, holds, escalations and declaration reports by
  /// client id.
  final Map<String, Map<String, Object?>> resubmissions = {};
  final Map<String, Map<String, Object?>> reports = {};

  Map<String, Object?> jobSignatures = jobSignaturesJson();

  /// Signature requests by id; see [signatureRequestJson].
  final Map<String, Map<String, Object?>> signatureRequests = {'request-1': signatureRequestJson()};
  final Map<String, Map<String, Object?>> signatures = {};

  /// Null answers 403 `NOT_JOB_DESIGNER`.
  Map<String, Object?>? designReview = designReviewJson();
  Map<String, Object?> linkOptions = linkOptionsJson();
  final Map<String, Map<String, Object?>> sentLinks = {};

  /// Customer session behind the handover token [signingToken].
  static const String signingToken = 'handover-token-1';
  Map<String, Object?> signingView = signingViewJson();
  Map<String, Object?>? customerSignature;
  Map<String, Object?>? decline;
  bool signingClosed = false;

  Map<String, Object?> handoff = handoffJson();
  final Map<String, Map<String, Object?>> submissions = {};

  final List<Map<String, Object?>> jobDocuments = [];
  final Map<String, Map<String, Object?>> documents = {};
  final Map<String, FakeUpload> documentUploads = {};

  /// Receipt time of photos.
  DateTime Function() now = DateTime.now;

  /// Attempts by task id.
  final Map<String, List<Map<String, Object?>>> taskHistory = {};

  /// A POST whose path ends with this is carried out, but its answer is lost.
  String? loseAnswerTo;

  /// Password accepted by `POST /auth/password/confirm`.
  String password = 'correct horse';

  Future<FakeResponse> handle(RecordedRequest request) async {
    final answer = await override?.call(request) ?? _answer(request);
    final lost = loseAnswerTo;
    if (lost != null && request.method == 'POST' && request.path.endsWith(lost)) return const FakeResponse.offline();
    final time = serverTime?.call();
    if (time == null || answer.offline) return answer;
    return FakeResponse(answer.statusCode, answer.body, {...answer.headers, 'date': _httpDate(time)});
  }

  FakeResponse _answer(RecordedRequest request) {
    if (request.uri.host == 'storage.test') return _put(request);
    final path = request.uri.pathSegments.skipWhile((s) => s != 'field' && s != 'auth' && s != 'signing').toList();
    return switch ((request.method, path)) {
      ('GET', ['auth', 'me']) => FakeResponse(200, me ?? meJson()),
      ('POST', ['auth', 'password', 'confirm']) => request.json['password'] == password
          ? const FakeResponse(204)
          : FakeResponse.error(400, 'VALIDATION_FAILED', extra: {
              'fieldErrors': {
                'password': ['That password is incorrect.'],
              },
            }),
      (_, ['auth', ...]) => const FakeResponse(204),
      (_, ['signing', final token, ...final rest]) => _signing(request, token, rest),
      ('GET', ['field', 'issues']) => FakeResponse(200, {'items': _issueRows(request.uri.queryParameters['status'])}),
      ('GET', ['field', 'issues', final id]) => _found(issues[id]),
      ('POST', ['field', 'issues', final id, 'resubmissions']) => _resubmit(id, request.json),
      ('POST', ['field', 'issues', _, 'escalations']) => _report(request.json, escalation: true),
      ('POST', ['field', 'tasks', _, 'compliance-holds']) => _report(request.json),
      ('POST', ['field', 'signature-requests', _, 'issues']) => _report(request.json, declaration: true),
      ('GET', ['field', 'jobs', _, 'signatures']) => FakeResponse(200, jobSignatures),
      ('GET', ['field', 'signature-requests', final id]) => _found(signatureRequests[id]),
      ('POST', ['field', 'signature-requests', final id, 'signatures']) => _sign(id, request.json),
      ('GET', ['field', 'jobs', _, 'design-review']) =>
        designReview == null ? FakeResponse.error(403, 'NOT_JOB_DESIGNER') : FakeResponse(200, designReview),
      ('GET', ['field', 'jobs', _, 'customer-signing', 'link-options']) => FakeResponse(200, linkOptions),
      ('POST', ['field', 'jobs', _, 'customer-signing', 'links']) =>
        FakeResponse(201, sentLinks[request.json['clientRequestId']! as String] ??= sentLinkJson()),
      ('POST', ['field', 'jobs', _, 'customer-signing', 'handover']) =>
        const FakeResponse(201, {'signingToken': signingToken, 'expiresAt': '2026-12-17T03:19:00.000Z'}),
      ('GET', ['field', 'jobs', _, 'handoff']) => FakeResponse(200, handoff),
      ('POST', ['field', 'jobs', _, 'field-submissions']) => _submission(request.json),
      ('GET', ['field', 'jobs', _, 'field-submissions', 'latest']) => _found(submissions.values.lastOrNull),
      ('GET', ['field', 'jobs', _, 'documents']) => FakeResponse(200, jobDocuments),
      ('POST', ['field', 'jobs', _, 'documents', 'uploads']) => _startDocument(request.json),
      ('POST', ['field', 'jobs', _, 'documents']) => _document(request.json),
      ('GET', ['field', 'documents', final id, 'download-url']) =>
        FakeResponse(200, {'url': 'https://storage.test/download/$id', 'expiresAt': '2026-12-17T03:19:00.000Z'}),
      ('GET', ['field', 'me']) => FakeResponse(200, profile),
      ('GET', ['field', 'home']) => FakeResponse(200, home),
      ('GET', ['field', 'jobs']) => FakeResponse(200, jobLists[request.uri.queryParameters['scope']]),
      ('GET', ['field', 'jobs', final id, 'package']) => _package(request, id),
      ('GET', ['field', 'jobs', _, 'contacts']) => FakeResponse(200, contactsJson()),
      ('GET', ['field', 'notifications']) => FakeResponse(200, notificationPageJson(notifications)),
      ('POST', ['field', 'notifications', final id]) || ('POST', ['field', 'notifications', final id, 'read']) =>
        _read(id),
      ('POST', ['field', 'jobs', _, 'check-ins']) => _checkIn(request.json),
      ('POST', ['field', 'jobs', _, 'site-review-requests']) => _siteReview(request.json),
      ('POST', ['field', 'uploads']) => _startUpload(request.json),
      ('GET', ['field', 'uploads', final id]) => _uploadPlan(id),
      ('POST', ['field', 'uploads', final id, 'complete']) => _completeUpload(id),
      ('GET', ['field', 'tasks', final id, 'history']) => FakeResponse(200, {'attempts': taskHistory[id] ?? const <Object?>[]}),
      ('POST', ['field', 'tasks', _, 'attempts']) => _openAttempt(request.json['clientAttemptId']! as String),
      ('POST', ['field', 'tasks', _, 'attempts', final id, 'submit']) => _submit(id, request.json),
      ('POST', ['field', 'tasks', _, 'assets']) => _asset(request.json),
      ('POST', ['field', 'tasks', _, 'capture-events']) => _captureEvent(request.json),
      ('POST', ['field', 'tasks', _, 'serials']) => _serial(request.json),
      ('GET', ['field', 'serials', 'duplicate-check']) => FakeResponse(200, {
          'duplicate': takenSerials.contains(request.uri.queryParameters['value']),
          'scope': takenSerials.contains(request.uri.queryParameters['value']) ? 'tenant' : null,
          'existing': null,
        }),
      _ => FakeResponse.error(404, 'NOT_FOUND'),
    };
  }

  static FakeResponse _found(Map<String, Object?>? body) =>
      body == null ? FakeResponse.error(404, 'NOT_FOUND') : FakeResponse(200, body);

  List<Map<String, Object?>> _issueRows(String? status) => [
        for (final issue in issues.values)
          if (status == 'all' || (issue['status'] == 'open') == (status == 'open')) issueRowOf(issue),
      ];

  FakeResponse _resubmit(String id, Map<String, Object?> body) {
    final clientId = body['clientResubmissionId']! as String;
    final replay = resubmissions[clientId];
    if (replay != null) return FakeResponse(201, replay);
    final issue = issues[id];
    if (issue == null) return FakeResponse.error(404, 'NOT_FOUND');
    if (issue['status'] != 'open') return FakeResponse.error(409, 'ISSUE_CLOSED');
    issue['status'] = 'resubmitted';
    return FakeResponse(201, resubmissions[clientId] = resubmissionJson());
  }

  FakeResponse _report(Map<String, Object?> body, {bool escalation = false, bool declaration = false}) {
    final known = reports.length + 1;
    final stored = reports[body['clientRequestId']! as String] ??= {...body, 'no': known};
    final number = stored['no'];
    return FakeResponse(
      201,
      escalation
          ? {'holdIssueId': 'hold-$number', 'holdReference': 'CMP-000$number', 'status': 'open'}
          : {
              'issueId': 'hold-$number',
              'reference': '${declaration ? 'REQ' : 'CMP'}-000$number',
              'status': 'open',
              if (!declaration) ...{'blocksApproval': true, 'taskStatus': 'on_hold'},
            },
    );
  }

  FakeResponse _sign(String id, Map<String, Object?> body) {
    final request = signatureRequests[id];
    if (request == null) return FakeResponse.error(404, 'NOT_FOUND');
    final clientId = body['clientSignatureId']! as String;
    final replay = signatures[clientId];
    if (replay != null) return FakeResponse(201, {...replay, 'replayed': true});
    if (request['status'] == 'signed') return FakeResponse.error(409, 'ALREADY_SIGNED');
    if (request['documentHash'] != body['documentHash']) return FakeResponse.error(409, 'DOCUMENT_CHANGED');
    request
      ..['status'] = 'signed'
      ..['canSign'] = false
      ..['signedAt'] = '2026-12-17T02:04:00.000Z';
    return FakeResponse(
      201,
      signatures[clientId] = {
        'signatureId': 'signature-${signatures.length + 1}',
        'signedAt': '2026-12-17T02:04:00.000Z',
        'declarationVersion': request['declarationVersion'],
        'replayed': false,
      },
    );
  }

  FakeResponse _signing(RecordedRequest request, String token, List<String> rest) {
    if (request.authorization != null) return FakeResponse.error(400, 'STAFF_TOKEN_SENT');
    if (token != signingToken) return FakeResponse.error(401, 'SIGNING_TOKEN_INVALID');
    final state = customerSignature != null ? 'signed' : decline != null ? 'declined' : signingClosed ? 'closed' : null;
    switch ((request.method, rest)) {
      case ('GET', []):
        return FakeResponse(200, state == null ? signingView : endedSigningViewJson(state));
      case ('GET', ['document']):
        return FakeResponse(200, testPdf, {'content-type': 'application/pdf'});
      case ('POST', ['close']):
        signingClosed = true;
        return const FakeResponse(204);
      case ('POST', _) when state != null:
        return FakeResponse.error(410, 'LINK_USED');
      case ('POST', ['signature']):
        final declaration = signingView['declaration']! as Map;
        if (declaration['documentHash'] != request.json['documentHash']) {
          return FakeResponse.error(409, 'DOCUMENT_CHANGED');
        }
        customerSignature = request.json;
        return FakeResponse(201, customerSignatureJson());
      case ('POST', ['decline']):
        decline = request.json;
        return const FakeResponse(204);
      default:
        return FakeResponse.error(404, 'NOT_FOUND');
    }
  }

  FakeResponse _submission(Map<String, Object?> body) {
    final id = body['clientSubmissionId']! as String;
    if (!submissions.containsKey(id) && submissions.isNotEmpty) return FakeResponse.error(409, 'ALREADY_SUBMITTED');
    if (handoff['canSubmit'] != true) {
      return FakeResponse.error(409, (handoff['blockedReasons']! as List).first as String);
    }
    return FakeResponse(201, submissions[id] ??= submissionJson());
  }

  FakeResponse _startDocument(Map<String, Object?> body) {
    final id = 'document-upload-${body['clientDocumentId']}';
    final duplicate = documents.values.where((d) => d['sha256'] == body['sha256']).firstOrNull;
    if (duplicate != null) {
      return FakeResponse.error(409, 'DUPLICATE_FILE', extra: {
        'details': {
          'documentId': duplicate['documentId'],
          'fileName': duplicate['fileName'],
          'versionLabel': duplicate['versionLabel'],
        },
      });
    }
    final resumed = documentUploads.containsKey(id);
    final upload = documentUploads[id] ??= FakeUpload(
      id: id,
      clientAssetId: body['fileName']! as String,
      sha256: body['sha256']! as String,
      sizeBytes: body['sizeBytes']! as int,
      partSize: partSize,
    );
    if (upload.status == 'failed') {
      upload
        ..status = 'open'
        ..parts.clear();
    }
    final plan = upload.plan(resumed: resumed);
    final single = plan.remove('single') as Map<String, Object?>?;
    return FakeResponse(201, {
      ...plan,
      'putUrl': single?['url'],
      'headers': single?['headers'] ?? const <String, Object?>{},
      'uploadedParts': [for (final p in upload.parts.entries) {'partNo': p.key, 'size': p.value.length}],
    });
  }

  FakeResponse _document(Map<String, Object?> body) {
    final id = body['clientDocumentId']! as String;
    final known = documents[id];
    if (known == null) {
      final upload = documentUploads[body['uploadId']];
      if (upload == null) return FakeResponse.error(404, 'NOT_FOUND');
      final bytes = [for (final n in upload.parts.keys.toList()..sort()) ...upload.parts[n]!];
      if (sha256.convert(bytes).toString() != upload.sha256) return _failUpload(upload, 'CHECKSUM_MISMATCH');
      upload.status = 'verified';
      documents[id] = {
        ...documentReceiptJson(fileName: upload.clientAssetId),
        'sha256': upload.sha256,
        'request': body,
      };
    }
    final answer = {...documents[id]!}
      ..remove('sha256')
      ..remove('request');
    return FakeResponse(201, answer);
  }

  FakeResponse _package(RecordedRequest request, String id) {
    final body = packages[id];
    if (body == null) return FakeResponse.error(404, 'NOT_FOUND');
    final etag = body['etag']! as String;
    final sent = request.headers['If-None-Match'] ?? request.headers['if-none-match'];
    return sent == etag ? FakeResponse(304, null, {'etag': etag}) : FakeResponse(200, body, {'etag': etag});
  }

  FakeResponse _read(String id) {
    readNotifications.add(id);
    return const FakeResponse(204);
  }

  FakeResponse _checkIn(Map<String, Object?> body) {
    final id = body['clientCheckInId']! as String;
    final reviewed = siteReviews.values.any((r) => r['checkInClientId'] == id);
    final distance = body['distanceMDevice'] as num?;
    final inRange = distance != null && distance <= 100;
    return FakeResponse(
      201,
      checkIns[id] ??= {
        ...body,
        'checkInId': 'server-$id',
        'status': inRange ? 'in_range' : (reviewed ? 'review_requested' : (distance == null ? 'no_fix' : 'out_of_range')),
        'accepted': inRange || reviewed,
        'flags': <String>[],
        'receivedLocal': '08:36 AEDT',
        'distanceMServer': distance,
      },
    );
  }

  FakeResponse _siteReview(Map<String, Object?> body) => FakeResponse(
        201,
        siteReviews[body['clientRequestId']! as String] ??= {...body, 'requestId': 'r', 'reference': 'REQ-0001', 'status': 'open'},
      );

  FakeResponse _startUpload(Map<String, Object?> body) {
    final id = 'upload-${uploads.length + 1}';
    final existing = uploads.values.where((u) => u.clientAssetId == body['clientAssetId'] && u.status != 'failed').firstOrNull;
    // The same session starts again from the first part.
    if (existing != null && const {'lapsed', 'expired'}.contains(existing.status)) {
      existing
        ..status = 'open'
        ..parts.clear()
        ..restarts += 1;
    }
    final upload = existing ??
        (uploads[id] = FakeUpload(
          id: id,
          clientAssetId: body['clientAssetId']! as String,
          sha256: body['sha256']! as String,
          sizeBytes: body['sizeBytes']! as int,
          partSize: partSize,
        ));
    return FakeResponse(existing == null ? 201 : 200, upload.plan(resumed: existing != null));
  }

  FakeResponse _uploadPlan(String id) {
    final upload = uploads[id];
    if (upload == null) return FakeResponse.error(404, 'NOT_FOUND');
    if (upload.status == 'lapsed') return FakeResponse.error(409, 'UPLOAD_EXPIRED');
    return FakeResponse(200, upload.plan(resumed: true));
  }

  FakeResponse _put(RecordedRequest request) {
    final [uploadId, part] = request.uri.pathSegments;
    if (uploadId == 'download') return FakeResponse(200, testPdf, {'content-type': 'application/pdf'});
    (uploads[uploadId] ?? documentUploads[uploadId])!.parts[int.parse(part)] = request.body! as Uint8List;
    return FakeResponse(200, null, {'etag': '"etag-$part"'});
  }

  FakeResponse _completeUpload(String id) {
    final upload = uploads[id]!;
    if (upload.status == 'lapsed') return FakeResponse.error(409, 'UPLOAD_EXPIRED');
    if (upload.status == 'expired') return FakeResponse.error(409, 'UPLOAD_CLOSED');
    final bytes = [for (final n in upload.parts.keys.toList()..sort()) ...upload.parts[n]!];
    if (bytes.length != upload.sizeBytes) return _failUpload(upload, 'UPLOAD_INCOMPLETE');
    if (sha256.convert(bytes).toString() != upload.sha256) return _failUpload(upload, 'CHECKSUM_MISMATCH');
    upload.status = 'verified';
    return FakeResponse(200, {
      'uploadId': id,
      'verified': true,
      'status': 'verified',
      'sha256': upload.sha256,
      'serverReceivedAt': '2026-12-16T21:40:00.000Z',
    });
  }

  FakeResponse _failUpload(FakeUpload upload, String code) {
    upload.status = 'failed';
    return FakeResponse.error(422, code);
  }

  FakeResponse _openAttempt(String clientId) {
    final id = attempts.putIfAbsent(clientId, () => 'attempt-${attempts.length + 1}');
    return FakeResponse(201, {'attemptId': id, 'attemptNo': 1, 'status': 'open', 'existing': false});
  }

  FakeResponse _submit(String id, Map<String, Object?> body) {
    // Like the API, which refuses unknown fields.
    if (!const {'deviceSubmittedAt', 'note', 'changeKind'}.containsAll(body.keys)) {
      return FakeResponse.error(422, 'VALIDATION_FAILED');
    }
    submitted.add(id);
    return FakeResponse(200, {'attemptId': id, 'status': 'submitted', 'issueId': null});
  }

  FakeResponse _asset(Map<String, Object?> body) {
    final id = body['clientAssetId']! as String;
    if (uploads[body['uploadId']]?.status != 'verified') return FakeResponse.error(422, 'UPLOAD_NOT_VERIFIED');
    final attempt = attempts.putIfAbsent(body['clientAttemptId']! as String, () => 'attempt-${attempts.length + 1}');
    if (submitted.contains(attempt)) return FakeResponse.error(409, 'ATTEMPT_CLOSED');
    final answer = assets[id] ??= {
      ...body,
      'assetId': 'asset-$id',
      'reference': 'EV-${assets.length + 1}',
      'reviewState': restrictAssets == null ? 'pending' : 'restricted',
      'restrictedReason': restrictAssets,
      'locationStatus': 'ok',
      'distanceMServer': body['distanceMDevice'],
      'withinRadius': true,
      'flags': <String>[],
      'serverReceivedAt': now().toUtc().toIso8601String(),
      'attemptId': attempt,
      'existing': false,
    };
    return FakeResponse(restrictAssets == null ? 201 : 202, answer);
  }

  FakeResponse _captureEvent(Map<String, Object?> body) {
    captureEvents.add(body);
    return const FakeResponse(201, {'eventId': 'event-1'});
  }

  FakeResponse _serial(Map<String, Object?> body) {
    if (!assets.containsKey(body['sourceClientAssetId'])) return FakeResponse.error(422, 'SOURCE_ASSET_REQUIRED');
    if (takenSerials.contains(body['value'])) {
      return FakeResponse.error(409, 'DUPLICATE_SERIAL', message: 'This serial is already recorded.', extra: {
        'details': {
          'scope': 'tenant',
          'existing': {
            'jobNumber': 'SL-1021',
            'slotLabel': 'Module 3',
            'capturedAtLocal': '2 Dec • 10:14 AEDT',
            'recordedByName': 'Ravi Shah',
            'status': 'accepted',
          },
        },
      });
    }
    final id = body['clientSerialId']! as String;
    return FakeResponse(
      201,
      serials[id] ??= {
        ...body,
        'serialId': 'serial-$id',
        'status': 'pending_review',
        'formatCheck': 'matched',
        'duplicateScope': null,
        'restrictedReason': null,
        'supersededSerialId': null,
        'existing': false,
      },
    );
  }

  static String _httpDate(DateTime time) {
    final t = time.toUtc();
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    String two(int n) => '$n'.padLeft(2, '0');
    return '${days[t.weekday - 1]}, ${two(t.day)} ${months[t.month - 1]} ${t.year} ${two(t.hour)}:${two(t.minute)}:${two(t.second)} GMT';
  }
}

class FakeUpload {
  FakeUpload({
    required this.id,
    required this.clientAssetId,
    required this.sha256,
    required this.sizeBytes,
    this.partSize,
  });

  final String id;
  final String clientAssetId;
  final String sha256;
  final int sizeBytes;
  final int? partSize;

  /// `open`, `verified`, `failed`, `lapsed` (open on the server, but past its
  /// lifetime) or `expired` (closed by the server's sweep).
  String status = 'open';
  int restarts = 0;
  final Map<int, Uint8List> parts = {};

  Map<String, Object?> plan({required bool resumed}) {
    final size = partSize;
    final count = size == null ? 1 : (sizeBytes / size).ceil();
    Map<String, Object?> target(int part) => {
          'method': 'PUT',
          'url': 'https://storage.test/$id/$part',
          'headers': {Headers.contentTypeHeader: 'image/jpeg'},
          'expiresAt': '2026-12-31T00:00:00.000Z',
        };
    return {
      'status': status,
      'uploadId': id,
      'assetId': 'asset-$clientAssetId',
      'mode': size == null ? 'single' : 'multipart',
      'partSize': size ?? sizeBytes,
      'partCount': count,
      'expiresAt': '2026-12-31T00:00:00.000Z',
      'resumed': resumed,
      'single': size == null ? target(1) : null,
      'parts': [
        if (size != null)
          for (var n = 1; n <= count; n++)
            if (!parts.containsKey(n))
              {...target(n), 'partNo': n, 'sizeBytes': n == count ? sizeBytes - size * (count - 1) : size},
      ],
      'uploadedParts': parts.keys.toList(),
    };
  }
}
