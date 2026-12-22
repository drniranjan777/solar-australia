# Schedule module

C31 Crew schedule: `GET /api/v1/schedule?view=day|week&date=YYYY-MM-DD&roles=&memberIds=`
(`schedule.read`, company scope).

- Rows: active members holding a field or sign-off job role (installer, technician, designer,
  electrician), ordered by role then name; `roles` and `memberIds` narrow them.
- Day view: two-hour columns across the company setting `businessHours` (no setting → no columns and
  `businessHoursSet: false`). Week view: Monday–Sunday cells with one pill per job and booked minutes.
- Entries come from job visits (crew members on the visit) and the member's tasks due in the slot;
  tones: red open blocker or returned task, yellow waiting (signature, document, on hold, submitted),
  green done, blue booked or working. Free slots read Available, Leave or Unavailable from the member's
  availability.
- Bookings only, never positions (BRD p14): the response carries no coordinates.
