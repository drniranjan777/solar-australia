import { formatAud } from '../../common/utils/money';

/** A per-STC rate for messages: "40¢" below one dollar, otherwise "A$1.20" (super-admin-2 §0.2). */
export function formatRateCentsText(cents: number): string {
  return cents < 100 ? `${cents}¢` : formatAud(cents);
}
