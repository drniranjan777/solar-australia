import { useEffect } from 'react';
import { useLatest } from '../internal/useLatest';

/** True on macOS/iOS, where the command key (⌘) replaces Ctrl in shortcuts. */
export function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform ?? nav.platform ?? nav.userAgent ?? '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

/** Label of the shortcut modifier: "⌘" on Apple devices, "Ctrl" elsewhere. */
export function modifierKeyLabel(): string {
  return isApplePlatform() ? '⌘' : 'Ctrl';
}

export interface HotkeyOptions {
  enabled?: boolean;
  /** Fire even while focus is in a text field. Default true for chords with a modifier, false otherwise. */
  allowInInputs?: boolean;
  preventDefault?: boolean;
}

interface ParsedHotkey {
  key: string;
  mod: boolean;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
}

function parseHotkey(combo: string): ParsedHotkey {
  const parts = combo
    .toLowerCase()
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean);
  const key = parts.pop() ?? '';
  return {
    key,
    mod: parts.includes('mod'),
    ctrl: parts.includes('ctrl'),
    meta: parts.includes('meta') || parts.includes('cmd'),
    alt: parts.includes('alt'),
    shift: parts.includes('shift'),
  };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/** Checks a keyboard event against a combo such as "mod+k" (⌘K on Apple devices, Ctrl+K elsewhere) or "/". */
export function matchesHotkey(event: KeyboardEvent, combo: string, apple = isApplePlatform()): boolean {
  const parsed = parseHotkey(combo);
  if (event.key.toLowerCase() !== parsed.key) return false;
  const wantCtrl = parsed.ctrl || (parsed.mod && !apple);
  const wantMeta = parsed.meta || (parsed.mod && apple);
  return event.ctrlKey === wantCtrl && event.metaKey === wantMeta && event.altKey === parsed.alt && event.shiftKey === parsed.shift;
}

/** Registers a global keyboard shortcut, e.g. useHotkey('mod+k', openSearch). */
export function useHotkey(combo: string, handler: (event: KeyboardEvent) => void, options: HotkeyOptions = {}): void {
  const { enabled = true, preventDefault = true } = options;
  const handlerRef = useLatest(handler);
  const hasModifier = /(mod|ctrl|meta|cmd|alt)\+/i.test(combo);
  const allowInInputs = options.allowInInputs ?? hasModifier;

  useEffect(() => {
    if (!enabled) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (!allowInInputs && isEditableTarget(event.target)) return;
      if (!matchesHotkey(event, combo)) return;
      if (preventDefault) event.preventDefault();
      handlerRef.current(event);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [combo, enabled, allowInInputs, preventDefault, handlerRef]);
}
