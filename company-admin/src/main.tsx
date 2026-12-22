import { isAccountPath } from 'website/account/paths';

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element.');

// Two designs share this host: the account pages (sign-in, sign-up, password reset) and the portal. Each loads
// only its own styles, so moving between them is a full page load.
if (isAccountPath(window.location.pathname)) {
  void import('website/account').then(({ mountAccount }) => mountAccount(container));
} else {
  void import('./portal').then(({ mountPortal }) => mountPortal(container));
}
