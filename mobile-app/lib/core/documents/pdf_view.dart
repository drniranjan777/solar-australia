import 'dart:async';
import 'dart:math';
import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pdfx/pdfx.dart' as pdfx;

import '../theme/solara_tokens.dart';
import '../widgets/widgets.dart';
import 'renderer_copies.dart';

/// An open PDF. Close it when the screen leaves.
abstract interface class PdfPages {
  int get count;

  /// Page [number] (from 1) as an image about [width] pixels wide.
  Future<Uint8List> render(int number, double width);

  Future<void> close();
}

/// Renders PDFs on the device; nothing is handed to another app.
abstract interface class PdfRenderer {
  /// Throws when [bytes] is not a readable PDF.
  Future<PdfPages> open(Uint8List bytes);
}

class PlatformPdfRenderer implements PdfRenderer {
  const PlatformPdfRenderer();

  @override
  Future<PdfPages> open(Uint8List bytes) async => _PlatformPages(await pdfx.PdfDocument.openData(bytes));
}

class _PlatformPages implements PdfPages {
  _PlatformPages(this._document);

  final pdfx.PdfDocument _document;

  @override
  int get count => _document.pagesCount;

  @override
  Future<Uint8List> render(int number, double width) async {
    final page = await _document.getPage(number);
    try {
      final image = await page.render(
        width: width,
        height: width * page.height / page.width,
        format: pdfx.PdfPageImageFormat.png,
        backgroundColor: '#FFFFFF',
      );
      return image?.bytes ?? (throw StateError('page $number was not rendered'));
    } finally {
      await page.close();
    }
  }

  @override
  Future<void> close() => _document.close();
}

/// Removes the copies the platform renderer writes once no PDF is open.
class CleaningPdfRenderer implements PdfRenderer {
  const CleaningPdfRenderer(this._renderer, this._copies);

  final PdfRenderer _renderer;
  final RendererCopies _copies;

  @override
  Future<PdfPages> open(Uint8List bytes) async {
    _copies.hold();
    try {
      return _CleaningPages(await _renderer.open(bytes), _copies);
    } catch (_) {
      await _copies.release();
      rethrow;
    }
  }
}

class _CleaningPages implements PdfPages {
  _CleaningPages(this._pages, this._copies);

  final PdfPages _pages;
  final RendererCopies _copies;
  final Set<Future<Uint8List>> _rendering = {};
  bool _closed = false;

  @override
  int get count => _pages.count;

  @override
  Future<Uint8List> render(int number, double width) {
    if (_closed) return Future.error(StateError('document closed'));
    final image = _pages.render(number, width);
    _rendering.add(image);
    image.whenComplete(() => _rendering.remove(image)).ignore();
    return image;
  }

  /// A page still being drawn would write its image after the sweep.
  @override
  Future<void> close() async {
    if (_closed) return;
    _closed = true;
    for (final image in [..._rendering]) {
      try {
        await image;
      } catch (_) {
        // Only its end matters here.
      }
    }
    try {
      await _pages.close();
    } finally {
      await _copies.release();
    }
  }
}

final pdfRendererProvider = Provider<PdfRenderer>(
  (ref) => CleaningPdfRenderer(const PlatformPdfRenderer(), ref.watch(rendererCopiesProvider)),
);

/// All pages of a PDF in a scrolling column, pinch to zoom. Nothing can be
/// saved or shared. On Android the renderer works on an unencrypted copy in the
/// app's cache; [RendererCopies] removes it when the view closes.
class PdfPagesView extends ConsumerStatefulWidget {
  const PdfPagesView({super.key, required this.bytes, required this.title});

  final Uint8List bytes;

  /// Read to screen readers with the page number; the pages are images.
  final String title;

  @override
  ConsumerState<PdfPagesView> createState() => _PdfPagesViewState();
}

class _PdfPagesViewState extends ConsumerState<PdfPagesView> {
  late Future<PdfPages> _document = ref.read(pdfRendererProvider).open(widget.bytes);
  final Map<int, Future<Uint8List>> _pages = {};

  Future<Uint8List> _page(PdfPages document, int number, BuildContext context) => _pages[number] ??= document.render(
        number,
        min(2400, MediaQuery.widthOf(context) * max(2, MediaQuery.devicePixelRatioOf(context))),
      );

  @override
  void dispose() {
    _document.then((d) => d.close()).ignore();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FutureBuilder(
        future: _document,
        builder: (context, snapshot) {
          if (snapshot.hasError) {
            return ScreenBody(
              content: [
                AlertBox(
                  key: const Key('pdf.error'),
                  tone: Tone.red,
                  icon: LucideIcons.circleAlert,
                  title: "This document can't be shown",
                  message: 'Try again, or ask for a printed copy before signing.',
                  action: LinkButton(
                    label: 'Try again',
                    icon: LucideIcons.refreshCw,
                    onPressed: () => setState(() => _document = ref.read(pdfRendererProvider).open(widget.bytes)),
                  ),
                ),
              ],
            );
          }
          final document = snapshot.data;
          if (document == null) return const ScreenBody(content: [SkeletonPanel(semanticLabel: 'Opening document')]);
          return InteractiveViewer(
            maxScale: 5,
            child: ListView.separated(
              padding: const EdgeInsets.all(12),
              itemCount: document.count,
              separatorBuilder: (_, _) => const SizedBox(height: 10),
              itemBuilder: (context, index) => FutureBuilder(
                future: _page(document, index + 1, context),
                builder: (context, page) => Semantics(
                  container: true,
                  image: true,
                  excludeSemantics: true,
                  label: '${widget.title}, page ${index + 1} of ${document.count}'
                      '${page.hasError ? ', not available' : ''}',
                  child: page.hasData
                      ? Image.memory(
                          page.data!,
                          fit: BoxFit.fitWidth,
                          gaplessPlayback: true,
                          // Keeps its place while the image is decoded.
                          frameBuilder: (_, image, frame, _) => frame == null ? const _PagePlaceholder() : image,
                        )
                      : _PagePlaceholder(message: page.hasError ? 'Page ${index + 1} could not be shown.' : null),
                ),
              ),
            ),
          );
        },
      );
}

class _PagePlaceholder extends StatelessWidget {
  const _PagePlaceholder({this.message});

  /// Null while the page is loading.
  final String? message;

  @override
  Widget build(BuildContext context) => AspectRatio(
        aspectRatio: 210 / 297,
        child: Center(child: message == null ? const CircularProgressIndicator() : Text(message!)),
      );
}
