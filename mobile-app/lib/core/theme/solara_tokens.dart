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

/// Solara design tokens (docs/reference/Design_tokens.json and the prototype
/// stylesheet), exposed as a [ThemeExtension] so widgets read them from the theme.
@immutable
class SolaraTokens extends ThemeExtension<SolaraTokens> {
  const SolaraTokens({
    required this.ink,
    required this.teal,
    required this.nav,
    required this.muted,
    required this.border,
    required this.yellow,
    required this.softGreen,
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
    ink: Color(0xFF112F39),
    teal: Color(0xFF006E61),
    nav: Color(0xFF102D37),
    muted: Color(0xFF59707A),
    border: Color(0xFFDFE7E9),
    yellow: Color(0xFFFFDB70),
    softGreen: Color(0xFFE1F5EE),
    danger: Color(0xFFB53136),
    page: Color(0xFFF2F6F7),
    surface: Color(0xFFFFFFFF),
    fieldBorder: Color(0xFFCAD8DC),
    fieldLabel: Color(0xFF46606A),
    focusRing: Color(0xFF4AA491),
    keyboardFocus: Color(0xFFDF9C0B),
    heroMuted: Color(0xFFBEDADF),
    darkMuted: Color(0xFFC9DEE2),
    darkEyebrow: Color(0xFF9EDBCE),
    progressTrack: Color(0xFFDCE9EA),
    progressFill: Color(0xFF12806C),
    darkProgressTrack: Color(0xFF34525C),
    avatarBackground: Color(0xFFCCEBE1),
    navInactive: Color(0xFF59717B),
    photoPlaceholder: Color(0xFFD6E4E4),
    tones: {
      Tone.yellow: ToneColors(Color(0xFFFFF2CD), Color(0xFF805000)),
      Tone.red: ToneColors(Color(0xFFFDEBEC), Color(0xFFB02731)),
      Tone.green: ToneColors(Color(0xFFDFF5EC), Color(0xFF00654B)),
      Tone.blue: ToneColors(Color(0xFFE6EFFE), Color(0xFF27579D)),
      Tone.neutral: ToneColors(Color(0xFFEEF2F4), Color(0xFF506670)),
      Tone.violet: ToneColors(Color(0xFFF1EAFB), Color(0xFF63479B)),
    },
  );

  /// Primary text.
  final Color ink;

  /// Brand teal: primary buttons, links, focus.
  final Color teal;

  /// Dark navy: top bars, hero, dark panels.
  final Color nav;

  /// Secondary text.
  final Color muted;

  /// Panel borders and dividers.
  final Color border;

  /// Sun yellow: logo and highlights on dark.
  final Color yellow;

  final Color softGreen;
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
  SolaraTokens copyWith({Color? ink, Color? teal, Color? nav, Color? muted, Color? page}) {
    return SolaraTokens(
      ink: ink ?? this.ink,
      teal: teal ?? this.teal,
      nav: nav ?? this.nav,
      muted: muted ?? this.muted,
      border: border,
      yellow: yellow,
      softGreen: softGreen,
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
