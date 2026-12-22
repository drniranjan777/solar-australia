import '../../routing/routes.dart';

/// The three layouts of the checklist: M05, M34 and M36.
enum ChecklistKind {
  installer,
  technician,
  electrician;

  static ChecklistKind? parse(String? view) => values.where((k) => k.name == view).firstOrNull;

  /// The focused layouts are for people with that role only. Anyone who also
  /// installs, designs or holds several roles needs the whole checklist.
  static ChecklistKind forRoles(Iterable<String> roles) => switch (roles.toSet().toList()) {
        ['technician'] => technician,
        ['electrician'] => electrician,
        _ => installer,
      };

  /// `?view=` of [Routes.checklist]; null for M05.
  String? get view => this == installer ? null : name;
}
