import { escapeHtml, LinkPolicy, placeholdersOf, redactPersonal, renderEmail, renderTemplate, UnsafeLinkError } from './template-renderer';

const links = new LinkPolicy(['http://localhost:5173', 'http://localhost:5174/', 'http://localhost:5173/sign', 'solara://']);

describe('renderTemplate', () => {
  it('substitutes {{variables}}, with or without spaces, and dotted paths', () => {
    expect(renderTemplate('Hi {{firstName}}, job {{ job.number }}', { firstName: 'Ava', job: { number: 'SL-1048' } })).toBe('Hi Ava, job SL-1048');
    expect(renderTemplate('{{job.number}}', { 'job.number': 'SL-1' })).toBe('SL-1');
  });

  it('renders missing variables as empty text and joins arrays', () => {
    expect(renderTemplate('Roles: {{roleNames}}{{missing}}', { roleNames: ['Installer', 'Designer'] })).toBe('Roles: Installer, Designer');
  });

  it('escapes values and literal text for HTML', () => {
    expect(renderTemplate('<b>{{name}}</b>', { name: '<script>alert(1)</script>' }, { html: true })).toBe(
      '&lt;b&gt;&lt;script&gt;alert(1)&lt;/script&gt;&lt;/b&gt;',
    );
    expect(escapeHtml(`"'&`)).toBe('&quot;&#39;&amp;');
  });

  it('rejects link variables outside the configured app URLs', () => {
    expect(() => renderTemplate('{{resetUrl}}', { resetUrl: 'https://evil.example/reset' }, { links })).toThrow(UnsafeLinkError);
    expect(() => renderTemplate('{{webUrl}}', { webUrl: 'http://localhost:5173.evil.test/x' }, { links })).toThrow(UnsafeLinkError);
    // A value with a URL scheme is a link whatever the variable is called.
    expect(() => renderTemplate('{{note}}', { note: 'javascript://alert(1)' }, { links })).toThrow(UnsafeLinkError);
    expect(renderTemplate('{{resetUrl}}', { resetUrl: 'http://localhost:5173/reset-password?token=abc' }, { links })).toBe(
      'http://localhost:5173/reset-password?token=abc',
    );
    expect(renderTemplate('{{appUrl}}', { appUrl: 'solara://activate?token=abc' }, { links })).toBe('solara://activate?token=abc');
    expect(renderTemplate('{{webUrl}}', { webUrl: 'http://localhost:5174/invitations/t' }, { links })).toBe('http://localhost:5174/invitations/t');
  });

  it('lists placeholders once, in order', () => {
    expect(placeholdersOf('{{a}} {{ b }} {{a}}')).toEqual(['a', 'b']);
  });
});

describe('redactPersonal', () => {
  it('hides names, addresses, codes and links but keeps company names and job details', () => {
    const out = renderTemplate(
      '{{firstName}} {{code}} {{resetUrl}} {{companyName}} {{jobNumber}} {{customer.name}}',
      { firstName: 'Ava', code: '123456', resetUrl: 'http://x', companyName: 'Bayline Solar', jobNumber: 'SL-1048', customer: { name: 'Amelia' } },
      { transform: redactPersonal },
    );
    expect(out).toBe('••• ••• ••• Bayline Solar SL-1048 •••');
  });
});

describe('renderEmail', () => {
  const version = {
    title: 'Invitation to {{companyName}}',
    body: 'Hi {{firstName}},\n\n{{inviterName}} invited you. Your code is {{code}}.\nOpen {{webUrl}}',
    ctaLabel: 'Accept invitation',
  };

  it('renders subject, text and escaped HTML with a call to action', () => {
    const email = renderEmail(
      version,
      { companyName: 'Bayline <Solar>', firstName: 'Ava', inviterName: 'Lena & Co', code: '481 220', webUrl: 'http://localhost:5173/invitations/tok' },
      links,
      'Sent by Solara.',
    );
    expect(email.subject).toBe('Invitation to Bayline <Solar>');
    expect(email.text).toContain('Your code is 481 220.');
    expect(email.text).toContain('Sent by Solara.');
    expect(email.html).toContain('<title>Invitation to Bayline &lt;Solar&gt;</title>');
    expect(email.html).toContain('Lena &amp; Co invited you.');
    expect(email.html).toContain('<a href="http://localhost:5173/invitations/tok"');
    expect(email.html).toContain('>Accept invitation</a>');
    expect(email.html).not.toContain('<Solar>');
  });

  it('refuses to render a message whose link points elsewhere', () => {
    expect(() => renderEmail(version, { webUrl: 'https://phish.example/invite' }, links, '')).toThrow(UnsafeLinkError);
  });
});
