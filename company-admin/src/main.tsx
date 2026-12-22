import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import '@solara/ui/styles.css';
import { apiClient } from './app/apiClient';
import { AppProviders } from './app/providers';
import { router } from './app/router';

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element.');

createRoot(container).render(
  <StrictMode>
    <AppProviders client={apiClient}>
      <RouterProvider router={router} />
    </AppProviders>
  </StrictMode>,
);
