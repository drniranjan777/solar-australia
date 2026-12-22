import 'package:flutter/services.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../theme/app_theme.dart';
import 'screen_layout.dart';

/// Dark capture page (`.mob.camera`): header, viewfinder, a short text block
/// and the shutter row, which always stays on screen.
class CameraScaffold extends StatelessWidget {
  const CameraScaffold({
    super.key,
    required this.title,
    required this.onBack,
    required this.viewfinder,
    required this.controls,
    this.trailing,
    this.info = const [],
  });

  final String title;
  final VoidCallback onBack;

  /// Header action, usually help or the torch.
  final Widget? trailing;

  /// Usually a [Viewfinder].
  final Widget viewfinder;

  /// Pills, the instruction and status texts below the viewfinder.
  final List<Widget> info;

  /// Shutter row, usually [CameraControls].
  final Widget controls;

  static const Color background = Color(0xFF000F26);
  static const Color bodyText = Color(0xFFD3DBE8);

  @override
  Widget build(BuildContext context) {
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: AppTheme.darkHeaderOverlay,
      child: Scaffold(
        backgroundColor: background,
        body: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: ScreenScaffold.maxContentWidth),
              child: DefaultTextStyle.merge(
                style: const TextStyle(color: bodyText, fontSize: 13),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    _header(context),
                    Expanded(
                      child: LayoutBuilder(
                        builder: (context, box) => SingleChildScrollView(
                          padding: const EdgeInsets.symmetric(horizontal: 18),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              // Leaves room for the texts; with large text the block scrolls.
                              SizedBox(height: (box.maxHeight * 0.72).clamp(180.0, 620.0), child: viewfinder),
                              for (final widget in info) ...[const SizedBox(height: 12), widget],
                              const SizedBox(height: 12),
                            ],
                          ),
                        ),
                      ),
                    ),
                    Padding(padding: const EdgeInsets.fromLTRB(18, 8, 18, 14), child: controls),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _header(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(6, 4, 6, 8),
        child: Row(
          children: [
            SizedBox.square(
              dimension: 48,
              child: IconButton(
                tooltip: 'Back',
                onPressed: onBack,
                icon: const Icon(LucideIcons.arrowLeft, size: 21, color: Colors.white),
              ),
            ),
            Expanded(
              child: Semantics(
                header: true,
                child: Text(
                  title,
                  textAlign: TextAlign.center,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.titleSmall?.copyWith(color: Colors.white),
                ),
              ),
            ),
            SizedBox.square(dimension: 48, child: trailing),
          ],
        ),
      );
}

/// Preview frame with the inner guide; [scanning] adds the scan line.
class Viewfinder extends StatelessWidget {
  const Viewfinder({
    super.key,
    required this.child,
    this.overlay,
    this.scanning = false,
    this.showGuide = true,
    this.semanticLabel = 'Camera preview',
  });

  /// `CameraSession.buildPreview()`, or a message while there is no camera.
  final Widget child;

  /// Widget over the lower left corner, usually a GPS pill.
  final Widget? overlay;
  final bool scanning;
  final bool showGuide;
  final String semanticLabel;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      container: true,
      label: semanticLabel,
      child: Container(
        clipBehavior: Clip.antiAlias,
        foregroundDecoration: BoxDecoration(
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: const Color(0x4DFFFFFF)),
        ),
        decoration: BoxDecoration(color: const Color(0xFF12305C), borderRadius: BorderRadius.circular(18)),
        child: Stack(
          fit: StackFit.expand,
          children: [
            child,
            if (showGuide)
              IgnorePointer(
                child: Container(
                  margin: const EdgeInsets.all(15),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(13),
                    border: Border.all(color: const Color(0x9EFFFFFF)),
                  ),
                ),
              ),
            if (scanning) const IgnorePointer(child: _ScanLine()),
            if (overlay != null)
              Positioned(
                left: 24,
                right: 24,
                bottom: 24,
                child: Align(alignment: Alignment.bottomLeft, child: overlay),
              ),
          ],
        ),
      ),
    );
  }
}

class _ScanLine extends StatelessWidget {
  const _ScanLine();

  @override
  Widget build(BuildContext context) => const FractionallySizedBox(
        widthFactor: 0.76,
        child: Center(
          child: DecoratedBox(
            decoration: BoxDecoration(
              color: Color(0xFFFE9110),
              boxShadow: [BoxShadow(color: Color(0xFFFE9110), blurRadius: 12)],
            ),
            child: SizedBox(height: 2, width: double.infinity),
          ),
        ),
      );
}

/// Shutter in the centre with an optional control on each side (`.camBtns`).
class CameraControls extends StatelessWidget {
  const CameraControls({super.key, required this.shutter, this.leading, this.trailing});

  final Widget shutter;
  final Widget? leading;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) => Row(
        children: [
          Expanded(child: Center(child: leading)),
          shutter,
          Expanded(child: Center(child: trailing)),
        ],
      );
}

/// 65 px white shutter with a ring (`.shutter`). Null [onPressed] disables it.
class ShutterButton extends StatelessWidget {
  const ShutterButton({
    super.key,
    required this.semanticLabel,
    required this.onPressed,
    this.icon = LucideIcons.camera,
    this.busy = false,
  });

  final String semanticLabel;
  final VoidCallback? onPressed;
  final IconData icon;

  /// The photo is being taken or stored; taps are ignored.
  final bool busy;

  static const Color _ink = Color(0xFF01193D);

  @override
  Widget build(BuildContext context) {
    final enabled = onPressed != null && !busy;
    return Semantics(
      button: true,
      enabled: enabled,
      label: busy ? '$semanticLabel, in progress' : semanticLabel,
      onTap: enabled ? onPressed : null,
      excludeSemantics: true,
      child: Opacity(
        opacity: enabled || busy ? 1 : 0.45,
        child: Container(
          width: 77,
          height: 77,
          padding: const EdgeInsets.all(4),
          decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 2)),
          child: Material(
            color: Colors.white,
            shape: const CircleBorder(),
            clipBehavior: Clip.antiAlias,
            child: InkWell(
              onTap: enabled ? onPressed : null,
              child: Center(
                child: busy
                    ? const SizedBox.square(
                        dimension: 26,
                        child: CircularProgressIndicator(strokeWidth: 2.6, color: _ink),
                      )
                    : Icon(icon, size: 28, color: _ink),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Round control beside the shutter (torch, switch camera).
class CameraIconButton extends StatelessWidget {
  const CameraIconButton({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.onPressed,
    this.active = false,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onPressed;

  /// Switched on, e.g. the torch.
  final bool active;

  @override
  Widget build(BuildContext context) => SizedBox.square(
        dimension: 48,
        child: IconButton(
          tooltip: tooltip,
          isSelected: active,
          onPressed: onPressed,
          style: IconButton.styleFrom(
            backgroundColor: active ? Colors.white : const Color(0x24FFFFFF),
            foregroundColor: active ? const Color(0xFF01193D) : Colors.white,
            disabledForegroundColor: const Color(0x73FFFFFF),
          ),
          icon: Icon(icon, size: 21),
        ),
      );
}
