import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/utils/formatters.dart';
import 'package:solara_field/core/utils/validators.dart';

void main() {
  group('Australian mobile numbers', () {
    test('normalise local, international and spaced forms to E.164', () {
      expect(Validators.normaliseAuMobile('0412 345 678'), '+61412345678');
      expect(Validators.normaliseAuMobile('0412-345-678'), '+61412345678');
      expect(Validators.normaliseAuMobile('+61 412 345 678'), '+61412345678');
      expect(Validators.normaliseAuMobile('61412345678'), '+61412345678');
      expect(Validators.normaliseAuMobile('(04) 1234 5678'), '+61412345678');
    });

    test('reject landlines, short numbers and other countries', () {
      expect(Validators.normaliseAuMobile('03 9123 4567'), isNull);
      expect(Validators.normaliseAuMobile('041234567'), isNull);
      expect(Validators.normaliseAuMobile('+64 21 123 4567'), isNull);
      expect(Validators.normaliseAuMobile(''), isNull);
    });
  });

  group('login identifier', () {
    test('emails are trimmed and lower-cased', () {
      final login = Validators.parseLogin('  Leo.Chen@Bayline.Example ');
      expect(login, isA<EmailLogin>());
      expect(login!.value, 'leo.chen@bayline.example');
      expect((login as EmailLogin).localPart, 'leo.chen');
    });

    test('mobiles become E.164', () {
      final login = Validators.parseLogin('0412 345 678');
      expect(login, isA<MobileLogin>());
      expect(login!.value, '+61412345678');
    });

    test('error copy for empty, bad email and bad mobile', () {
      expect(Validators.loginError(''), 'Enter your work email or mobile number.');
      expect(Validators.loginError('leo@'), 'Enter a valid email address.');
      expect(
        Validators.loginError('12345'),
        'Enter a valid Australian mobile number, for example 0412 345 678.',
      );
      expect(Validators.loginError('leo@bayline.example'), isNull);
      expect(Validators.loginError('0412345678'), isNull);
    });
  });

  group('passwords', () {
    test('policy: 12 to 128 characters without the email name', () {
      expect(Validators.newPasswordError(''), 'Enter a password.');
      expect(Validators.newPasswordError('short-pass'), 'Use at least 12 characters.');
      expect(Validators.newPasswordError('x' * 129), 'Use 128 characters or fewer.');
      expect(
        Validators.newPasswordError('my-LEO.CHEN-panels', emailLocalPart: 'leo.chen'),
        "Don't include your email name in your password.",
      );
      expect(Validators.newPasswordError('correct horse battery', emailLocalPart: 'leo.chen'), isNull);
    });

    test('confirmation must match', () {
      expect(Validators.confirmPasswordError('a-long-password', ''), 'Confirm your password.');
      expect(Validators.confirmPasswordError('a-long-password', 'a-long-passwore'), "Passwords don't match.");
      expect(Validators.confirmPasswordError('a-long-password', 'a-long-password'), isNull);
    });

    test('sign-in only checks presence', () {
      expect(Validators.requiredPasswordError(''), 'Enter your password.');
      expect(Validators.requiredPasswordError('x'), isNull);
    });
  });

  group('codes', () {
    test('six-digit codes accept pasted spaces and dashes', () {
      expect(Validators.sixDigitCodeError('472 039', emptyMessage: 'empty'), isNull);
      expect(Validators.sixDigitCodeError('472-039', emptyMessage: 'empty'), isNull);
      expect(Validators.sixDigitCodeError('', emptyMessage: 'Enter the code.'), 'Enter the code.');
      expect(Validators.sixDigitCodeError('47203', emptyMessage: 'empty'), 'Enter all 6 digits.');
      expect(Validators.sixDigitCodeError('47203a', emptyMessage: 'empty'), 'Enter all 6 digits.');
      expect(Validators.compactCode(' 47 20-39 '), '472039');
    });

    test('recovery codes look like xxxx-xxxx', () {
      expect(Validators.recoveryCodeError('abcd-1234'), isNull);
      expect(Validators.recoveryCodeError('abcd1234'), isNull);
      expect(Validators.recoveryCodeError(''), 'Enter a recovery code.');
      expect(Validators.recoveryCodeError('abc-123'), 'Recovery codes look like abcd-1234.');
    });
  });

  group('formatters', () {
    test('greeting follows the time of day', () {
      expect(Formatters.greeting(DateTime(2026, 12, 17, 5)), 'Good morning');
      expect(Formatters.greeting(DateTime(2026, 12, 17, 11, 59)), 'Good morning');
      expect(Formatters.greeting(DateTime(2026, 12, 17, 12)), 'Good afternoon');
      expect(Formatters.greeting(DateTime(2026, 12, 17, 17, 59)), 'Good afternoon');
      expect(Formatters.greeting(DateTime(2026, 12, 17, 18)), 'Good evening');
      expect(Formatters.greeting(DateTime(2026, 12, 17, 4, 59)), 'Good evening');
    });

    test('M03 eyebrow uses the company timezone city', () {
      expect(
        Formatters.dayEyebrow(DateTime(2026, 12, 17), timezone: 'Australia/Melbourne'),
        'THU 17 DEC • MELBOURNE',
      );
      expect(Formatters.dayEyebrow(DateTime(2026, 12, 17)), 'THU 17 DEC');
    });

    test('role phrase uses a/an and keeps acronyms', () {
      expect(Formatters.rolePhrase(['Installer']), 'an installer');
      expect(Formatters.rolePhrase(['Designer', 'Electrician']), 'a designer and electrician');
    });

    test('counts pluralise', () {
      expect(Formatters.count(1, 'job'), '1 job');
      expect(Formatters.count(2, 'job'), '2 jobs');
      expect(Formatters.count(3, 'correction'), '3 corrections');
    });
  });
}
