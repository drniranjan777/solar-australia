import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:solara_field/core/documents/document_picker.dart';
import 'package:solara_field/core/documents/pdf_view.dart';
import 'package:solara_field/core/documents/renderer_copies.dart';

/// Leaves files in the cache as the Android plugin does.
class _AndroidRenderer implements PdfRenderer {
  _AndroidRenderer(this.cache);

  final Directory cache;
  int _next = 0;

  /// Holds back the next page.
  Completer<void>? slowPage;

  @override
  Future<PdfPages> open(Uint8List bytes) async {
    final name = '${_next++}'.padLeft(32, '0');
    File(p.join(cache.path, '$name.pdf')).writeAsBytesSync(bytes);
    if (bytes.isEmpty) throw const FormatException('not a PDF');
    return _Pages(this);
  }
}

class _Pages implements PdfPages {
  _Pages(this.renderer);

  final _AndroidRenderer renderer;

  @override
  int get count => 1;

  @override
  Future<Uint8List> render(int number, double width) async {
    await renderer.slowPage?.future;
    final folder = Directory(p.join(renderer.cache.path, 'pdf_renderer_cache'))..createSync();
    File(p.join(folder.path, 'page.png')).writeAsBytesSync([1]);
    return Uint8List(1);
  }

  @override
  Future<void> close() async {}
}

void main() {
  late Directory cache;
  late _AndroidRenderer android;
  late RendererCopies copies;
  late PdfRenderer renderer;
  final pdf = Uint8List.fromList([1, 2, 3]);

  setUp(() {
    cache = Directory.systemTemp.createTempSync('solara_copies');
    addTearDown(() => cache.deleteSync(recursive: true));
    android = _AndroidRenderer(cache);
    copies = RendererCopies(cache: () async => cache);
    renderer = CleaningPdfRenderer(android, copies);
  });

  List<String> left() => [for (final e in cache.listSync()) p.basename(e.path)];

  test('closing a document removes its copy and its page images', () async {
    final pages = await renderer.open(pdf);
    await pages.render(1, 100);
    expect(left(), hasLength(2));
    await pages.close();
    expect(left(), isEmpty);
  });

  test('nothing is removed while another document is open', () async {
    final first = await renderer.open(pdf);
    final second = await renderer.open(pdf);
    await first.close();
    await first.close();
    await copies.sweep();
    expect(left(), hasLength(2));
    await second.close();
    expect(left(), isEmpty);
  });

  test('a page still being drawn leaves nothing behind', () async {
    final pages = await renderer.open(pdf);
    final hold = android.slowPage = Completer<void>();
    unawaited(pages.render(1, 100));
    final closing = pages.close();
    hold.complete();
    await closing;
    expect(left(), isEmpty);
  });

  test('a file that is not a PDF leaves nothing behind', () async {
    await expectLater(renderer.open(Uint8List(0)), throwsFormatException);
    expect(left(), isEmpty);
  });

  test('a file being picked is left alone; start-up removes it as well', () async {
    final picked = Directory(p.join(cache.path, '48314d4b-1111-4222-8333-444455556666'))..createSync();
    File(p.join(picked.path, 'COES.pdf')).writeAsBytesSync([1]);
    await copies.sweep();
    expect(left(), hasLength(1));
    await sweepDocumentTemps(cache);
    expect(left(), isEmpty);
  });
}
