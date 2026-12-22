import type { Schemas } from '@solara/api-client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useApiClient } from '@solara/api-client/react';

/* Mirrors backend/src/modules/schedule/dto/schedule.response.ts field for field. */

export type ScheduleView = 'day' | 'week';
export type ScheduleTone = 'b' | 'r' | 'y' | 'g';
export type ScheduleCellState = 'booked' | 'available' | 'leave' | 'unavailable';

export interface ScheduleSlotView {
  start: string;
  end: string;
}
export interface ScheduleDayView {
  date: string;
  label: string;
  isToday: boolean;
}
export interface ScheduleEntryView {
  jobId: string;
  jobNumber: string;
  label: string;
  tone: ScheduleTone;
}
export type ScheduleCellView = Schemas['ScheduleCellView'];
export type ScheduleRowView = Schemas['ScheduleRowView'];
export interface ScheduleRoleOption {
  value: string;
  label: string;
  count: number;
}
export interface ScheduleMemberOption {
  memberId: string;
  name: string;
  roleLabel: string;
}
export type ScheduleResponse = Schemas['ScheduleResponse'];

export interface ScheduleQuery {
  view: ScheduleView;
  date?: string;
  roles?: string;
  memberIds?: string;
}

export const scheduleKeys = {
  grid: (q: ScheduleQuery) => ['schedule', q] as const,
};

export function useSchedule(q: ScheduleQuery) {
  const client = useApiClient();
  const query: Record<string, string> = { view: q.view };
  if (q.date) query.date = q.date;
  if (q.roles) query.roles = q.roles;
  if (q.memberIds) query.memberIds = q.memberIds;
  return useQuery({ queryKey: scheduleKeys.grid(q), queryFn: () => client.request<ScheduleResponse>('/schedule', { query }), placeholderData: keepPreviousData });
}
