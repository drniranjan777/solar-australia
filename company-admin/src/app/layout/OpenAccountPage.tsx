import { useEffect } from 'react';
import { browser } from '@solara/web-auth';

/** The portal reached an account page (sign-out, an ended session). Loading the address again opens it (main.tsx). */
export function OpenAccountPage() {
  useEffect(() => browser.reload(), []);
  return null;
}
