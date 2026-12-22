import { Injectable } from '@nestjs/common';

/**
 * Reminder and overdue scheduler. Timing comes from notification_rules (S17) and the company's
 * notification_policies (C28); reminder_dispatches makes each reminder go out once.
 */
@Injectable()
export class RemindersService {}
