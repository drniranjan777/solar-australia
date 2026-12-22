import 'package:material_ui/material_ui.dart';

import '../theme/solara_tokens.dart';

/// Teal filled button (`.mob .btn.primary`, 49 px high, 12 px radius).
/// While [loading] it shows a spinner and ignores taps but keeps its colour.
class PrimaryButton extends StatelessWidget {
  const PrimaryButton({
    super.key,
    required this.label,
    this.icon,
    this.onPressed,
    this.loading = false,
    this.expand = true,
  });

  final String label;
  final IconData? icon;
  final VoidCallback? onPressed;
  final bool loading;
  final bool expand;

  @override
  Widget build(BuildContext context) {
    return _ButtonFrame(
      expand: expand,
      loading: loading,
      label: label,
      child: FilledButton(
        onPressed: onPressed,
        child: _ButtonContent(label: label, icon: icon, loading: loading, spinnerColour: SolaraTokens.of(context).ink),
      ),
    );
  }
}

/// White outlined button (`.mob .btn`).
class SecondaryButton extends StatelessWidget {
  const SecondaryButton({
    super.key,
    required this.label,
    this.icon,
    this.onPressed,
    this.loading = false,
    this.expand = true,
    this.destructive = false,
  });

  final String label;
  final IconData? icon;
  final VoidCallback? onPressed;
  final bool loading;
  final bool expand;
  final bool destructive;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    return _ButtonFrame(
      expand: expand,
      loading: loading,
      label: label,
      child: OutlinedButton(
        onPressed: onPressed,
        style: destructive
            ? OutlinedButton.styleFrom(
                foregroundColor: tokens.danger,
                side: const BorderSide(color: Color(0xFFEEBFC2)),
              )
            : null,
        child: _ButtonContent(label: label, icon: icon, loading: loading, spinnerColour: tokens.brand),
      ),
    );
  }
}

/// Text link button (`.mob .btn.link`) with a 48 px touch target.
class LinkButton extends StatelessWidget {
  const LinkButton({super.key, required this.label, this.icon, this.onPressed});

  final String label;
  final IconData? icon;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    if (icon == null) {
      return TextButton(onPressed: onPressed, child: Text(label));
    }
    return TextButton.icon(onPressed: onPressed, icon: Icon(icon, size: 17), label: Text(label));
  }
}

class _ButtonFrame extends StatelessWidget {
  const _ButtonFrame({required this.child, required this.expand, required this.loading, required this.label});

  final Widget child;
  final bool expand;
  final bool loading;
  final String label;

  @override
  Widget build(BuildContext context) {
    Widget result = child;
    if (loading) {
      result = Semantics(
        label: '$label, in progress',
        excludeSemantics: true,
        child: AbsorbPointer(child: result),
      );
    }
    return expand ? SizedBox(width: double.infinity, child: result) : result;
  }
}

class _ButtonContent extends StatelessWidget {
  const _ButtonContent({required this.label, required this.icon, required this.loading, required this.spinnerColour});

  final String label;
  final IconData? icon;
  final bool loading;
  final Color spinnerColour;

  @override
  Widget build(BuildContext context) {
    final leading = loading
        ? SizedBox.square(
            dimension: 18,
            child: CircularProgressIndicator(strokeWidth: 2.2, color: spinnerColour),
          )
        : icon == null
            ? null
            : Icon(icon, size: 18);
    return Row(
      mainAxisSize: MainAxisSize.min,
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        if (leading != null) ...[leading, const SizedBox(width: 8)],
        Flexible(child: Text(label, overflow: TextOverflow.ellipsis)),
      ],
    );
  }
}
