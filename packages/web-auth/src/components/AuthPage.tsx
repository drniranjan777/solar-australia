import type { ReactNode } from 'react';
import { AuthLayout } from '@solara/ui';
import { useWebsiteUrl } from '../api/authEndpoints';
import { EnvironmentAlert } from './EnvironmentAlert';

export interface AuthPageProps {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  environment?: string | null;
  children?: ReactNode;
}

/** S01 split layout with the right-hand stack: eyebrow, big title, intro, content, environment notice. */
export function AuthPage({ eyebrow, title, description, environment, children }: AuthPageProps) {
  const websiteUrl = useWebsiteUrl();
  return (
    <AuthLayout homeHref={websiteUrl}>
      {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
      <h1 className="big" style={{ margin: 0 }}>
        {title}
      </h1>
      {description ? <p style={{ margin: 0 }}>{description}</p> : null}
      {children}
      <EnvironmentAlert environment={environment} />
    </AuthLayout>
  );
}
