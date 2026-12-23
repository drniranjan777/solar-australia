import { generateKeyPairSync } from 'node:crypto';
import { createServer, type AddressInfo } from 'node:net';
import { loadConfig } from '../../../config/env';
import { DeliveryError } from './driver.types';
import { createMailDriver } from './mail.drivers';
import { createPushDriver, FcmPushDriver } from './push.drivers';
import { createSmsDriver, TwilioSmsDriver } from './sms.drivers';

const cfg = (env: Record<string, string> = {}) => loadConfig({ NODE_ENV: 'test', APP_ENV: 'test', ...env });

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('driver selection', () => {
  it('follows MAIL_DRIVER, SMS_DRIVER and PUSH_DRIVER', () => {
    expect(createMailDriver(cfg()).name).toBe('console');
    expect(createMailDriver(cfg({ MAIL_DRIVER: 'file' })).name).toBe('file');
    expect(createMailDriver(cfg({ MAIL_DRIVER: 'smtp' })).name).toBe('smtp');
    expect(createSmsDriver(cfg({ SMS_DRIVER: 'twilio' })).name).toBe('twilio');
    expect(createPushDriver(cfg({ PUSH_DRIVER: 'fcm' })).name).toBe('fcm');
    expect(createPushDriver(cfg()).name).toBe('log');
  });

  it('fails permanently when SMTP is selected without a host', async () => {
    await expect(createMailDriver(cfg({ MAIL_DRIVER: 'smtp' })).send({ reference: 'MSG-1', to: 'a@b.test', subject: 's', text: 't', html: 'h' })).rejects.toMatchObject({
      code: 'PROVIDER_NOT_CONFIGURED',
      permanent: true,
    });
  });
});

describe('SmtpMailDriver', () => {
  /** A mail server that offers no STARTTLS and records what it is sent. */
  async function plainServer(): Promise<{ port: number; received: string[]; close: () => void }> {
    const received: string[] = [];
    const server = createServer((socket) => {
      socket.on('error', () => undefined);
      socket.write('220 plain.test ESMTP\r\n');
      socket.on('data', (chunk) => {
        const line = chunk.toString();
        received.push(line);
        if (/^EHLO/i.test(line)) socket.write('250-plain.test\r\n250 AUTH PLAIN LOGIN\r\n');
        else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
        else socket.write('502 not supported\r\n');
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    return { port: (server.address() as AddressInfo).port, received, close: () => server.close() };
  }

  it.each([
    ['production', false],
    ['development', true],
  ])('in %s, sends the login without encryption: %s', async (appEnv, sent) => {
    const server = await plainServer();
    try {
      const driver = createMailDriver({
        ...cfg({ MAIL_DRIVER: 'smtp', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(server.port), SMTP_USER: 'api', SMTP_PASS: 'not-a-real-token' }),
        APP_ENV: appEnv as 'production' | 'development',
      });
      await expect(driver.send({ reference: 'MSG-1', to: 'a@b.test', subject: 's', text: 't', html: 'h' })).rejects.toBeInstanceOf(DeliveryError);
      expect(server.received.some((line) => /^AUTH/i.test(line))).toBe(sent);
    } finally {
      server.close();
    }
  });
});

describe('TwilioSmsDriver', () => {
  const twilio = { SMS_DRIVER: 'twilio', TWILIO_ACCOUNT_SID: 'AC123', TWILIO_AUTH_TOKEN: 'secret', TWILIO_FROM: '+61400000000' };

  it('posts the message with basic auth and returns the message sid', async () => {
    const fetchFn = jest.fn(async () => jsonResponse(201, { sid: 'SM1' }));
    const driver = new TwilioSmsDriver(cfg(twilio), fetchFn as unknown as typeof fetch);
    await expect(driver.send({ reference: 'MSG-1', to: '+61412345678', body: 'Code 123456' })).resolves.toEqual({ providerMessageId: 'SM1' });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from('AC123:secret').toString('base64')}`);
    expect(new URLSearchParams(init.body as string).get('To')).toBe('+61412345678');
  });

  it('treats 4xx as permanent and 429/5xx as retryable', async () => {
    const bad = new TwilioSmsDriver(cfg(twilio), (async () => jsonResponse(400, { code: 21211, message: 'Invalid To' })) as unknown as typeof fetch);
    await expect(bad.send({ reference: 'MSG-1', to: '+61', body: 'x' })).rejects.toMatchObject({ code: 'TWILIO_21211', permanent: true });
    const busy = new TwilioSmsDriver(cfg(twilio), (async () => jsonResponse(503, {})) as unknown as typeof fetch);
    await expect(busy.send({ reference: 'MSG-1', to: '+61', body: 'x' })).rejects.toMatchObject({ code: 'TWILIO_HTTP_503', permanent: false });
    const down = new TwilioSmsDriver(cfg(twilio), (async () => {
      throw new Error('ECONNRESET');
    }) as unknown as typeof fetch);
    await expect(down.send({ reference: 'MSG-1', to: '+61', body: 'x' })).rejects.toBeInstanceOf(DeliveryError);
  });

  it('is not configured without credentials', async () => {
    await expect(new TwilioSmsDriver(cfg({ SMS_DRIVER: 'twilio' })).send({ reference: 'MSG-1', to: '+61', body: 'x' })).rejects.toMatchObject({
      code: 'PROVIDER_NOT_CONFIGURED',
      permanent: true,
    });
  });
});

describe('FcmPushDriver', () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const account = JSON.stringify({ project_id: 'solara-test', client_email: 'push@solara-test.iam.gserviceaccount.com', private_key: privateKey });

  it('exchanges a signed JWT for an access token, sends per device and reports unregistered tokens', async () => {
    const fetchFn = jest.fn(async (url: string, init: RequestInit) => {
      if (url.includes('oauth2')) {
        const assertion = new URLSearchParams(init.body as string).get('assertion')!;
        expect(assertion.split('.')).toHaveLength(3);
        return jsonResponse(200, { access_token: 'ya29.token', expires_in: 3600 });
      }
      const body = JSON.parse(init.body as string) as { message: { token: string } };
      if (body.message.token === 'stale') return jsonResponse(404, { error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } });
      return jsonResponse(200, { name: 'projects/solara-test/messages/1' });
    });
    const driver = new FcmPushDriver(cfg({ PUSH_DRIVER: 'fcm', FCM_SERVICE_ACCOUNT_JSON: account }), fetchFn as unknown as typeof fetch);
    const result = await driver.send({ reference: 'MSG-9', tokens: ['good', 'stale'], title: 'New assignment', body: 'SL-1048', data: { link: '/jobs/1' } });
    expect(result).toEqual({ providerMessageId: 'projects/solara-test/messages/1', invalidTokens: ['stale'], delivered: 1 });
    const sendCall = fetchFn.mock.calls.find(([u]) => u.includes('messages:send'))!;
    expect((sendCall[1].headers as Record<string, string>).Authorization).toBe('Bearer ya29.token');
    // The access token is cached between sends.
    await driver.send({ reference: 'MSG-10', tokens: ['good'], title: 't', body: 'b', data: {} });
    expect(fetchFn.mock.calls.filter(([u]) => u.includes('oauth2'))).toHaveLength(1);
  });

  it('fails permanently when no device accepts the message and is not configured without a service account', async () => {
    const fetchFn = jest.fn(async (url: string) =>
      url.includes('oauth2') ? jsonResponse(200, { access_token: 't', expires_in: 3600 }) : jsonResponse(404, { error: { details: [{ errorCode: 'UNREGISTERED' }] } }),
    );
    const driver = new FcmPushDriver(cfg({ PUSH_DRIVER: 'fcm', FCM_SERVICE_ACCOUNT_JSON: account }), fetchFn as unknown as typeof fetch);
    await expect(driver.send({ reference: 'MSG-1', tokens: ['stale'], title: 't', body: 'b', data: {} })).rejects.toMatchObject({ code: 'NO_VALID_DEVICE', permanent: true });
    await expect(new FcmPushDriver(cfg({ PUSH_DRIVER: 'fcm' })).send({ reference: 'MSG-1', tokens: ['x'], title: 't', body: 'b', data: {} })).rejects.toMatchObject({
      code: 'PROVIDER_NOT_CONFIGURED',
    });
  });

  it('uses the configured provider address and asks for immediate display', async () => {
    const fetchFn = jest.fn(async (url: string) => (url.includes('oauth2') ? jsonResponse(200, { access_token: 't', expires_in: 3600 }) : jsonResponse(200, { name: 'm' })));
    const driver = new FcmPushDriver(cfg({ PUSH_DRIVER: 'fcm', FCM_SERVICE_ACCOUNT_JSON: account, FCM_API_BASE_URL: 'http://127.0.0.1:9099/' }), fetchFn as unknown as typeof fetch);
    await driver.send({ reference: 'MSG-1', tokens: ['a'], title: 't', body: 'b', data: {} });
    const [url, init] = fetchFn.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:9099/v1/projects/solara-test/messages:send');
    expect(JSON.parse(init.body as string)).toMatchObject({ message: { android: { priority: 'HIGH' }, apns: { payload: { aps: { sound: 'default' } } } } });
  });

  it('retries when the provider is overloaded', async () => {
    const fetchFn = jest.fn(async (url: string) => (url.includes('oauth2') ? jsonResponse(200, { access_token: 't', expires_in: 3600 }) : jsonResponse(503, { error: { status: 'UNAVAILABLE' } })));
    const driver = new FcmPushDriver(cfg({ PUSH_DRIVER: 'fcm', FCM_SERVICE_ACCOUNT_JSON: account }), fetchFn as unknown as typeof fetch);
    await expect(driver.send({ reference: 'MSG-1', tokens: ['a'], title: 't', body: 'b', data: {} })).rejects.toMatchObject({ code: 'FCM_UNAVAILABLE', permanent: false });
  });
});
