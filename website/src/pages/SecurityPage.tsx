import { ClipboardList, FileLock2, KeyRound, Users, Building2, MapPin, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { ContentPage } from '../components/ContentPage';
import { usePage } from '../lib/usePage';

/** Only statements the platform enforces today (docs/ARCHITECTURE.md, docs/contracts/auth.md). */
const ITEMS: ReadonlyArray<readonly [LucideIcon, string, string]> = [
  [Building2, 'Your company’s data stays separate', 'The database itself limits every request to the company you’re signed in to.'],
  [Users, 'You decide who can do what', 'Give each person a role with only the permissions they need, and remove access at any time.'],
  [KeyRound, 'Passwords are protected', 'We store passwords only as one-way hashes, and refuse ones found in known data breaches.'],
  [ClipboardList, 'Changes are recorded', 'A log keeps who did what and when, and it can’t be edited in the app.'],
  [FileLock2, 'Files aren’t public', 'Photos and documents open through links that expire after a short time.'],
  [MapPin, 'Evidence keeps its context', 'Each photo keeps the time and location recorded when it was taken.'],
];

export default function SecurityPage() {
  usePage('Security');
  return (
    <ContentPage eyebrow="Security" title="How we protect your jobs and customers" lead="Job evidence includes people’s homes, names and signatures. Here’s how the platform looks after it." width="">
      <ul className="grid gap-x-12 gap-y-10 md:grid-cols-2 lg:grid-cols-3">
        {ITEMS.map(([Icon, title, text]) => (
          <li key={title}>
            <span className="grid h-12 w-12 place-items-center rounded-[14px] bg-peach text-navy">
              <Icon size={24} strokeWidth={1.8} aria-hidden />
            </span>
            <h2 className="mt-5 text-lg leading-[26px]">{title}</h2>
            <p className="mt-1.5 max-w-[360px]">{text}</p>
          </li>
        ))}
      </ul>
      <p className="mt-14 max-w-[640px]">
        Found a security problem?{' '}
        <Link to="/contact" className="font-medium text-navy underline underline-offset-4">
          Tell us
        </Link>{' '}
        and we’ll look into it.
      </p>
    </ContentPage>
  );
}
