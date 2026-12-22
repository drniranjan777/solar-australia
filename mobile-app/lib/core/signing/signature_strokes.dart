import 'dart:convert';
import 'dart:math';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';

import '../network/json_reader.dart';

/// One sampled point of a signature: position in pad pixels and milliseconds
/// since the first touch.
@immutable
class StrokePoint {
  const StrokePoint(this.x, this.y, this.t, {this.pressure});

  final double x;
  final double y;
  final int t;

  /// 0–1; null when the screen does not measure it.
  final double? pressure;

  Map<String, Object?> toJson() => {'x': _round(x), 'y': _round(y), 't': t, 'pressure': ?_optional(pressure)};

  static double _round(double value) => double.parse(value.toStringAsFixed(1));
  static double? _optional(double? value) => value == null ? null : double.parse(value.toStringAsFixed(2));
}

/// The least ink the server accepts as a signature. Comes with every signing
/// request; it is never assumed.
@immutable
class MinimumInk {
  const MinimumInk({
    required this.minStrokes,
    required this.minPathPx,
    required this.minBoxWidthPx,
    required this.minBoxHeightPx,
  });

  factory MinimumInk.fromJson(Map<String, Object?> json) => MinimumInk(
        minStrokes: json.requireInt('minStrokes'),
        minPathPx: json.requireDouble('minPathPx'),
        minBoxWidthPx: json.requireDouble('minBoxWidthPx'),
        minBoxHeightPx: json.requireDouble('minBoxHeightPx'),
      );

  final int minStrokes;
  final double minPathPx;
  final double minBoxWidthPx;
  final double minBoxHeightPx;

  /// Mirrors `meetsMinimumInk` of the server, which checks again.
  bool isMetBy(List<List<StrokePoint>> strokes) {
    final points = [for (final s in strokes) ...s];
    if (points.isEmpty) return false;
    var path = 0.0;
    for (final stroke in strokes) {
      for (var i = 1; i < stroke.length; i++) {
        path += sqrt(pow(stroke[i].x - stroke[i - 1].x, 2) + pow(stroke[i].y - stroke[i - 1].y, 2));
      }
    }
    final xs = points.map((p) => p.x), ys = points.map((p) => p.y);
    final width = xs.reduce(max) - xs.reduce(min), height = ys.reduce(max) - ys.reduce(min);
    return (strokes.length >= minStrokes || path >= minPathPx) && width >= minBoxWidthPx && height >= minBoxHeightPx;
  }
}

/// Strokes and image of a signature, ready to send. Lives in memory only:
/// never saved, queued or logged.
@immutable
class SignatureInk {
  const SignatureInk({required this.strokes, required this.png});

  final List<List<StrokePoint>> strokes;
  final Uint8List png;

  Map<String, Object?> toJson() => {
        'strokes': [for (final s in strokes) [for (final p in s) p.toJson()]],
        'imagePng': base64Encode(png),
      };

  @override
  String toString() => 'SignatureInk(***)';
}

/// The image would be larger than the API accepts.
class SignatureTooLargeException implements Exception {
  const SignatureTooLargeException();
}

/// Ink being drawn on a `SignaturePad`.
class SignaturePadController extends ChangeNotifier {
  /// Limits of the API (`strokes`, `imagePng`).
  static const int maxStrokes = 60;
  static const int maxPoints = 3000;
  static const int maxImageBase64Length = 90000;

  final List<List<StrokePoint>> _strokes = [];
  ui.Size _size = ui.Size.zero;
  int _points = 0;
  Duration? _start;
  bool _open = false;

  List<List<StrokePoint>> get strokes => _strokes;
  bool get isEmpty => _strokes.isEmpty;
  bool get isNotEmpty => _strokes.isNotEmpty;

  /// Size of the pad the strokes were drawn on.
  ui.Size get size => _size;

  bool hasEnoughInk(MinimumInk minimum) => minimum.isMetBy(_strokes);

  void begin(ui.Offset position, Duration at, ui.Size size, {double? pressure}) {
    if (_strokes.length >= maxStrokes || _points >= maxPoints) return;
    _size = size;
    _start ??= at;
    _open = true;
    _strokes.add([]);
    _add(position, at, pressure);
  }

  void extend(ui.Offset position, Duration at, {double? pressure}) {
    if (!_open || _points >= maxPoints) return;
    final last = _strokes.last.last;
    if ((position - ui.Offset(last.x, last.y)).distance < 1) return;
    _add(position, at, pressure);
  }

  void end() => _open = false;

  void _add(ui.Offset position, Duration at, double? pressure) {
    _strokes.last.add(StrokePoint(
      position.dx.clamp(0, _size.width).toDouble(),
      position.dy.clamp(0, _size.height).toDouble(),
      max(0, (at - _start!).inMilliseconds),
      pressure: pressure?.clamp(0, 1).toDouble(),
    ));
    _points++;
    notifyListeners();
  }

  void clear() {
    _strokes.clear();
    _points = 0;
    _start = null;
    _open = false;
    notifyListeners();
  }

  /// Renders the PNG in memory. Throws [SignatureTooLargeException] when even
  /// the smallest rendering is over the limit.
  Future<SignatureInk> export({required ui.Color inkColour, required double strokeWidth}) async {
    final strokes = [for (final s in _strokes) List<StrokePoint>.unmodifiable(s)];
    for (final scale in const [2.0, 1.0]) {
      final png = await _render(strokes, scale, inkColour, strokeWidth);
      if ((png.length + 2) ~/ 3 * 4 <= maxImageBase64Length) return SignatureInk(strokes: strokes, png: png);
    }
    throw const SignatureTooLargeException();
  }

  Future<Uint8List> _render(List<List<StrokePoint>> strokes, double scale, ui.Color colour, double width) async {
    final recorder = ui.PictureRecorder();
    final canvas = ui.Canvas(recorder)..scale(scale);
    paintStrokes(canvas, strokes, colour: colour, width: width);
    final picture = recorder.endRecording();
    final image = await picture.toImage(max(1, (_size.width * scale).ceil()), max(1, (_size.height * scale).ceil()));
    picture.dispose();
    final data = await image.toByteData(format: ui.ImageByteFormat.png);
    image.dispose();
    return data!.buffer.asUint8List();
  }

  @override
  void dispose() {
    _strokes.clear();
    super.dispose();
  }
}

void paintStrokes(ui.Canvas canvas, List<List<StrokePoint>> strokes, {required ui.Color colour, required double width}) {
  final line = ui.Paint()
    ..color = colour
    ..strokeWidth = width
    ..style = ui.PaintingStyle.stroke
    ..strokeCap = ui.StrokeCap.round
    ..strokeJoin = ui.StrokeJoin.round;
  for (final stroke in strokes) {
    if (stroke.length == 1) {
      canvas.drawCircle(ui.Offset(stroke.first.x, stroke.first.y), width / 2, ui.Paint()..color = colour);
      continue;
    }
    final path = ui.Path()..moveTo(stroke.first.x, stroke.first.y);
    for (final p in stroke.skip(1)) {
      path.lineTo(p.x, p.y);
    }
    canvas.drawPath(path, line);
  }
}
