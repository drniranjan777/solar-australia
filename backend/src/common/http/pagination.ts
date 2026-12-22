import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { asc, desc, type AnyColumn, type SQL } from 'drizzle-orm';
import { ValidationFailedError } from '../errors/app-errors';

/** Standard list query: ?page=1&pageSize=25&q=&sort=createdAt:desc */
export class PageQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 25;

  /** Free-text search. */
  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;

  /** field:asc|desc, e.g. createdAt:desc */
  @ApiPropertyOptional({ example: 'createdAt:desc' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z][A-Za-z0-9]*:(asc|desc)$/, { message: 'sort must look like field:asc or field:desc' })
  sort?: string;
}

/** Paged response envelope. Controllers document it with a concrete subclass (see PagedResponse). */
export interface Paged<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export function paged<T>(items: T[], total: number, query: Pick<PageQueryDto, 'page' | 'pageSize'>): Paged<T> {
  return { items, total, page: query.page ?? 1, pageSize: query.pageSize ?? 25 };
}

export function offsetOf(query: Pick<PageQueryDto, 'page' | 'pageSize'>): { limit: number; offset: number } {
  const pageSize = query.pageSize ?? 25;
  return { limit: pageSize, offset: ((query.page ?? 1) - 1) * pageSize };
}

/**
 * Resolves ?sort=field:dir against an allow-list of sortable columns.
 * Unknown fields are a 400 so clients learn the contract.
 */
export function orderByFrom(sort: string | undefined, columns: Record<string, AnyColumn | SQL>, fallback: SQL): SQL {
  if (!sort) return fallback;
  const [field, dir] = sort.split(':');
  const column = columns[field];
  if (!column) throw ValidationFailedError.field('sort', `Sorting by "${field}" is not supported.`);
  return dir === 'asc' ? asc(column) : desc(column);
}

/** Base class for documented paged responses: class JobPage extends PagedResponse<JobSummary> { @ApiProperty({ type: [JobSummary] }) items!: JobSummary[] } */
export abstract class PagedResponse<T> implements Paged<T> {
  abstract items: T[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 25 })
  pageSize!: number;

  @ApiProperty({ example: 120 })
  total!: number;
}

/** Escapes % and _ for ILIKE searches. */
export function likePattern(q: string): string {
  return `%${q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
