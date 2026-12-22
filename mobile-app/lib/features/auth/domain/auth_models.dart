import 'package:flutter/foundation.dart';

import '../../../core/network/json_reader.dart';
import '../../../core/utils/formatters.dart';
import 'terms_document.dart';

/// Signed-in user (`Me.user`).
@immutable
class MeUser {
  const MeUser({
    required this.id,
    required this.email,
    required this.firstName,
    required this.lastName,
    required this.initials,
    this.mobile,
    this.mfaEnabled = false,
  });

  factory MeUser.fromJson(Map<String, Object?> json) {
    final first = json.optString('firstName') ?? '';
    final last = json.optString('lastName') ?? '';
    final email = json.optString('email') ?? '';
    return MeUser(
      id: json.requireString('id'),
      email: email,
      firstName: first,
      lastName: last,
      initials: (json.optString('initials')?.trim().isNotEmpty ?? false)
          ? json.optString('initials')!.trim()
          : Formatters.initials(first, last, fallback: email),
      mobile: json.optString('mobile'),
      mfaEnabled: json.optBool('mfaEnabled'),
    );
  }

  final String id;
  final String email;
  final String firstName;
  final String lastName;
  final String initials;
  final String? mobile;
  final bool mfaEnabled;

  String get fullName {
    final name = '$firstName $lastName'.trim();
    return name.isEmpty ? email : name;
  }
}

/// Company of the session (`Me.company`).
@immutable
class MeCompany {
  const MeCompany({
    required this.id,
    required this.code,
    required this.tradingName,
    required this.status,
    this.legalName,
    this.timezone,
    this.restricted = false,
  });

  factory MeCompany.fromJson(Map<String, Object?> json) => MeCompany(
        id: json.requireString('id'),
        code: json.optString('code') ?? '',
        tradingName: json.requireString('tradingName'),
        legalName: json.optString('legalName'),
        status: json.optString('status') ?? 'active',
        timezone: json.optString('timezone'),
        restricted: json.optBool('restricted'),
      );

  final String id;
  final String code;
  final String tradingName;
  final String? legalName;
  final String status;

  /// IANA zone, e.g. `Australia/Melbourne`.
  final String? timezone;

  /// Suspended or expired subscription: sign-in works, new work is limited.
  final bool restricted;
}

@immutable
class MeRole {
  const MeRole({required this.id, required this.code, required this.name});

  factory MeRole.fromJson(Map<String, Object?> json) => MeRole(
        id: json.optString('id') ?? '',
        code: json.optString('code') ?? '',
        name: json.requireString('name'),
      );

  final String id;
  final String code;
  final String name;
}

/// The signed-in profile returned by `GET /auth/me` and in `AuthResult.me`.
///
/// The raw JSON is kept so the cached copy round-trips without loss.
@immutable
class Me {
  const Me._({
    required this.raw,
    required this.user,
    required this.surface,
    required this.company,
    required this.roles,
    required this.jobTitle,
    required this.permissions,
    required this.environment,
  });

  factory Me.fromJson(Map<String, Object?> json) {
    final membership = json.optObject('membership');
    return Me._(
      raw: Map.unmodifiable(json),
      user: MeUser.fromJson(json.requireObject('user')),
      surface: json.optString('surface') ?? 'field',
      company: json.optObject('company') == null ? null : MeCompany.fromJson(json.requireObject('company')),
      roles: membership == null ? const [] : membership.objectList('roles').map(MeRole.fromJson).toList(),
      jobTitle: membership?.optString('jobTitle'),
      permissions: {
        for (final permission in json.objectList('permissions')) ?permission.optString('code'),
      },
      environment: json.optString('environment'),
    );
  }

  final Map<String, Object?> raw;
  final MeUser user;
  final String surface;
  final MeCompany? company;
  final List<MeRole> roles;
  final String? jobTitle;

  /// Effective permission codes, e.g. `evidence.capture`.
  final Set<String> permissions;
  final String? environment;

  /// `Installer` or `Installer, Electrician` (M24 small text).
  String get roleLabel {
    final names = roles.map((r) => r.name).where((n) => n.trim().isNotEmpty).toList();
    if (names.isNotEmpty) return names.join(', ');
    return jobTitle?.trim().isNotEmpty == true ? jobTitle!.trim() : 'Team member';
  }

  bool can(String permission) => permissions.contains(permission);

  Map<String, Object?> toJson() => raw;
}

/// A company the user can choose after `select_company`.
@immutable
class CompanyChoice {
  const CompanyChoice({
    required this.companyId,
    required this.code,
    required this.tradingName,
    required this.status,
    this.roleNames = const [],
  });

  factory CompanyChoice.fromJson(Map<String, Object?> json) => CompanyChoice(
        companyId: json.requireString('companyId'),
        code: json.optString('code') ?? '',
        tradingName: json.requireString('tradingName'),
        status: json.optString('status') ?? 'active',
        roleNames: json.stringList('roleNames'),
      );

  final String companyId;
  final String code;
  final String tradingName;
  final String status;
  final List<String> roleNames;

  bool get isActive => status == 'active';
}

/// `AuthResult` of the auth contract.
sealed class AuthResult {
  const AuthResult();

  factory AuthResult.fromJson(Map<String, Object?> json) {
    switch (json.requireString('status')) {
      case 'authenticated':
        return AuthAuthenticated(
          accessToken: json.requireString('accessToken'),
          expiresIn: json.requireInt('expiresIn'),
          refreshToken: json.optString('refreshToken'),
          me: Me.fromJson(json.requireObject('me')),
          firstRun: json.optBool('firstRun'),
        );
      case 'select_company':
        return AuthSelectCompany(
          selectionToken: json.requireString('selectionToken'),
          companies: json.objectList('companies').map(CompanyChoice.fromJson).toList(),
        );
      case 'mfa_required':
        return AuthMfaRequired(challengeToken: json.requireString('challengeToken'));
      case 'handoff':
        return AuthHandoff(redirectUrl: json.requireString('redirectUrl'));
      case final other:
        throw FormatException('Unknown auth status "$other"');
    }
  }
}

final class AuthAuthenticated extends AuthResult {
  const AuthAuthenticated({
    required this.accessToken,
    required this.expiresIn,
    required this.me,
    this.refreshToken,
    this.firstRun = false,
  });

  final String accessToken;
  final int expiresIn;

  /// Always present for the field surface.
  final String? refreshToken;
  final Me me;
  final bool firstRun;
}

final class AuthSelectCompany extends AuthResult {
  const AuthSelectCompany({required this.selectionToken, required this.companies});

  /// Valid for 5 minutes, single use.
  final String selectionToken;
  final List<CompanyChoice> companies;
}

final class AuthMfaRequired extends AuthResult {
  const AuthMfaRequired({required this.challengeToken});

  final String challengeToken;
}

/// Web-only result; the field app never asks for it.
final class AuthHandoff extends AuthResult {
  const AuthHandoff({required this.redirectUrl});

  final String redirectUrl;
}

/// Login access of an invitation.
enum LoginAccess { web, mobile, webAndMobile }

/// Channel the invitation code was sent by.
enum CodeChannel { email, sms }

/// `GET /auth/invitations/:token` — never includes the email or mobile.
@immutable
class InvitationSummary {
  const InvitationSummary({
    required this.kind,
    required this.firstName,
    required this.lastName,
    required this.roleNames,
    required this.loginAccess,
    required this.codeChannel,
    this.companyName,
    this.invitedByName,
    this.expiresAt,
    this.requiresMfa = false,
    this.existingAccount = false,
    this.terms = const [],
  });

  factory InvitationSummary.fromJson(Map<String, Object?> json) => InvitationSummary(
        kind: json.optString('kind') ?? 'company',
        firstName: json.optString('firstName') ?? '',
        lastName: json.optString('lastName') ?? '',
        companyName: json.optString('companyName'),
        roleNames: json.stringList('roleNames'),
        invitedByName: json.optString('invitedByName'),
        expiresAt: json.optDateTime('expiresAt'),
        loginAccess: switch (json.optString('loginAccess')) {
          'web' => LoginAccess.web,
          'web_and_mobile' => LoginAccess.webAndMobile,
          _ => LoginAccess.mobile,
        },
        codeChannel: json.optString('codeChannel') == 'sms' ? CodeChannel.sms : CodeChannel.email,
        requiresMfa: json.optBool('requiresMfa'),
        existingAccount: json.optBool('existingAccount'),
        terms: TermsDocument.listOf(json.optObject('terms')).where((d) => d.isOpenForField).toList(),
      );

  /// `company` or `platform`.
  final String kind;
  final String firstName;
  final String lastName;
  final String? companyName;
  final List<String> roleNames;
  final String? invitedByName;
  final DateTime? expiresAt;
  final LoginAccess loginAccess;
  final CodeChannel codeChannel;

  /// The web portal asks for two-step verification at its first sign-in.
  final bool requiresMfa;

  /// Already a Solara user (another company): accept with the current password.
  final bool existingAccount;

  /// Current terms to accept with the invitation.
  final List<TermsDocument> terms;

  /// The field app can only activate company invitations with mobile access.
  bool get allowsMobileApp => kind == 'company' && loginAccess != LoginAccess.web;

  String get fullName => '$firstName $lastName'.trim();
}

/// `device` object of sign-in and activation requests.
@immutable
class DevicePayload {
  const DevicePayload({
    required this.installationId,
    required this.platform,
    this.model,
    this.osVersion,
    this.appVersion,
    this.pushToken,
  });

  final String installationId;

  /// `ios` or `android`.
  final String platform;
  final String? model;
  final String? osVersion;
  final String? appVersion;
  final String? pushToken;

  Map<String, Object?> toJson() => {
        'installationId': installationId,
        'platform': platform,
        'model': ?model,
        'osVersion': ?osVersion,
        'appVersion': ?appVersion,
        'pushToken': ?pushToken,
      };
}
