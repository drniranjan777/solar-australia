import type { MessageChannel, NotificationTiming } from '../../../database/schema';

/** Display order of channels in labels. */
const ORDER: MessageChannel[] = ['push', 'email', 'sms'];

function joinWords(words: string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

function capitalise(text: string): string {
  return text ? text[0]!.toUpperCase() + text.slice(1) : text;
}

/** S17 "Channel" column: "Push and email", "Email and SMS", "Push, email and SMS". */
export function channelsLabel(channels: readonly string[]): string {
  const names: Record<MessageChannel, string> = { push: 'push', email: 'email', sms: 'SMS' };
  const sorted = ORDER.filter((c) => channels.includes(c));
  return capitalise(joinWords(sorted.map((c) => names[c])));
}

/** Preview footer: "App notification and email". */
export function previewChannelsLabel(channels: readonly string[]): string {
  const names: Record<MessageChannel, string> = { push: 'app notification', email: 'email', sms: 'SMS' };
  const sorted = ORDER.filter((c) => channels.includes(c));
  return capitalise(joinWords(sorted.map((c) => names[c])));
}

export interface TimingInput {
  triggerKey?: string;
  timing: NotificationTiming;
  timingHours: number | null;
  remindEveryHours: number | null;
  maxReminders: number | null;
  daysBefore: number[] | null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** S17 "Timing": "Immediate", "1 hour before due", "Every 24 hours until signed (max 3)". */
export function timingLabel(rule: TimingInput): string {
  switch (rule.timing) {
    case 'immediate':
      return 'Immediate';
    case 'after_professionals_sign':
      return 'After professionals sign';
    case 'before_due':
      return `${plural(rule.timingHours ?? 1, 'hour')} before due`;
    case 'reminder_until_done': {
      const until = rule.triggerKey?.startsWith('signature') ? 'signed' : 'done';
      return `Every ${plural(rule.remindEveryHours ?? 24, 'hour')} until ${until} (max ${rule.maxReminders ?? 0})`;
    }
    case 'before_expiry': {
      const days = [...(rule.daysBefore ?? [])].sort((a, b) => b - a);
      if (!days.length) return 'Before expiry';
      return `${joinWords(days.map(String))} ${days.length === 1 && days[0] === 1 ? 'day' : 'days'} before expiry`;
    }
    default:
      return rule.timing;
  }
}

/** GSM-7 and UCS-2 SMS segmentation (160/153 and 70/67 characters). */
export function smsParts(text: string): number {
  if (!text.length) return 0;
  const gsm = /^[\n\r @£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà^{}\\[~\]|€]*$/.test(text);
  const single = gsm ? 160 : 70;
  const multi = gsm ? 153 : 67;
  return text.length <= single ? 1 : Math.ceil(text.length / multi);
}

/**
 * Renders the sender name pattern: "{company} via Solara" → "Bayline Solar via Solara". Platform
 * messages (no company) are sent under the platform display name alone.
 */
export function renderSenderName(pattern: string, companyName: string | null, platformName: string): string {
  if (pattern.includes('{company}') && !companyName) return platformName;
  const name = pattern.replace(/\{company\}/g, companyName ?? platformName);
  return name.replace(/\s+/g, ' ').trim().slice(0, 78) || platformName;
}
