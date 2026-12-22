/** Leaves the website, for example to the Company Admin portal. Replaces the entry so Back doesn't repeat a used link. */
export function goTo(url: string): void {
  window.location.replace(url);
}
