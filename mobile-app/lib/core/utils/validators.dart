/// Input rules shared by M01, M32 and the password screens. The server stays
/// authoritative; these checks give fast, specific feedback before a request.
library;

/// A sign-in identifier: a lower-cased email or an Australian mobile in E.164.
sealed class LoginIdentifier {
  const LoginIdentifier(this.value);

  /// Normalised value sent to the API as `login`.
  final String value;
}

final class EmailLogin extends LoginIdentifier {
  const EmailLogin(super.value);

  /// The part before `@`, used by the password rule "must not contain the email name".
  String get localPart => value.split('@').first;
}

final class MobileLogin extends LoginIdentifier {
  const MobileLogin(super.value);
}

class Validators {
  const Validators._();

  static final RegExp _email = RegExp(r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$");
  static final RegExp _mobileSeparators = RegExp(r'[\s()\-]');

  /// Mirrors the backend `normaliseAuMobile`: `04xx xxx xxx`, `614…` and `+614…`
  /// become `+614xxxxxxxx`; anything else returns null.
  static String? normaliseAuMobile(String raw) {
    final compact = raw.trim().replaceAll(_mobileSeparators, '');
    if (RegExp(r'^04\d{8}$').hasMatch(compact)) return '+61${compact.substring(1)}';
    if (RegExp(r'^\+614\d{8}$').hasMatch(compact)) return compact;
    if (RegExp(r'^614\d{8}$').hasMatch(compact)) return '+$compact';
    return null;
  }

  /// Lower-cases and checks an email address; returns null when invalid.
  static String? normaliseEmail(String raw) {
    final value = raw.trim().toLowerCase();
    if (value.length > 254 || !_email.hasMatch(value)) return null;
    return value;
  }

  /// Parses the M01/M32 "Work email or mobile" field.
  static LoginIdentifier? parseLogin(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return null;
    if (trimmed.contains('@')) {
      final email = normaliseEmail(trimmed);
      return email == null ? null : EmailLogin(email);
    }
    final mobile = normaliseAuMobile(trimmed);
    return mobile == null ? null : MobileLogin(mobile);
  }

  /// Error copy for the login field, or null when valid.
  static String? loginError(String raw) {
    if (raw.trim().isEmpty) return 'Enter your work email or mobile number.';
    if (parseLogin(raw) == null) {
      return raw.contains('@')
          ? 'Enter a valid email address.'
          : 'Enter a valid Australian mobile number, for example 0412 345 678.';
    }
    return null;
  }

  static String? requiredPasswordError(String raw) =>
      raw.isEmpty ? 'Enter your password.' : null;

  static const int passwordMinLength = 12;
  static const int passwordMaxLength = 128;

  static bool passwordLengthOk(String password) =>
      password.length >= passwordMinLength && password.length <= passwordMaxLength;

  /// Names shorter than three characters are ignored, as on the server.
  static bool containsEmailName(String password, String emailName) {
    final name = emailName.trim().toLowerCase();
    return name.length >= 3 && password.toLowerCase().contains(name);
  }

  /// Client-side copy of the contract password policy (length and email name).
  /// The breached-password check happens on the server.
  static String? newPasswordError(String password, {String? emailLocalPart}) {
    if (password.isEmpty) return 'Enter a password.';
    if (password.length < passwordMinLength) return 'Use at least 12 characters.';
    if (password.length > passwordMaxLength) return 'Use 128 characters or fewer.';
    if (containsEmailName(password, emailLocalPart ?? '')) {
      return "Don't include your email name in your password.";
    }
    return null;
  }

  static String? confirmPasswordError(String password, String confirmation) {
    if (confirmation.isEmpty) return 'Confirm your password.';
    if (password != confirmation) return "Passwords don't match.";
    return null;
  }

  /// Removes spaces and separators from a pasted one-time code.
  static String compactCode(String raw) => raw.replaceAll(RegExp(r'[\s\-]'), '');

  /// Six-digit codes: invitation, password reset and authenticator codes.
  static String? sixDigitCodeError(String raw, {required String emptyMessage}) {
    final code = compactCode(raw);
    if (code.isEmpty) return emptyMessage;
    if (!RegExp(r'^\d{6}$').hasMatch(code)) return 'Enter all 6 digits.';
    return null;
  }

  /// Recovery codes have the form `xxxx-xxxx`.
  static String? recoveryCodeError(String raw) {
    final value = raw.trim();
    if (value.isEmpty) return 'Enter a recovery code.';
    if (!RegExp(r'^[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}$').hasMatch(value)) {
      return 'Recovery codes look like abcd-1234.';
    }
    return null;
  }
}
