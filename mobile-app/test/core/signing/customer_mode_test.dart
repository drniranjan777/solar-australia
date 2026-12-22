import 'dart:ui' show Offset, Size;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/network/api_error.dart';
import 'package:solara_field/core/platform/device_auth.dart';
import 'package:solara_field/core/signing/customer_mode.dart';
import 'package:solara_field/core/signing/signature_strokes.dart';
import 'package:solara_field/core/signing/signature_widgets.dart';
import 'package:solara_field/core/signing/signing_models.dart';

import '../../support/fakes.dart';
import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/signing_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late TestEnv env;
  late FakeFieldServer server;
  late ProviderContainer container;

  setUp(() async {
    env = TestEnv();
    server = env.useServer();
    container = await env.signedInContainer();
  });

  CustomerModeController mode() => container.read(customerModeProvider.notifier);

  Future<CustomerModeState> settled([ProviderContainer? of]) async {
    final c = of ?? container;
    c.listen(customerModeProvider, (_, _) {});
    for (var i = 0; i < 100 && c.read(customerModeProvider) is CustomerModeRestoring; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 2));
    }
    return c.read(customerModeProvider);
  }

  Future<CustomerSession> begin() async {
    await settled();
    await mode().start(jobId: jobId, requestId: 'request-4');
    return (container.read(customerModeProvider) as CustomerModeLocked).session!;
  }

  Future<SignatureInk> ink() {
    final pad = SignaturePadController();
    addTearDown(pad.dispose);
    const size = Size(300, 135);
    for (final x in [20.0, 120.0]) {
      pad
        ..begin(Offset(x, 90), Duration.zero, size)
        ..extend(Offset(x + 40, 20), const Duration(milliseconds: 20))
        ..extend(Offset(x + 80, 100), const Duration(milliseconds: 40))
        ..end();
    }
    expect(pad.hasEnoughInk(MinimumInk.fromJson(testMinInk)), isTrue);
    return pad.export(inkColour: SignaturePad.ink, strokeWidth: SignaturePad.strokeWidth);
  }

  final at = DateTime.utc(2026, 12, 17, 2);
  Matcher problem(SigningProblem expected) =>
      throwsA(isA<ApiError>().having(SigningProblem.of, 'problem', expected));

  test('the session uses no staff credentials, and its token is not stored', () async {
    final session = await begin();
    expect((await session.view()).signerName, 'Amelia Park');
    expect(await session.document(), testPdf);
    final calls = env.adapter.requests.where((r) => r.path.contains('/signing/'));
    expect(calls, hasLength(2));
    for (final request in calls) {
      expect(request.authorization, isNull);
    }
    final stored = await env.prefs.read('customer_mode.v1');
    expect(stored, contains('request-4'));
    expect(stored, isNot(contains(FakeFieldServer.signingToken)));
  });

  test('a session that cannot start leaves the app as it was', () async {
    await settled();
    server.override =
        (r) => r.path.endsWith('/handover') ? FakeResponse.error(409, 'CUSTOMER_LOCKED') : null;
    await expectLater(mode().start(jobId: jobId, requestId: 'request-4'), problem(SigningProblem.waiting));
    expect(container.read(customerModeProvider), isA<CustomerModeOff>());
    expect(await env.prefs.read('customer_mode.v1'), isNull);
  });

  test('killing the app keeps it locked, without the session', () async {
    await begin();
    final restarted = ProviderContainer(overrides: env.overrides, retry: (_, _) => null);
    addTearDown(restarted.dispose);
    final state = await settled(restarted);
    expect(state, isA<CustomerModeLocked>());
    expect((state as CustomerModeLocked).session, isNull);
  });

  test('only a confirmed owner unlocks, and the server session is closed', () async {
    await begin();
    env.deviceAuth.result = DeviceAuthResult.failed;
    expect(await mode().unlockWithDevice('r'), DeviceAuthResult.failed);
    expect(container.read(customerModeProvider), isA<CustomerModeLocked>());

    env.deviceAuth.result = DeviceAuthResult.confirmed;
    await mode().unlockWithDevice('r');
    expect(container.read(customerModeProvider), isA<CustomerModeOff>());
    expect(await env.prefs.read('customer_mode.v1'), isNull);
    for (var i = 0; i < 100 && !server.signingClosed; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 5));
    }
    expect(server.signingClosed, isTrue);
  });

  test('a wrong password does not unlock, the right one does', () async {
    await begin();
    await expectLater(
      mode().unlockWithPassword('wrong'),
      throwsA(isA<ApiError>().having((e) => e.fieldErrors['password'], 'field error', isNotNull)),
    );
    expect(container.read(customerModeProvider), isA<CustomerModeLocked>());
    await mode().unlockWithPassword(server.password);
    expect(container.read(customerModeProvider), isA<CustomerModeOff>());
  });

  test('ending the session drops it without a connection too, and stays locked', () async {
    await begin();
    server.override = (_) => const FakeResponse.offline();
    await mode().endSession(requestSent: true);
    final state = container.read(customerModeProvider) as CustomerModeLocked;
    expect((state.session, state.requestSent), (null, true));
  });

  test('signs the version shown; a changed one is refused', () async {
    final session = await begin();
    final seen = (await session.view()).declaration!;
    server.signingView = signingViewJson({
      'declaration': {...(signingViewJson()['declaration']! as Map<String, Object?>), 'documentHash': 'c' * 64},
    });
    await expectLater(session.sign(seen, await ink(), signedAt: at), problem(SigningProblem.changed));
    final current = (await session.view()).declaration!;
    expect((await session.sign(current, await ink(), signedAt: at))?.reference, 'SL-1048');
    expect(server.customerSignature!['documentHash'], 'c' * 64);
    expect((await session.view()).state, SigningSessionState.signed);
  });

  test('a signature whose answer was lost is not asked for again', () async {
    final session = await begin();
    final declaration = (await session.view()).declaration!;
    server.loseAnswerTo = '/signature';
    await expectLater(session.sign(declaration, await ink(), signedAt: at), problem(SigningProblem.connection));
    server.loseAnswerTo = null;
    expect(await session.sign(declaration, await ink(), signedAt: at), isNull);
  });

  test('a used session is over', () async {
    final session = await begin();
    await session.decline(reasonCode: 'other', comment: 'Wrong name');
    await expectLater(session.decline(reasonCode: 'other'), problem(SigningProblem.ended));
  });

  test('ink keeps its strokes, fits the API limits and is cleared completely', () async {
    final drawn = await ink();
    final json = drawn.toJson();
    expect(json['strokes'], hasLength(2));
    expect((json['imagePng']! as String).length, lessThan(SignaturePadController.maxImageBase64Length));
    expect('$drawn', 'SignatureInk(***)');

    final pad = SignaturePadController()..begin(Offset.zero, Duration.zero, const Size(300, 135));
    expect(pad.hasEnoughInk(MinimumInk.fromJson(testMinInk)), isFalse, reason: 'a dot is not a signature');
    pad.clear();
    expect(pad.isEmpty, isTrue);
    pad.dispose();
  });
}
