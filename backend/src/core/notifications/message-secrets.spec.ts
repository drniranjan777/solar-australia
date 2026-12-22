import { overrideConfig } from '../../config/env';
import { isSecretVariable, sealVariables, unsealVariables } from './message-secrets';

describe('message secrets', () => {
  beforeAll(() => {
    overrideConfig({ NODE_ENV: 'test', APP_ENV: 'test' });
  });

  it('treats codes and token links as secret', () => {
    for (const name of ['code', 'otp', 'resetUrl', 'webUrl', 'appUrl', 'recoveryUrl', 'verifyUrl', 'signingLink', 'enrolmentToken']) {
      expect(isSecretVariable(name)).toBe(true);
    }
    for (const name of ['firstName', 'companyName', 'expiresInMinutes', 'roleNames']) expect(isSecretVariable(name)).toBe(false);
  });

  it('keeps no secret in clear and restores every variable', () => {
    const variables = { firstName: 'Nina', code: '123456', webUrl: 'http://localhost:5173/invitations/tok', expiresAt: null };
    const { variables: clear, sealed } = sealVariables(variables);
    expect(clear).toEqual({ firstName: 'Nina', expiresAt: null });
    expect(sealed).toEqual(expect.any(String));
    expect(sealed).not.toContain('123456');
    expect(sealed).not.toContain('invitations/tok');
    expect(unsealVariables(clear, sealed)).toEqual(variables);
  });

  it('seals nothing when there is no secret, and rejects a tampered blob', () => {
    expect(sealVariables({ firstName: 'Nina' }).sealed).toBeNull();
    const { variables, sealed } = sealVariables({ code: '654321' });
    const parts = sealed!.split('.');
    parts[3] = Buffer.from('{"code":"000000"}').toString('base64');
    expect(() => unsealVariables(variables, parts.join('.'))).toThrow();
  });
});
