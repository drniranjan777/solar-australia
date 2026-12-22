import { useId, type ReactNode } from 'react';
import {
  Area,
  AreaChart as RechartsAreaChart,
  Bar,
  BarChart as RechartsBarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart as RechartsLineChart,
  Pie,
  PieChart,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';
import { formatNumber } from '../../format';
import { ChartFrame, ChartLegend } from './ChartFrame';

/** Chart palette from the logo colours: blue, orange, teal, violet, pink. Checked for colour-blind separation in this order. */
export const CHART_COLORS = ['#2a5aa8', '#e8830c', '#179c94', '#8a63c9', '#cf4a80'] as const;
const LINE_COLOR = '#174080';
const AREA_COLOR = '#5b86c9';
const GRID_COLOR = '#dde3ec';
const TICK_STYLE = { fontSize: 11.5, fill: '#4c5a72' };

export interface ChartSeries<T> {
  /** Numeric field in each data row. */
  key: Extract<keyof T, string>;
  label: string;
  color?: string;
}

interface CartesianBaseProps<T extends object> {
  data: readonly T[];
  /** Category field (dates, months, names). */
  xKey: Extract<keyof T, string>;
  series: readonly ChartSeries<T>[];
  /** Screen-reader summary of the trend or comparison. */
  summary: string;
  /** Heading for the category column of the accessible table. Default "Category". */
  categoryLabel?: string;
  /** Plot height in px. Default 230 (prototype dashboard). */
  height?: number;
  formatCategory?: (value: T[Extract<keyof T, string>]) => string;
  /** Formats axis ticks, tooltip values and the accessible table. Default formatNumber. */
  formatValue?: (value: number) => string;
  /** Show the legend. Default: when there is more than one series. */
  showLegend?: boolean;
  caption?: ReactNode;
  className?: string;
}

function colorOf(index: number, color?: string): string {
  return color ?? CHART_COLORS[index % CHART_COLORS.length] ?? LINE_COLOR;
}

function toNumber(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : 0;
}

function buildTable<T extends object>(props: CartesianBaseProps<T>) {
  const formatValue = props.formatValue ?? ((value: number) => formatNumber(value));
  const formatCategory = props.formatCategory ?? ((value: unknown) => String(value ?? ''));
  return {
    columns: [props.categoryLabel ?? 'Category', ...props.series.map((series) => series.label)],
    rows: props.data.map((row) => [formatCategory(row[props.xKey]), ...props.series.map((series) => formatValue(toNumber(row[series.key])))]),
  };
}

function renderTooltip(formatValue: (value: number) => string, formatLabel: (label: unknown) => string) {
  return function ChartTooltipContent({ active, payload, label }: TooltipContentProps) {
    if (!active || !payload || payload.length === 0) return null;
    return (
      <div className="chart-tooltip">
        <b>{formatLabel(label)}</b>
        {payload.map((entry) => (
          <div key={String(entry.dataKey ?? entry.name)} className="row" style={{ gap: 6 }}>
            <i className="dot" style={{ background: entry.color ?? entry.stroke ?? LINE_COLOR, marginRight: 0 }} />
            <span>{entry.name}</span>
            <b className="num" style={{ marginLeft: 'auto', display: 'inline' }}>
              {formatValue(toNumber(entry.value))}
            </b>
          </div>
        ))}
      </div>
    );
  };
}

function legendFor<T>(series: readonly ChartSeries<T>[], show: boolean | undefined) {
  if (!(show ?? series.length > 1)) return undefined;
  return <ChartLegend items={series.map((item, index) => ({ label: item.label, color: colorOf(index, item.color) }))} />;
}

function categoryFormatter<T extends object>(props: CartesianBaseProps<T>) {
  return (value: unknown) => (props.formatCategory ? props.formatCategory(value as T[Extract<keyof T, string>]) : String(value ?? ''));
}

export interface BarChartProps<T extends object> extends CartesianBaseProps<T> {
  /** Stack the series in one bar per category. */
  stacked?: boolean;
  /** Horizontal bars (categories on the y axis). */
  horizontal?: boolean;
}

/** Bar chart (recharts) with the Solara palette, dashed grid and an accessible summary/table. */
export function BarChart<T extends object>(props: BarChartProps<T>) {
  const { data, xKey, series, summary, height = 230, stacked = false, horizontal = false, showLegend, caption, className } = props;
  const formatValue = props.formatValue ?? ((value: number) => formatNumber(value));
  const formatCategory = categoryFormatter(props);
  const rows = data as T[];
  return (
    <ChartFrame summary={summary} table={buildTable(props)} legend={legendFor(series, showLegend)} caption={caption} className={className}>
      <RechartsBarChart
        responsive
        data={rows}
        layout={horizontal ? 'vertical' : 'horizontal'}
        style={{ width: '100%', height }}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        accessibilityLayer={false}
      >
        <CartesianGrid stroke={GRID_COLOR} strokeDasharray="4 4" vertical={horizontal} horizontal={!horizontal} />
        {horizontal ? (
          <>
            <XAxis type="number" tickFormatter={(value: number) => formatValue(value)} tick={TICK_STYLE} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey={xKey} tickFormatter={formatCategory} tick={TICK_STYLE} axisLine={false} tickLine={false} width={110} />
          </>
        ) : (
          <>
            <XAxis dataKey={xKey} tickFormatter={formatCategory} tick={TICK_STYLE} axisLine={false} tickLine={false} />
            <YAxis tickFormatter={(value: number) => formatValue(value)} tick={TICK_STYLE} axisLine={false} tickLine={false} width={48} />
          </>
        )}
        <Tooltip cursor={{ fill: 'rgba(1, 25, 61, 0.05)' }} content={renderTooltip(formatValue, formatCategory)} />
        {series.map((item, index) => (
          <Bar
            key={item.key}
            dataKey={item.key}
            name={item.label}
            fill={colorOf(index, item.color)}
            stackId={stacked ? 'stack' : undefined}
            radius={stacked ? 0 : horizontal ? [0, 6, 6, 0] : [6, 6, 0, 0]}
            maxBarSize={36}
            isAnimationActive={false}
          />
        ))}
      </RechartsBarChart>
    </ChartFrame>
  );
}

export interface LineChartProps<T extends object> extends CartesianBaseProps<T> {
  /** Fill under the first series with the navy gradient (prototype dashboard). */
  area?: boolean;
  /** Mark the last point of the first series (prototype dashboard). Default true. */
  markLast?: boolean;
}

/** Line chart (recharts): 3.3 px navy line, dashed grid, optional gradient area. */
export function LineChart<T extends object>(props: LineChartProps<T>) {
  const { data, xKey, series, summary, height = 230, area = false, markLast = true, showLegend, caption, className } = props;
  const gradientId = `solara-area-${useId().replace(/:/g, '')}`;
  const formatValue = props.formatValue ?? ((value: number) => formatNumber(value));
  const formatCategory = categoryFormatter(props);
  const rows = data as T[];
  const lastIndex = rows.length - 1;
  const lineColor = (index: number, color?: string) => color ?? (index === 0 ? LINE_COLOR : colorOf(index));
  const dot = (index: number, color: string) =>
    markLast && index === 0
      ? (dotProps: { cx?: number; cy?: number; index?: number }) =>
          dotProps.index === lastIndex && dotProps.cx !== undefined && dotProps.cy !== undefined ? (
            <circle key="last" cx={dotProps.cx} cy={dotProps.cy} r={6} fill={color} stroke="white" strokeWidth={2} />
          ) : (
            <g key={`dot-${dotProps.index ?? 0}`} />
          )
      : false;
  const axes = (
    <>
      <CartesianGrid stroke={GRID_COLOR} strokeDasharray="4 4" vertical={false} />
      <XAxis dataKey={xKey} tickFormatter={formatCategory} tick={TICK_STYLE} axisLine={false} tickLine={false} minTickGap={24} />
      <YAxis tickFormatter={(value: number) => formatValue(value)} tick={TICK_STYLE} axisLine={false} tickLine={false} width={48} />
      <Tooltip cursor={{ stroke: GRID_COLOR }} content={renderTooltip(formatValue, formatCategory)} />
    </>
  );
  const legend = legendFor(
    series.map((item, index) => ({ ...item, color: lineColor(index, item.color) })),
    showLegend,
  );

  if (area) {
    return (
      <ChartFrame summary={summary} table={buildTable(props)} legend={legend} caption={caption} className={className}>
        <RechartsAreaChart responsive data={rows} style={{ width: '100%', height }} margin={{ top: 10, right: 10, bottom: 0, left: 0 }} accessibilityLayer={false}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={AREA_COLOR} stopOpacity={0.35} />
              <stop offset="100%" stopColor={AREA_COLOR} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          {axes}
          {series.map((item, index) => {
            const color = lineColor(index, item.color);
            return (
              <Area
                key={item.key}
                type="linear"
                dataKey={item.key}
                name={item.label}
                stroke={color}
                strokeWidth={index === 0 ? 3.3 : 2}
                strokeLinejoin="round"
                fill={index === 0 ? `url(#${gradientId})` : 'transparent'}
                dot={dot(index, color)}
                activeDot={{ r: 5, fill: color, stroke: 'white', strokeWidth: 2 }}
                isAnimationActive={false}
              />
            );
          })}
        </RechartsAreaChart>
      </ChartFrame>
    );
  }

  return (
    <ChartFrame summary={summary} table={buildTable(props)} legend={legend} caption={caption} className={className}>
      <RechartsLineChart responsive data={rows} style={{ width: '100%', height }} margin={{ top: 10, right: 10, bottom: 0, left: 0 }} accessibilityLayer={false}>
        {axes}
        {series.map((item, index) => {
          const color = lineColor(index, item.color);
          return (
            <Line
              key={item.key}
              type="linear"
              dataKey={item.key}
              name={item.label}
              stroke={color}
              strokeWidth={index === 0 ? 3.3 : 2}
              strokeLinejoin="round"
              dot={dot(index, color)}
              activeDot={{ r: 5, fill: color, stroke: 'white', strokeWidth: 2 }}
              isAnimationActive={false}
            />
          );
        })}
      </RechartsLineChart>
    </ChartFrame>
  );
}

/** Line chart with the navy gradient area under the first series. */
export function AreaChart<T extends object>(props: Omit<LineChartProps<T>, 'area'>) {
  return <LineChart {...props} area />;
}

export interface DonutSlice {
  label: string;
  value: number;
  color?: string;
}

export interface DonutChartProps {
  data: readonly DonutSlice[];
  summary?: string;
  /** Centre label under the total. Default "Total". */
  totalLabel?: string;
  /** Override the centre figure (defaults to the sum of the values). */
  total?: number;
  formatValue?: (value: number) => string;
  /** Legend columns (prototype: 2). */
  legendColumns?: number;
  className?: string;
}

/** Donut (recharts Pie): 158 px ring with the total in a 116 px centre and a dot legend with values. */
export function DonutChart({ data, summary, totalLabel = 'Total', total, formatValue = (value) => formatNumber(value), legendColumns = 2, className }: DonutChartProps) {
  const sum = total ?? data.reduce((accumulator, slice) => accumulator + slice.value, 0);
  const slices = data.map((slice, index) => ({ ...slice, color: colorOf(index, slice.color) }));
  const description =
    summary ?? `${totalLabel} ${formatValue(sum)}: ${slices.map((slice) => `${slice.label} ${formatValue(slice.value)}`).join(', ')}.`;
  const hasData = slices.some((slice) => slice.value > 0);
  return (
    <ChartFrame
      summary={description}
      table={{ columns: ['Category', 'Value'], rows: slices.map((slice) => [slice.label, formatValue(slice.value)]) }}
      legend={<ChartLegend columns={legendColumns} items={slices.map((slice) => ({ label: slice.label, color: slice.color, value: formatValue(slice.value) }))} />}
      className={className}
    >
      <div className="donut" style={{ width: 158, height: 158, margin: '19px auto' }}>
        <PieChart width={158} height={158} accessibilityLayer={false}>
          <Pie
            data={hasData ? slices : [{ label: 'None', value: 1, color: GRID_COLOR }]}
            dataKey="value"
            nameKey="label"
            cx="50%"
            cy="50%"
            innerRadius={58}
            outerRadius={79}
            startAngle={90}
            endAngle={-270}
            stroke="none"
            isAnimationActive={false}
          >
            {(hasData ? slices : [{ label: 'None', value: 1, color: GRID_COLOR }]).map((slice) => (
              <Cell key={slice.label} fill={slice.color} />
            ))}
          </Pie>
        </PieChart>
        <div className="donut-center">
          <div className="big num">{formatValue(sum)}</div>
          <small>{totalLabel}</small>
        </div>
      </div>
    </ChartFrame>
  );
}
