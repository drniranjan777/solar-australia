import { clsx, type ClassValue } from 'clsx';

export type { ClassValue };

/** Joins class names, skipping falsy values: cn('btn', primary && 'primary', className). */
export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs);
}
