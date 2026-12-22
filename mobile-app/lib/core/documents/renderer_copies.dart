import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';

import '../logging/app_logger.dart';
import 'document_picker.dart';

/// Unencrypted copies of opened PDFs in the app's cache. The renderer never
/// deletes them and does not say which file belongs to which document, so they
/// go together as soon as no document is open.
class RendererCopies {
  RendererCopies({this._cache = getTemporaryDirectory});

  final Future<Directory> Function() _cache;
  int _open = 0;

  /// A document is about to be opened.
  void hold() => _open++;

  /// That document was closed, or could not be opened.
  Future<void> release() async {
    _open--;
    await sweep();
  }

  /// Does nothing while a document is open; closing it sweeps.
  Future<void> sweep() async {
    if (_open > 0) return;
    try {
      final cache = await _cache();
      // A document may have been opened while the folder was looked up.
      if (_open == 0) sweepRendererCopies(cache);
    } on Exception catch (error) {
      AppLogger('documents').warning('Renderer copies could not be removed', error.runtimeType);
    }
  }
}

final rendererCopiesProvider = Provider<RendererCopies>((ref) => RendererCopies());
