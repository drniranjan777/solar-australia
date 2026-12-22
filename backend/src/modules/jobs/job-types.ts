import type { jobEquipment, jobs } from '../../database/schema';

export type JobRow = typeof jobs.$inferSelect;
export type EquipmentLineRow = typeof jobEquipment.$inferSelect;
