import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, type WebsiteConfig } from './api';

interface ConfigState {
  /** null while loading or when the API can't be reached. */
  config: WebsiteConfig | null;
  failed: boolean;
  retry: () => void;
}

const ConfigContext = createContext<ConfigState>({ config: null, failed: false, retry: () => {} });

/** Site settings kept in Super Admin (sign-up open, support email, link lifetimes, published prices). */
export function ConfigProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<WebsiteConfig | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    api.config().then(
      (value) => live && setConfig(value),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);
  const state = useMemo(() => ({ config, failed, retry }), [config, failed, retry]);
  return <ConfigContext value={state}>{children}</ConfigContext>;
}

export const useWebsiteConfig = () => use(ConfigContext);
