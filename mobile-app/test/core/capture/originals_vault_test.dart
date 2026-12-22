import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/capture/camera_gateway.dart';
import 'package:solara_field/core/capture/originals_vault.dart';

import '../../support/fakes.dart';

void main() {
  late Directory directory;
  late InMemorySecureStore secure;
  late EncryptedOriginalsVault vault;

  EncryptedOriginalsVault open() =>
      EncryptedOriginalsVault(directory: directory, keys: VaultKeyStore(secure), useIsolates: false);

  setUp(() {
    directory = Directory.systemTemp.createTempSync('solara_vault');
    secure = InMemorySecureStore();
    vault = open();
  });
  tearDown(() => directory.deleteSync(recursive: true));

  Uint8List bytes(int length) {
    final random = Random(7);
    return Uint8List.fromList(List.generate(length, (_) => random.nextInt(256)));
  }

  File file(String name) => File('${directory.path}/$name');

  test('round trip over several chunks, also after a restart', () async {
    final original = bytes(600000);
    final name = await vault.write('capture-1', original);
    expect(await open().read(name), original);
    expect(await open().readRange(name, 250000, 20000), original.sublist(250000, 270000));
    expect(await open().readRange(name, 599990, 10), original.sublist(599990));
  });

  test('works in a background isolate', () async {
    final isolated = EncryptedOriginalsVault(directory: directory, keys: VaultKeyStore(secure));
    final original = bytes(1000);
    expect(await isolated.read(await isolated.write('capture-1', original)), original);
  });

  test('nothing readable reaches the disk and no key is stored beside it', () async {
    final name = await vault.write('capture-1', Uint8List.fromList(List.filled(5000, 65)));
    final raw = file(name).readAsBytesSync();
    expect(String.fromCharCodes(raw), isNot(contains('AAAAAAAA')));
    expect(directory.listSync(), hasLength(1));
    expect(secure.values[VaultKeyStore.storageKey], isNotNull);
  });

  test('an original is written once', () async {
    await vault.write('capture-1', bytes(10));
    await expectLater(vault.write('capture-1', bytes(20)), throwsA(isA<VaultException>()));
    expect(await vault.read('capture-1.slrv'), bytes(10));
  });

  test('edited, truncated, extended and swapped files are refused', () async {
    final name = await vault.write('capture-1', bytes(600000));
    final raw = file(name).readAsBytesSync();

    Future<void> refused(List<int> content) async {
      file(name).writeAsBytesSync(content);
      await expectLater(open().read(name), throwsA(isA<VaultException>()));
    }

    await refused([...raw]..[400000] ^= 1);
    await refused([...raw]..[20] ^= 1);
    await refused(raw.sublist(0, raw.length - 1));
    await refused(raw.sublist(0, raw.length ~/ 2));
    await refused([...raw, 0]);
    await refused([]);

    file('capture-2.slrv').writeAsBytesSync(raw);
    await expectLater(open().read('capture-2.slrv'), throwsA(isA<VaultException>()), reason: 'bound to its capture id');
  });

  test('another key cannot read it', () async {
    final name = await vault.write('capture-1', bytes(100));
    secure.values.clear();
    await expectLater(open().read(name), throwsA(isA<VaultException>()));
  });

  test('an interrupted write never looks like an original and is swept', () async {
    file('capture-1.slrv.tmp').writeAsBytesSync(bytes(100));
    final kept = await vault.write('capture-2', bytes(10));
    expect(await vault.exists('capture-1.slrv'), isFalse);
    await vault.sweep();
    expect(directory.listSync().map((e) => e.uri.pathSegments.last), [kept]);
    // The capture can still be stored afterwards.
    await vault.write('capture-1', bytes(100));
  });

  test('delete removes the file; names cannot leave the directory', () async {
    final name = await vault.write('capture-1', bytes(100000));
    await vault.delete(name);
    expect(directory.listSync(), isEmpty);
    await vault.delete(name);
    await expectLater(vault.read('../secret'), throwsA(isA<VaultException>()));
  });

  test('camera files of a killed app are removed, other files are kept', () async {
    file('CAP123.jpg').writeAsBytesSync([1, 2]);
    file('other.jpg').writeAsBytesSync([1, 2]);
    await sweepCameraTemps([directory, Directory('${directory.path}/missing')]);
    expect(directory.listSync().map((e) => e.uri.pathSegments.last), ['other.jpg']);
  });
}
