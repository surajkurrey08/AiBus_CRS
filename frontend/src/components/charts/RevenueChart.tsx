import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { money, revenue } from "../../data/demo-data.ts";

export type RevenuePoint = {
  day: string;
  revenue: number;
  previous: number;
};

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function formatIsoDay(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  return `${String(d).padStart(2, "0")} ${MONTHS[m - 1] || ""}`;
}

function buildTimeline(
  points: RevenuePoint[],
  weekly: boolean,
  endDate?: string,
): RevenuePoint[] {
  const hasNonIsoPoints =
    points.length > 0 && points.some((p) => !/^\d{4}-\d{2}-\d{2}$/.test(p.day));
  if (hasNonIsoPoints) {
    return weekly ? points.slice(-7) : points;
  }

  const byDay = new Map<string, RevenuePoint>();
  for (const p of points) {
    byDay.set(p.day, p);
  }

  const anchorIso =
    endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)
      ? endDate
      : new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Kolkata",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date());

  const count = weekly ? 7 : 14;
  const anchorMs = Date.parse(`${anchorIso}T12:00:00Z`);
  const series: RevenuePoint[] = [];

  for (let i = count - 1; i >= 0; i--) {
    const iso = new Date(anchorMs - i * 86400000).toISOString().slice(0, 10);
    const hit = byDay.get(iso);
    series.push({
      day: formatIsoDay(iso),
      revenue: hit?.revenue ?? 0,
      previous: hit?.previous ?? 0,
    });
  }
  return series;
}

function buildYAxisScale(series: RevenuePoint[]) {
  const peak = series.reduce(
    (max, item) => Math.max(max, item.revenue || 0, item.previous || 0),
    0,
  );
  if (peak <= 0) {
    return { domain: [0, 1000] as [number, number], ticks: [0, 250, 500, 750, 1000] };
  }
  const rawStep = peak / 4;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const normalized = rawStep / magnitude;
  const niceFactor = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  const step = Math.max(250, niceFactor * magnitude);
  return {
    domain: [0, step * 4] as [number, number],
    ticks: [0, step, step * 2, step * 3, step * 4],
  };
}

function formatTick(v: number): string {
  if (v === 0) return "₹0";
  if (v >= 1000) {
    const k = v / 1000;
    return `₹${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `₹${v}`;
}

export function RevenueChart({
  weekly = false,
  points = revenue,
  endDate,
  chartType = "area",
}: {
  weekly?: boolean;
  points?: RevenuePoint[];
  endDate?: string;
  chartType?: "area" | "bar";
}) {
  const data = buildTimeline(points, weekly, endDate);
  const { domain, ticks } = buildYAxisScale(data);

  return (
    <div className="revenue-chart">
      <ResponsiveContainer width="100%" height={235}>
        {chartType === "bar" ? (
          <BarChart data={data} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 4" vertical={false} stroke="#e9eef0" />
            <XAxis
              dataKey="day"
              axisLine={false}
              tickLine={false}
              fontSize={10.5}
              tick={{ fill: "#64748b" }}
              minTickGap={16}
            />
            <YAxis
              tickFormatter={formatTick}
              axisLine={false}
              tickLine={false}
              fontSize={10.5}
              tick={{ fill: "#64748b" }}
              domain={domain}
              ticks={ticks}
            />
            <Tooltip
              formatter={(v) => money(Number(v))}
              contentStyle={{
                borderRadius: 8,
                border: "1px solid #e2e8f0",
                fontSize: 12,
              }}
            />
            <Bar
              dataKey="previous"
              name="Previous period"
              fill="#bccbd0"
              radius={[4, 4, 0, 0]}
              barSize={12}
            />
            <Bar
              dataKey="revenue"
              name="This period"
              fill="#146c74"
              radius={[4, 4, 0, 0]}
              barSize={16}
            />
          </BarChart>
        ) : (
          <AreaChart data={data} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
            <defs>
              <linearGradient id="revenueFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#146c74" stopOpacity={0.16} />
                <stop offset="100%" stopColor="#146c74" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 4" vertical={false} stroke="#e9eef0" />
            <XAxis
              dataKey="day"
              axisLine={false}
              tickLine={false}
              fontSize={10}
              tick={{ fill: "#86949d" }}
              minTickGap={16}
            />
            <YAxis
              tickFormatter={formatTick}
              axisLine={false}
              tickLine={false}
              fontSize={10}
              tick={{ fill: "#86949d" }}
              domain={domain}
              ticks={ticks}
            />
            <Tooltip
              formatter={(v) => money(Number(v))}
              contentStyle={{
                borderRadius: 8,
                border: "1px solid #e8edf0",
                fontSize: 12,
              }}
            />
            <Area
              type="monotone"
              dataKey="previous"
              name="Previous period"
              stroke="#bccbd0"
              strokeDasharray="5 5"
              fill="none"
              strokeWidth={1.5}
            />
            <Area
              type="monotone"
              dataKey="revenue"
              name="This period"
              stroke="#146c74"
              fill="url(#revenueFill)"
              strokeWidth={2.5}
              dot={{ r: 3, fill: "#146c74", stroke: "#ffffff", strokeWidth: 1.5 }}
              activeDot={{ r: 5, fill: "#146c74", stroke: "#ffffff", strokeWidth: 2 }}
            />
          </AreaChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
