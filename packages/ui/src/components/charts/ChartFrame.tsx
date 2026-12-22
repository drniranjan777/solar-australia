import { useId, type ReactNode } from 'react';
import { cn } from '../../cn';

export interface ChartDataTable {
  /** Column headings; the first is the category ("Date"). */
  columns: readonly string[];
  /** Pre-formatted cells, one row per data point. */
  rows: ReadonlyArray<ReadonlyArray<ReactNode>>;
}

export interface ChartFrameProps {
  /** One-sentence description of what the chart shows, read by screen readers ("STCs created rose from 3,800 to 7,100."). */
  summary: string;
  /** Data behind the chart, rendered as a visually hidden table. */
  table?: ChartDataTable;
  /** Visible caption under the chart. */
  caption?: ReactNode;
  /** Legend (rendered after the chart, visible). */
  legend?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * Accessible wrapper for charts: <figure> with a text summary and an equivalent data table for
 * assistive technology; the drawn chart itself is hidden from it.
 */
export function ChartFrame({ summary, table, caption, legend, children, className }: ChartFrameProps) {
  const summaryId = useId();
  return (
    <figure className={cn('chart', className)} aria-describedby={summaryId}>
      <p id={summaryId} className="visually-hidden">
        {summary}
      </p>
      <div className="chart-canvas" aria-hidden="true">
        {children}
      </div>
      {legend}
      {table ? (
        // The wrapper is hidden, not the table: a <table> ignores a 1px height and would add blank space to the page.
        <div className="visually-hidden">
          <table>
            <caption>{summary}</caption>
            <thead>
              <tr>
                {table.columns.map((column) => (
                  <th key={column} scope="col">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, cellIndex) =>
                    cellIndex === 0 ? (
                      <th key={cellIndex} scope="row">
                        {cell}
                      </th>
                    ) : (
                      <td key={cellIndex}>{cell}</td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}

export interface LegendItem {
  label: ReactNode;
  color: string;
  value?: ReactNode;
}

/** Legend with coloured dots (`.dot`), optionally with values in a 2-column grid (donut legend). */
export function ChartLegend({ items, columns }: { items: readonly LegendItem[]; columns?: number }) {
  if (columns) {
    return (
      <ul className="grid chart-legend-grid" style={{ ['--cols' as string]: columns, listStyle: 'none', margin: 0, padding: 0 }}>
        {items.map((item, index) => (
          <li key={index} className="between">
            <span>
              <i className="dot" style={{ background: item.color }} aria-hidden="true" />
              {item.label}
            </span>
            {item.value !== undefined ? <b className="num">{item.value}</b> : null}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="chart-legend">
      {items.map((item, index) => (
        <li key={index}>
          <i className="dot" style={{ background: item.color }} aria-hidden="true" />
          {item.label}
          {item.value !== undefined ? <b className="num">{item.value}</b> : null}
        </li>
      ))}
    </ul>
  );
}
