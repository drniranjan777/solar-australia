/** Company account pages. Company Admin's host serves them; the website forwards the same paths there. */
export const ACCOUNT_PATHS = ['/sign-in', '/login', '/login/link', '/forgot-password', '/recover-access', '/reset-password', '/sign-up', '/sign-up/confirm'] as const;

export const isAccountPath = (pathname: string): boolean => (ACCOUNT_PATHS as readonly string[]).includes(pathname.replace(/\/+$/, ''));
