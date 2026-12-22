import 'dart:ui' show PathMetric;

import 'package:flutter/gestures.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../theme/solara_tokens.dart';
import '../widgets/widgets.dart';
import 'signature_strokes.dart';

/// Signature box (`.mob .signature`): 135 px high, dashed border, navy ink.
///
/// Takes touch, pen and mouse. It wins over the scroll view around it, so a
/// downward stroke never scrolls the page. Strokes live in [controller] only.
/// [enabled] false locks what was drawn, e.g. while it is being sent.
class SignaturePad extends StatelessWidget {
  const SignaturePad({super.key, required this.controller, this.enabled = true});

  static const double height = 135;
  static const Color ink = Color(0xFF284A63);
  static const double strokeWidth = 2.3;

  final SignaturePadController controller;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) => Semantics(
        container: true,
        label: 'Signature box',
        value: controller.isEmpty ? 'Empty' : 'Signature drawn',
        hint: enabled ? 'Draw with one finger. If you cannot draw, ask the office or your installer for help.' : null,
        child: _PadFrame(
          child: RawGestureDetector(
            gestures: {
              if (enabled)
                EagerGestureRecognizer: GestureRecognizerFactoryWithHandlers<EagerGestureRecognizer>(
                  EagerGestureRecognizer.new,
                  (_) {},
                ),
            },
            child: LayoutBuilder(
              builder: (context, constraints) => Listener(
                behavior: HitTestBehavior.opaque,
                onPointerDown: enabled
                    ? (e) => controller.begin(e.localPosition, e.timeStamp, constraints.biggest, pressure: _pressure(e))
                    : null,
                onPointerMove:
                    enabled ? (e) => controller.extend(e.localPosition, e.timeStamp, pressure: _pressure(e)) : null,
                onPointerUp: enabled ? (_) => controller.end() : null,
                onPointerCancel: enabled ? (_) => controller.end() : null,
                child: CustomPaint(painter: _InkPainter(controller), size: Size.infinite),
              ),
            ),
          ),
        ),
      ),
    );
  }

  /// Null when the screen reports no real range.
  static double? _pressure(PointerEvent event) => event.pressureMax > event.pressureMin
      ? (event.pressure - event.pressureMin) / (event.pressureMax - event.pressureMin)
      : null;
}

class _PadFrame extends StatelessWidget {
  const _PadFrame({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => SizedBox(
        height: SignaturePad.height,
        width: double.infinity,
        child: CustomPaint(
          foregroundPainter: const _DashedBorderPainter(),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(11),
            child: ColoredBox(color: const Color(0xFFF8FAFB), child: child),
          ),
        ),
      );
}

class _InkPainter extends CustomPainter {
  _InkPainter(this._controller) : super(repaint: _controller);

  final SignaturePadController _controller;

  @override
  void paint(Canvas canvas, Size size) =>
      paintStrokes(canvas, _controller.strokes, colour: SignaturePad.ink, width: SignaturePad.strokeWidth);

  @override
  bool shouldRepaint(_InkPainter oldDelegate) => oldDelegate._controller != _controller;
}

class _DashedBorderPainter extends CustomPainter {
  const _DashedBorderPainter();

  @override
  void paint(Canvas canvas, Size size) {
    final line = Paint()
      ..color = const Color(0xFFB2C7CA)
      ..style = PaintingStyle.stroke;
    final outline = Path()
      ..addRRect(RRect.fromRectAndRadius((Offset.zero & size).deflate(0.5), const Radius.circular(11)));
    for (final PathMetric metric in outline.computeMetrics()) {
      for (var at = 0.0; at < metric.length; at += 7) {
        canvas.drawPath(metric.extractPath(at, at + 4), line);
      }
    }
  }

  @override
  bool shouldRepaint(_DashedBorderPainter oldDelegate) => false;
}

/// "Sign below" with "Clear", the pad, and the time that will be recorded.
class SignatureField extends StatelessWidget {
  const SignatureField({
    super.key,
    required this.controller,
    required this.onClear,
    required this.timeLabel,
    this.label = 'Sign below',
    this.enabled = true,
    this.errorText,
  });

  final SignaturePadController controller;

  /// Wipe the drawing and show [SignatureClearedView].
  final VoidCallback onClear;

  /// Current time on site, e.g. `17 Dec 2026 • 13:04 AEDT`.
  final String timeLabel;
  final String label;
  final bool enabled;
  final String? errorText;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final error = errorText;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(child: Text(label, style: const TextStyle(fontWeight: FontWeight.w700))),
            ListenableBuilder(
              listenable: controller,
              builder: (_, _) => LinkButton(
                key: const Key('signature.clear'),
                label: 'Clear',
                onPressed: enabled && controller.isNotEmpty ? onClear : null,
              ),
            ),
          ],
        ),
        SignaturePad(key: const Key('signature.pad'), controller: controller, enabled: enabled),
        if (error != null) ...[
          const SizedBox(height: 6),
          Semantics(
            liveRegion: true,
            child: Text(error, style: TextStyle(fontSize: 12, color: theme.colorScheme.error)),
          ),
        ],
        const SizedBox(height: 6),
        Text(timeLabel, style: TextStyle(fontSize: 12, color: SolaraTokens.of(context).muted)),
      ],
    );
  }
}

/// Consent in the exact published wording. Never ticked in advance.
class ConsentRow extends StatelessWidget {
  const ConsentRow({super.key, required this.text, required this.value, required this.onChanged});

  final String text;
  final bool value;

  /// Null while it can't be changed.
  final ValueChanged<bool>? onChanged;

  @override
  Widget build(BuildContext context) {
    final change = onChanged;
    return MergeSemantics(
      child: InkWell(
        onTap: change == null ? null : () => change(!value),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 48),
          child: Row(
            children: [
              // The whole row is the 48 px target, so the box lines up with the text above.
              SizedBox(
                width: 20,
                child: Checkbox(
                  value: value,
                  onChanged: change == null ? null : (v) => change(v ?? false),
                  materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(child: Text(text)),
            ],
          ),
        ),
      ),
    );
  }
}

/// M38 and M40: the drawing was wiped. The only way on leads back to the
/// declaration, with an empty pad and no consent.
class SignatureClearedView extends StatelessWidget {
  const SignatureClearedView({
    super.key,
    required this.subtitle,
    required this.message,
    required this.returnLabel,
    required this.onReturn,
    this.headerPill = const Pill(label: 'Field app', tone: Tone.green, icon: LucideIcons.smartphone),
    this.title = 'Sign again',
  });

  final Widget headerPill;
  final String title;

  /// `SL-1048 / Declaration v2`
  final String subtitle;
  final String message;
  final String returnLabel;
  final VoidCallback onReturn;

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) onReturn();
      },
      child: ScreenScaffold(
        header: BrandHeader(trailing: headerPill),
        body: ScreenBody(
          content: [
            ScreenTitle(title: title, subtitle: subtitle),
            Text(message),
            Semantics(
              button: true,
              child: GestureDetector(
                key: const Key('signature.signHere'),
                onTap: onReturn,
                child: _PadFrame(
                  child: Center(
                    child: Text('Sign here', style: TextStyle(fontSize: 12, color: SolaraTokens.of(context).muted)),
                  ),
                ),
              ),
            ),
            const AlertBox(
              tone: Tone.yellow,
              icon: LucideIcons.clock3,
              title: 'A signature is required',
              message: 'The previous drawing has been removed from this draft.',
              liveRegion: true,
            ),
          ],
          bottom: [
            PrimaryButton(
              key: const Key('signature.return'),
              label: returnLabel,
              icon: LucideIcons.signature,
              onPressed: onReturn,
            ),
          ],
        ),
      ),
    );
  }
}
