import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'solara_tokens.dart';

/// Material 3 theme built from the Solara tokens. Inter 400/700 is bundled.
class AppTheme {
  const AppTheme._();

  static const String fontFamily = 'Inter';

  /// Minimum touch target from the design tokens (48 px).
  static const double minTouchTarget = 48;

  static ThemeData light() {
    const t = SolaraTokens.light;
    final green = t.tone(Tone.green);
    final yellow = t.tone(Tone.yellow);
    final red = t.tone(Tone.red);

    final scheme = ColorScheme(
      brightness: Brightness.light,
      primary: t.teal,
      onPrimary: Colors.white,
      primaryContainer: green.background,
      onPrimaryContainer: green.foreground,
      secondary: t.yellow,
      onSecondary: t.ink,
      secondaryContainer: yellow.background,
      onSecondaryContainer: yellow.foreground,
      tertiary: t.nav,
      onTertiary: Colors.white,
      error: t.danger,
      onError: Colors.white,
      errorContainer: red.background,
      onErrorContainer: red.foreground,
      surface: t.surface,
      onSurface: t.ink,
      onSurfaceVariant: t.muted,
      surfaceContainerLowest: t.surface,
      surfaceContainerLow: t.surface,
      surfaceContainer: t.surface,
      surfaceContainerHigh: t.surface,
      surfaceContainerHighest: t.page,
      outline: t.fieldBorder,
      outlineVariant: t.border,
      inverseSurface: t.nav,
      onInverseSurface: Colors.white,
      inversePrimary: t.darkEyebrow,
      shadow: const Color(0xFF0B2229),
      scrim: const Color(0xFF0B2229),
      surfaceTint: Colors.transparent,
    );

    final textTheme = TextTheme(
      // `.big` (mobile): 25 / bold / -0.8.
      headlineSmall: TextStyle(fontSize: 25, fontWeight: FontWeight.w700, letterSpacing: -0.8, height: 1.3, color: t.ink),
      // `.mob h2`: 16 bold.
      titleMedium: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, letterSpacing: -0.15, height: 1.35, color: t.ink),
      // Header titles (`.phoneTop b`).
      titleSmall: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, letterSpacing: -0.15, color: t.ink),
      // Body 14 / 1.48 / -0.15.
      bodyLarge: TextStyle(fontSize: 14, height: 1.48, letterSpacing: -0.15, color: t.ink),
      bodyMedium: TextStyle(fontSize: 14, height: 1.48, letterSpacing: -0.15, color: t.ink),
      // `small`: 12 muted.
      bodySmall: TextStyle(fontSize: 12, height: 1.45, letterSpacing: -0.1, color: t.muted),
      // Buttons.
      labelLarge: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, letterSpacing: -0.15, color: t.ink),
      // Field labels (`.mob .field`).
      labelMedium: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, letterSpacing: -0.1, color: t.fieldLabel),
      // Pills and nav labels.
      labelSmall: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 0, color: t.ink),
    );

    final buttonShape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(12));
    const buttonPadding = EdgeInsets.symmetric(horizontal: 14, vertical: 11);
    // A button's own style does not inherit the theme's font family.
    final buttonText = textTheme.labelLarge!.copyWith(fontFamily: fontFamily);

    OutlineInputBorder fieldBorder(Color color, [double width = 1]) => OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: BorderSide(color: color, width: width),
        );

    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      fontFamily: fontFamily,
      textTheme: textTheme,
      scaffoldBackgroundColor: t.page,
      canvasColor: t.page,
      dividerColor: t.border,
      focusColor: t.keyboardFocus.withValues(alpha: 0.24),
      materialTapTargetSize: MaterialTapTargetSize.padded,
      visualDensity: VisualDensity.standard,
      extensions: const [SolaraTokens.light],
      dividerTheme: DividerThemeData(color: t.border, thickness: 1, space: 1),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: t.teal,
          foregroundColor: Colors.white,
          disabledBackgroundColor: t.teal.withValues(alpha: 0.38),
          disabledForegroundColor: Colors.white.withValues(alpha: 0.9),
          minimumSize: const Size(minTouchTarget, 49),
          padding: buttonPadding,
          shape: buttonShape,
          textStyle: buttonText,
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          backgroundColor: t.surface,
          foregroundColor: t.ink,
          disabledForegroundColor: t.muted,
          minimumSize: const Size(minTouchTarget, 49),
          padding: buttonPadding,
          shape: buttonShape,
          side: const BorderSide(color: Color(0xFFCEDBDD)),
          textStyle: buttonText,
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: t.teal,
          minimumSize: const Size(minTouchTarget, minTouchTarget),
          padding: const EdgeInsets.symmetric(horizontal: 4),
          tapTargetSize: MaterialTapTargetSize.padded,
          textStyle: buttonText.copyWith(fontSize: 13),
        ),
      ),
      iconButtonTheme: IconButtonThemeData(
        style: IconButton.styleFrom(
          foregroundColor: t.ink,
          minimumSize: const Size(minTouchTarget, minTouchTarget),
        ),
      ),
      inputDecorationTheme: InputDecorationThemeData(
        filled: true,
        fillColor: t.surface,
        isDense: false,
        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 13),
        hintStyle: TextStyle(color: t.muted, fontSize: 14),
        errorStyle: TextStyle(color: t.danger, fontSize: 12.5, height: 1.35),
        errorMaxLines: 3,
        border: fieldBorder(t.fieldBorder),
        enabledBorder: fieldBorder(t.fieldBorder),
        disabledBorder: fieldBorder(t.border),
        focusedBorder: fieldBorder(t.focusRing, 2),
        errorBorder: fieldBorder(t.danger),
        focusedErrorBorder: fieldBorder(t.danger, 2),
      ),
      checkboxTheme: CheckboxThemeData(
        fillColor: WidgetStateProperty.resolveWith(
          (states) => states.contains(WidgetState.selected) ? t.teal : Colors.transparent,
        ),
        checkColor: const WidgetStatePropertyAll(Colors.white),
        side: BorderSide(color: t.muted, width: 1.6),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
      ),
      progressIndicatorTheme: ProgressIndicatorThemeData(
        color: t.teal,
        linearTrackColor: t.progressTrack,
        circularTrackColor: Colors.transparent,
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: t.nav,
        contentTextStyle: const TextStyle(fontFamily: fontFamily, color: Colors.white, fontSize: 13.5),
        actionTextColor: t.yellow,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(11)),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: t.page,
        modalBackgroundColor: t.page,
        surfaceTintColor: Colors.transparent,
        showDragHandle: true,
        dragHandleColor: t.fieldBorder,
        shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: t.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        titleTextStyle: textTheme.titleMedium,
        contentTextStyle: textTheme.bodyMedium,
      ),
      textSelectionTheme: TextSelectionThemeData(
        cursorColor: t.teal,
        selectionColor: t.teal.withValues(alpha: 0.24),
        selectionHandleColor: t.teal,
      ),
    );
  }

  /// Status bar icons for light pages and for the dark M03 top bar.
  static const SystemUiOverlayStyle lightPageOverlay = SystemUiOverlayStyle(
    statusBarColor: Color(0x00000000),
    statusBarIconBrightness: Brightness.dark,
    statusBarBrightness: Brightness.light,
  );

  static const SystemUiOverlayStyle darkHeaderOverlay = SystemUiOverlayStyle(
    statusBarColor: Color(0x00000000),
    statusBarIconBrightness: Brightness.light,
    statusBarBrightness: Brightness.dark,
  );
}
