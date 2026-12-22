import 'dart:io';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path/path.dart' as p;

import '../capture/originals_vault.dart';
import '../logging/app_logger.dart';

/// A file chosen in the system document picker.
abstract interface class PickedDocument {
  String get name;

  Future<int> length();

  Future<Uint8List> read();

  /// Deletes the copy the picker made in the app's cache.
  Future<void> discardTemp();
}

/// The system file picker (iOS Files, Android document picker), for job
/// documents only. There is no camera or photo library behind it, and evidence
/// never comes from here: a photo is taken with `CameraGateway`.
abstract interface class DocumentPicker {
  /// Null when the user closed the picker.
  Future<PickedDocument?> pick();
}

class PlatformDocumentPicker implements DocumentPicker {
  const PlatformDocumentPicker();

  static const XTypeGroup _documents = XTypeGroup(
    label: 'Documents',
    extensions: ['pdf', 'jpg', 'jpeg', 'png'],
    mimeTypes: ['application/pdf', 'image/jpeg', 'image/png'],
    uniformTypeIdentifiers: ['com.adobe.pdf', 'public.jpeg', 'public.png'],
  );

  @override
  Future<PickedDocument?> pick() async {
    try {
      final file = await openFile(acceptedTypeGroups: const [_documents]);
      return file == null ? null : _PickedFile(file);
    } on PlatformException catch (error) {
      AppLogger('documents').warning('Document picker failed', error.code);
      return null;
    }
  }
}

class _PickedFile implements PickedDocument {
  _PickedFile(this._file);

  final XFile _file;

  @override
  String get name => _file.name.isEmpty ? p.basename(_file.path) : _file.name;

  @override
  Future<int> length() => _file.length();

  @override
  Future<Uint8List> read() => _file.readAsBytes();

  @override
  Future<void> discardTemp() async {
    try {
      secureDelete(File(_file.path));
    } on FileSystemException catch (error) {
      AppLogger('documents').warning('Picker copy could not be removed', error.runtimeType);
    }
  }
}

/// Removes copies left by an interrupted pick or PDF view: the Android picker
/// writes `{cache}/{uuid}/{file}`, iOS `{tmp}/{bundle}-Inbox/{file}`. Only at
/// start-up, when no pick can be under way.
Future<void> sweepDocumentTemps(Directory cache) async {
  if (!cache.existsSync()) return;
  sweepRendererCopies(cache);
  for (final entry in cache.listSync().whereType<Directory>()) {
    final name = p.basename(entry.path);
    if (_uuid.hasMatch(name) || name.endsWith('-Inbox')) _deleteFolder(entry);
  }
}

void _deleteFolder(Directory folder) {
  for (final file in folder.listSync(recursive: true).whereType<File>()) {
    secureDelete(file);
  }
  folder.deleteSync(recursive: true);
}

/// Removes what the Android PDF renderer writes unencrypted: the document as
/// `{cache}/{name}.pdf` and page images in `{cache}/pdf_renderer_cache`. No PDF
/// may be open.
void sweepRendererCopies(Directory cache) {
  if (!cache.existsSync()) return;
  for (final entry in cache.listSync()) {
    final name = p.basename(entry.path);
    if (entry is File && _rendererCopy.hasMatch(name)) secureDelete(entry);
    if (entry is Directory && name == 'pdf_renderer_cache') _deleteFolder(entry);
  }
}

final RegExp _uuid = RegExp(r'^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$');
final RegExp _rendererCopy = RegExp(r'^[0-9a-fA-F]{32}\.pdf$');

final documentPickerProvider = Provider<DocumentPicker>((ref) => const PlatformDocumentPicker());

/// Recognises a document by its first bytes; the name may say anything.
/// Null for types the app does not handle.
String? documentMimeType(Uint8List bytes) {
  bool starts(List<int> magic) =>
      bytes.length >= magic.length && Iterable<int>.generate(magic.length).every((i) => bytes[i] == magic[i]);
  if (starts(const [0x25, 0x50, 0x44, 0x46])) return 'application/pdf';
  if (starts(const [0xFF, 0xD8, 0xFF])) return 'image/jpeg';
  if (starts(const [0x89, 0x50, 0x4E, 0x47])) return 'image/png';
  return null;
}
