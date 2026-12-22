import 'dart:convert';
import 'dart:io';
import 'dart:isolate';
import 'dart:math';
import 'dart:typed_data';

import 'package:cryptography/cryptography.dart';
import 'package:path/path.dart' as p;

import '../storage/secure_store.dart';

/// A stored original could not be read back intact.
class VaultException implements Exception {
  const VaultException(this.message);

  final String message;

  @override
  String toString() => 'VaultException: $message';
}

/// Encrypted store of evidence originals (field-app-1 §0.6).
abstract interface class OriginalsVault {
  /// Encrypts [bytes] and returns the stored file name. Originals are written
  /// once: an existing file with the same [captureId] is an error.
  Future<String> write(String captureId, Uint8List bytes);

  /// The original, verified in full.
  Future<Uint8List> read(String fileName);

  /// Bytes [start]..[start]+[length] of the original, for one upload part.
  Future<Uint8List> readRange(String fileName, int start, int length);

  Future<bool> exists(String fileName);

  /// Overwrites and deletes the file.
  Future<void> delete(String fileName);

  /// Removes temporary files of interrupted writes.
  Future<void> sweep();
}

/// AES-256 key of the vault: generated once from a CSPRNG and kept only in the
/// Keychain / Keystore, separate from the database key. It survives sign-out,
/// because unsent evidence must stay readable for its owner.
class VaultKeyStore {
  VaultKeyStore(this._store, {Random? random}) : _random = random ?? Random.secure();

  static const String storageKey = 'vault.key.v1';

  final SecureStore _store;
  final Random _random;
  Future<Uint8List>? _pending;

  Future<Uint8List> obtain() => _pending ??= _load();

  Future<Uint8List> _load() async {
    final existing = await _store.read(storageKey);
    if (existing != null) return base64Decode(existing);
    final key = Uint8List.fromList(List.generate(32, (_) => _random.nextInt(256)));
    await _store.write(storageKey, base64Encode(key));
    return key;
  }
}

/// [OriginalsVault] over AES-256-GCM files in app-private storage.
///
/// File layout: `SLRV`, version, 8-byte nonce prefix, chunk size, plaintext
/// size, then one ciphertext + 16-byte tag per chunk. The header, the capture
/// id and the chunk number are authenticated with every chunk, so a truncated,
/// reordered, swapped or edited file never reads as valid. Files are written
/// to a temporary name, flushed and renamed, so an interrupted write leaves
/// nothing under the final name.
class EncryptedOriginalsVault implements OriginalsVault {
  EncryptedOriginalsVault({required this._directory, required this._keys, this._useIsolates = true});

  static const String _extension = '.slrv';
  static const String _tempExtension = '.tmp';

  final Directory _directory;
  final VaultKeyStore _keys;
  final bool _useIsolates;

  String _path(String fileName) {
    if (p.basename(fileName) != fileName) throw const VaultException('invalid file name');
    return p.join(_directory.path, fileName);
  }

  Future<T> _run<T>(Future<T> Function() work) => _useIsolates ? Isolate.run(work) : work();

  @override
  Future<String> write(String captureId, Uint8List bytes) async {
    final key = await _keys.obtain();
    final fileName = '$captureId$_extension';
    final path = _path(fileName);
    await _run(() => _writeFile(path, key, captureId, bytes));
    return fileName;
  }

  @override
  Future<Uint8List> read(String fileName) async {
    final key = await _keys.obtain();
    final path = _path(fileName);
    return _run(() => _readFile(path, key, 0, null));
  }

  @override
  Future<Uint8List> readRange(String fileName, int start, int length) async {
    final key = await _keys.obtain();
    final path = _path(fileName);
    return _run(() => _readFile(path, key, start, length));
  }

  @override
  Future<bool> exists(String fileName) async => File(_path(fileName)).existsSync();

  @override
  Future<void> delete(String fileName) async => secureDelete(File(_path(fileName)));

  @override
  Future<void> sweep() async {
    if (!_directory.existsSync()) return;
    for (final entry in _directory.listSync()) {
      if (entry is File && entry.path.endsWith(_tempExtension)) secureDelete(entry);
    }
  }
}

/// Overwrites a file before deleting it. Flash storage may keep old blocks, so
/// encryption with a device-bound key is the real protection; this removes the
/// plain directory entry and contents.
void secureDelete(File file) {
  if (!file.existsSync()) return;
  final handle = file.openSync(mode: FileMode.writeOnlyAppend);
  try {
    final length = handle.lengthSync();
    handle.setPositionSync(0);
    final zeros = Uint8List(min(length, 64 * 1024));
    for (var left = length; left > 0; left -= zeros.length) {
      handle.writeFromSync(zeros, 0, min(left, zeros.length));
    }
    handle.flushSync();
  } finally {
    handle.closeSync();
  }
  file.deleteSync();
}

const List<int> _magic = [0x53, 0x4C, 0x52, 0x56]; // SLRV
const int _formatVersion = 1;
const int _headerLength = 25;
const int _tagLength = 16;
const int _chunkSize = 256 * 1024;

final AesGcm _cipher = AesGcm.with256bits();

Uint8List _nonce(Uint8List header, int chunk) => Uint8List(12)
  ..setRange(0, 8, header, 5)
  ..buffer.asByteData().setUint32(8, chunk);

List<int> _aad(Uint8List header, String captureId, int chunk) =>
    [...header, ...utf8.encode(captureId), ...(Uint8List(4)..buffer.asByteData().setUint32(0, chunk))];

/// File names are `{captureId}.slrv`; the id is part of the authenticated data.
String _captureIdOf(String path) => p.basenameWithoutExtension(path);

Future<void> _writeFile(String path, Uint8List key, String captureId, Uint8List bytes) async {
  final target = File(path);
  if (target.existsSync()) throw const VaultException('this original is already stored');
  target.parent.createSync(recursive: true);
  final random = Random.secure();
  final header = Uint8List(_headerLength)..setRange(0, 4, _magic);
  header[4] = _formatVersion;
  for (var i = 5; i < 13; i++) {
    header[i] = random.nextInt(256);
  }
  header.buffer.asByteData()
    ..setUint32(13, _chunkSize)
    ..setUint64(17, bytes.length);

  final temp = File('$path${EncryptedOriginalsVault._tempExtension}');
  final secret = SecretKey(key);
  final out = temp.openSync(mode: FileMode.write);
  try {
    out.writeFromSync(header);
    for (var chunk = 0; chunk * _chunkSize < bytes.length; chunk++) {
      final start = chunk * _chunkSize;
      final box = await _cipher.encrypt(
        Uint8List.sublistView(bytes, start, min(start + _chunkSize, bytes.length)),
        secretKey: secret,
        nonce: _nonce(header, chunk),
        aad: _aad(header, captureId, chunk),
      );
      out
        ..writeFromSync(box.cipherText)
        ..writeFromSync(box.mac.bytes);
    }
    out.flushSync();
  } catch (_) {
    out.closeSync();
    temp.deleteSync();
    rethrow;
  }
  out.closeSync();
  temp.renameSync(path);
}

Future<Uint8List> _readFile(String path, Uint8List key, int start, int? length) async {
  final file = File(path);
  if (!file.existsSync()) throw const VaultException('the original is not on this device');
  final input = file.openSync();
  try {
    final header = input.readSync(_headerLength);
    if (header.length != _headerLength || header[4] != _formatVersion) throw const VaultException('unknown file format');
    for (var i = 0; i < _magic.length; i++) {
      if (header[i] != _magic[i]) throw const VaultException('unknown file format');
    }
    final view = header.buffer.asByteData(header.offsetInBytes);
    final chunkSize = view.getUint32(13);
    final total = view.getUint64(17);
    if (chunkSize <= 0) throw const VaultException('damaged file');
    final chunks = (total / chunkSize).ceil();
    if (input.lengthSync() != _headerLength + total + chunks * _tagLength) throw const VaultException('damaged file');

    final end = length == null ? total : start + length;
    if (start < 0 || end > total || end < start) throw const VaultException('range outside the file');
    final result = Uint8List(end - start);
    final secret = SecretKey(key);
    final captureId = _captureIdOf(path);
    for (var chunk = start ~/ chunkSize; chunk * chunkSize < end; chunk++) {
      final chunkStart = chunk * chunkSize;
      final size = min(chunkSize, total - chunkStart);
      input.setPositionSync(_headerLength + chunk * (chunkSize + _tagLength));
      final sealed = input.readSync(size + _tagLength);
      final List<int> plain;
      try {
        plain = await _cipher.decrypt(
          SecretBox(
            Uint8List.sublistView(sealed, 0, size),
            nonce: _nonce(header, chunk),
            mac: Mac(Uint8List.sublistView(sealed, size)),
          ),
          secretKey: secret,
          aad: _aad(header, captureId, chunk),
        );
      } on SecretBoxAuthenticationError {
        throw const VaultException('damaged file');
      }
      final from = max(start, chunkStart), to = min(end, chunkStart + size);
      result.setRange(from - start, to - start, plain, from - chunkStart);
    }
    return result;
  } finally {
    input.closeSync();
  }
}
