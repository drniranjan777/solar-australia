import 'package:material_ui/material_ui.dart';

/// Status tones of pills, marks and alerts (prototype classes y, r, g, b, n, v).
enum Tone { yellow, red, green, blue, neutral, violet }

/// Background and foreground of one [Tone].
@immutable
class ToneColors {
  const ToneColors(this.background, this.foreground);

  final Color background;
  final Color foreground;
}

/// Solara design tokens in the logo colours, in step with the portals
/// (packages/ui/src/styles/solara.css), exposed as a [ThemeExtension] so widgets read them from the theme.
@immutable
class SolaraTokens extends ThemeExtension<SolaraTokens> {
  const SolaraTokens({
    required this.ink,
    required this.brand,
    required this.nav,
    required this.muted,
    required this.border,
    required this.action,
    required this.soft,
    required this.danger,
    required this.page,
    required this.surface,
    required this.fieldBorder,
    required this.fieldLabel,
    required this.focusRing,
    required this.keyboardFocus,
    required this.heroMuted,
    required this.darkMuted,
    required this.darkEyebrow,
    required this.progressTrack,
    required this.progressFill,
    required this.darkProgressTrack,
    required this.avatarBackground,
    required this.navInactive,
    required this.photoPlaceholder,
    required this.tones,
  });

  static const SolaraTokens light = SolaraTokens(
    ink: Color(0xFF01193D),
    brand: Color(0xFF174080),
    nav: Color(0xFF01193D),
    muted: Color(0xFF4C5A72),
    border: Color(0xFFDDE3EC),
    action: Color(0xFFFE9110),
    soft: Color(0xFFE6EAF2),
    danger: Color(0xFFB53136),
    page: Color(0xFFF3F5F9),
    surface: Color(0xFFFFFFFF),
    fieldBorder: Color(0xFFC9D2DF),
    fieldLabel: Color(0xFF3F4D66),
    focusRing: Color(0xFF4A6FA5),
    keyboardFocus: Color(0xFFC96A00),
    heroMuted: Color(0xFFC3CCDB),
    darkMuted: Color(0xFFC3CCDB),
    darkEyebrow: Color(0xFFFFB866),
    progressTrack: Color(0xFFDFE5EE),
    progressFill: Color(0xFF174080),
    darkProgressTrack: Color(0xFF2A4872),
    avatarBackground: Color(0xFFFFE6C7),
    navInactive: Color(0xFF4C5A72),
    photoPlaceholder: Color(0xFFDBE1EB),
    tones: {
      Tone.yellow: ToneColors(Color(0xFFFFF2CD), Color(0xFF805000)),
      Tone.red: ToneColors(Color(0xFFFDEBEC), Color(0xFFB02731)),
      Tone.green: ToneColors(Color(0xFFDFF5EC), Color(0xFF00654B)),
      Tone.blue: ToneColors(Color(0xFFE6EFFE), Color(0xFF27579D)),
      Tone.neutral: ToneColors(Color(0xFFEEF1F6), Color(0xFF4C5A72)),
      Tone.violet: ToneColors(Color(0xFFF1EAFB), Color(0xFF63479B)),
    },
  );

  /// Primary text.
  final Color ink;

  /// Logo navy, one step lighter: links, tabs and selected controls.
  final Color brand;

  /// Logo navy: top bars, hero, dark panels.
  final Color nav;

  /// Secondary text.
  final Color muted;

  /// Panel borders and dividers.
  final Color border;

  /// Logo orange: main buttons (always with [ink] text) and highlights on dark.
  final Color action;

  final Color soft;
  final Color danger;

  /// Page background.
  final Color page;
  final Color surface;
  final Color fieldBorder;
  final Color fieldLabel;

  /// Text field focus outline.
  final Color focusRing;

  /// Keyboard focus indicator.
  final Color keyboardFocus;

  /// Secondary text on the dark hero.
  final Color heroMuted;

  /// Secondary text on dark panels.
  final Color darkMuted;
  final Color darkEyebrow;
  final Color progressTrack;
  final Color progressFill;
  final Color darkProgressTrack;
  final Color avatarBackground;
  final Color navInactive;
  final Color photoPlaceholder;
  final Map<Tone, ToneColors> tones;

  ToneColors tone(Tone tone) => tones[tone]!;

  static SolaraTokens of(BuildContext context) =>
      Theme.of(context).extension<SolaraTokens>() ?? SolaraTokens.light;

  @override
  SolaraTokens copyWith({Color? ink, Color? brand, Color? nav, Color? muted, Color? page}) {
    return SolaraTokens(
      ink: ink ?? this.ink,
      brand: brand ?? this.brand,
      nav: nav ?? this.nav,
      muted: muted ?? this.muted,
      border: border,
      action: action,
      soft: soft,
      danger: danger,
      page: page ?? this.page,
      surface: surface,
      fieldBorder: fieldBorder,
      fieldLabel: fieldLabel,
      focusRing: focusRing,
      keyboardFocus: keyboardFocus,
      heroMuted: heroMuted,
      darkMuted: darkMuted,
      darkEyebrow: darkEyebrow,
      progressTrack: progressTrack,
      progressFill: progressFill,
      darkProgressTrack: darkProgressTrack,
      avatarBackground: avatarBackground,
      navInactive: navInactive,
      photoPlaceholder: photoPlaceholder,
      tones: tones,
    );
  }

  /// Tokens are brand constants; a theme switch swaps them without animation.
  @override
  SolaraTokens lerp(covariant ThemeExtension<SolaraTokens>? other, double t) {
    if (other is! SolaraTokens) return this;
    return t < 0.5 ? this : other;
  }
}
