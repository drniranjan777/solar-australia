import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import '../styles/site.css';
import { AccountApp } from './AccountApp';

export function mountAccount(container: HTMLElement): void {
  createRoot(container).render(
    <StrictMode>
      <BrowserRouter>
        <AccountApp />
      </BrowserRouter>
    </StrictMode>,
  );
}
