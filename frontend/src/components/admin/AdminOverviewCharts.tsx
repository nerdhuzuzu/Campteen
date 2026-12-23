import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";

interface AdminOverviewChartsProps {
  establishmentBreakdown?: Array<{ name: string; revenue: number }>;
  financialTrend?: Array<{ day: string; revenue: number }>;
  categoryPerformance?: Array<{ category: string; unitsSold: number }>;
  dailyStatusTrends?: Array<{ day: string; completed: number; cancelled: number }>;
  peakHours?: Array<{ hour: string; orders: number }>;
}

export function AdminRevenueAndTrendCharts({
  establishmentBreakdown = [],
  financialTrend = [],
  categoryPerformance = [],
  dailyStatusTrends = [],
}: AdminOverviewChartsProps) {
  return (
    <>
      {/* Charts: Establishment Revenue Comparison & Financial Trends */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-sm border border-border bg-card p-5 shadow-soft">
          <h3 className="font-display text-sm font-semibold text-foreground">
            Establishment Revenue Comparison
          </h3>
          <div className="mt-4 h-64">
            {establishmentBreakdown.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                No establishments registered yet
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={establishmentBreakdown}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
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

        <div className="rounded-sm border border-border bg-card p-5 shadow-soft">
          <h3 className="font-display text-sm font-semibold text-foreground">
            Platform Daily Financial Trend
          </h3>
          <div className="mt-4 h-64">
            {financialTrend.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                No financial transactions in selected period
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={financialTrend}>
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
      </div>

      {/* Popular Food Categories & Order Completion vs Cancellation Trends */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-sm border border-border bg-card p-5 shadow-soft">
          <h3 className="font-display text-sm font-semibold text-foreground">
            Most Popular Food Categories
          </h3>
          <div className="mt-4 h-60">
            {categoryPerformance.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                No category sales recorded in selected period
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryPerformance}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="category" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="unitsSold" fill="#5f8787" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-sm border border-border bg-card p-5 shadow-soft">
          <h3 className="font-display text-sm font-semibold text-foreground">
            Completion vs Cancellation Trends &amp; Peak Campus Hours
          </h3>
          <div className="mt-4 h-60">
            {dailyStatusTrends.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                No order trend records in selected period
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={dailyStatusTrends}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="completed"
                    name="Completed"
                    stroke="#16a34a"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="cancelled"
                    name="Cancelled / Rejected"
                    stroke="#dc2626"
                    strokeWidth={2}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

export function AdminPeakHoursChart({
  peakHours = [],
}: {
  peakHours?: Array<{ hour: string; orders: number }>;
}) {
  if (peakHours.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
        No peak hour orders recorded yet
      </div>
    );
  }
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={peakHours}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
        <XAxis dataKey="hour" tick={{ fontSize: 11 }} />
        <YAxis tick={{ fontSize: 11 }} />
        <Tooltip />
        <Bar dataKey="orders" fill="#e78a53" radius={[6, 6, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
