import { useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { Alert, Button } from '@solara/ui';

export interface RecoveryCodesProps {
  codes: readonly string[];
}

/** One-time recovery codes shown once after enrolling a factor (copy or download as a text file). */
export function RecoveryCodes({ codes }: RecoveryCodesProps) {
  const [copied, setCopied] = useState(false);
  const text = codes.join('\n');

  const copy = async () => {
    if (!navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const download = () => {
    const blob = new Blob([`Solara recovery codes\nEach code works once.\n\n${text}\n`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'solara-recovery-codes.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="stack">
      <Alert tone="y" title="Save your recovery codes">
        Each code works once if you lose access to your authenticator. We won’t show them again.
      </Alert>
      <ol aria-label="Recovery codes" className="grid" style={{ ['--cols' as string]: 2, listStyle: 'none', margin: 0, padding: 0, gap: 8 }}>
        {codes.map((code) => (
          <li key={code}>
            <code className="num">{code}</code>
          </li>
        ))}
      </ol>
      <div className="row" style={{ gap: 9 }}>
        <Button icon={Copy} onClick={copy}>
          Copy codes
        </Button>
        <Button icon={Download} onClick={download}>
          Download
        </Button>
        <span role="status" className="mut" style={{ fontSize: 12 }}>
          {copied ? 'Codes copied.' : ''}
        </span>
      </div>
    </div>
  );
}
