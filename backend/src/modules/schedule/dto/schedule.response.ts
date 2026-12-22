import { ApiProperty } from '@nestjs/swagger';

export class ScheduleSlotView {
  @ApiProperty({ example: '08:00' }) start!: string;
  @ApiProperty({ example: '10:00' }) end!: string;
}

export class ScheduleDayView {
  @ApiProperty({ example: '2026-12-14' }) date!: string;
  @ApiProperty({ example: 'Mon 14' }) label!: string;
  @ApiProperty() isToday!: boolean;
}

export class ScheduleEntryView {
  @ApiProperty() jobId!: string;
  @ApiProperty({ example: 'SL-1048' }) jobNumber!: string;
  @ApiProperty({ example: 'SL-1048 • Arrival' }) label!: string;
  @ApiProperty({ enum: ['b', 'r', 'y', 'g'], description: 'b booked/working, r open blocker, y waiting, g done.' }) tone!: 'b' | 'r' | 'y' | 'g';
}

export class ScheduleCellView {
  @ApiProperty({ description: 'Slot index (day view) or weekday index 0–6 (week view).' }) slotIndex!: number;
  @ApiProperty() date!: string;
  @ApiProperty({ enum: ['booked', 'available', 'leave', 'unavailable'] }) state!: 'booked' | 'available' | 'leave' | 'unavailable';
  @ApiProperty({ type: [ScheduleEntryView] }) entries!: ScheduleEntryView[];
  @ApiProperty({ description: 'Minutes booked on visits in the cell.' }) bookedMinutes!: number;
  @ApiProperty({ type: String, nullable: true, example: 'Non-working day' }) note!: string | null;
}

export class ScheduleRowView {
  @ApiProperty() memberId!: string;
  @ApiProperty({ example: 'Leo Chen' }) name!: string;
  @ApiProperty({ enum: ['installer', 'technician', 'designer', 'electrician'] }) role!: string;
  @ApiProperty({ example: 'Installer' }) roleLabel!: string;
  @ApiProperty({ type: [ScheduleCellView] }) cells!: ScheduleCellView[];
}

export class ScheduleRoleOption {
  @ApiProperty() value!: string;
  @ApiProperty({ example: 'Installers' }) label!: string;
  @ApiProperty() count!: number;
}

export class ScheduleMemberOption {
  @ApiProperty() memberId!: string;
  @ApiProperty() name!: string;
  @ApiProperty() roleLabel!: string;
}

/** GET /schedule (C31). */
export class ScheduleResponse {
  @ApiProperty({ enum: ['day', 'week'] }) view!: 'day' | 'week';
  @ApiProperty({ example: '2026-12-17' }) date!: string;
  @ApiProperty({ example: '2026-12-17', description: 'Today in the company time zone.' }) today!: string;
  @ApiProperty({ example: 'Australia/Melbourne' }) timezone!: string;
  @ApiProperty({ description: 'False when the company has not set business hours: the day grid has no columns.' }) businessHoursSet!: boolean;
  @ApiProperty({ type: [ScheduleSlotView] }) slots!: ScheduleSlotView[];
  @ApiProperty({ type: [ScheduleDayView], description: 'Monday–Sunday of the week (week view).' }) days!: ScheduleDayView[];
  @ApiProperty({ type: [ScheduleRowView] }) rows!: ScheduleRowView[];
  @ApiProperty({ type: [ScheduleRoleOption] }) roleOptions!: ScheduleRoleOption[];
  @ApiProperty({ type: [ScheduleMemberOption] }) memberOptions!: ScheduleMemberOption[];
  @ApiProperty({ description: 'Field team members exist at all (empty state "No field team members yet.").' }) hasCrew!: boolean;
}
