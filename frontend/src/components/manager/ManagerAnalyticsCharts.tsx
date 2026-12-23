import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";

export function ManagerPeakHoursChart({
  data = [],
}: {
  data?: Array<{ hour: string; orders: number }>;
}) {
  if (data.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
        No hourly order activity in selected window
      </div>
    );
  }
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
        <XAxis dataKey="hour" tick={{ fontSize: 11 }} />
        <YAxis tick={{ fontSize: 11 }} />
        <Tooltip />
        <Bar dataKey="orders" fill="#5f8787" radius={[6, 6, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function ManagerRevenueCharts({
  revenueTrend = [],
  categoryRevenue = [],
}: {
  revenueTrend?: Array<{ day: string; revenue: number }>;
  categoryRevenue?: Array<{ category_name: string; revenue: number }>;
}) {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <div className="rounded-sm border border-border bg-card p-5 shadow-soft">
        <h3 className="font-display text-sm font-semibold text-foreground">
          Daily Sales Revenue Trend
        </h3>
        <div className="mt-4 h-64">
          {revenueTrend.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              No revenue data in selected window
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={revenueTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Line
                  type="monotone"
                  dataKey="revenue"
                  stroke="#5f8787"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="rounded-sm border border-border bg-card p-5 shadow-soft">
        <h3 className="font-display text-sm font-semibold text-foreground">
          Category-Wise Revenue &amp; Peak Ordering Hours
        </h3>
        <div className="mt-4 h-64">
          {categoryRevenue.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              No category sales recorded yet
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryRevenue}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="category_name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar
                  dataKey="revenue"
                  fill="#e78a53"
                  radius={[8, 8, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
}
