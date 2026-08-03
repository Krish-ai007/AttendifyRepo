import { useEffect, useState, useMemo } from "react";
import Shell from "@/components/Shell";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, XCircle, TrendingUp, CalendarDays } from "lucide-react";

const ring = (percent) => {
  const r = 30, c = 2 * Math.PI * r;
  const off = c - (percent / 100) * c;
  return { r, c, off };
};

export default function StudentDashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);

  useEffect(() => {
    api.get("/attendance/mine").then((r) => setData(r.data)).catch(() => {});
  }, []);

  const overallPct = useMemo(() => {
    if (!data?.summary?.length) return 0;
    const t = data.summary.reduce((a, s) => a + s.total, 0);
    const p = data.summary.reduce((a, s) => a + s.present, 0);
    return t ? Math.round((p / t) * 1000) / 10 : 0;
  }, [data]);

  return (
    <Shell role="student" title={`Hi, ${user?.name?.split(" ")[0] || "Student"}`} subtitle="Track your subject-wise attendance.">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Overall ring */}
        <Card className="card-elev p-8 flex items-center gap-6">
          <div className="relative w-24 h-24">
            <svg viewBox="0 0 80 80" className="w-24 h-24 -rotate-90">
              <circle cx="40" cy="40" r={ring(overallPct).r} strokeWidth="8" stroke="hsl(var(--muted))" fill="none" />
              <circle
                cx="40" cy="40" r={ring(overallPct).r} strokeWidth="8"
                stroke="hsl(var(--primary))" strokeLinecap="round" fill="none"
                strokeDasharray={ring(overallPct).c} strokeDashoffset={ring(overallPct).off}
                style={{ transition: "stroke-dashoffset 0.6s ease" }}
              />
            </svg>
            <div className="absolute inset-0 grid place-items-center font-display text-xl font-bold">{overallPct}%</div>
          </div>
          <div>
            <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground">Overall attendance</div>
            <div className="font-display text-2xl font-medium mt-1">{data?.records?.filter((r) => r.present).length || 0} / {data?.records?.length || 0}</div>
            <div className="text-xs text-muted-foreground mt-1">Lifetime, across all subjects</div>
          </div>
        </Card>

        <Card className="card-elev p-6 lg:col-span-2">
          <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4 flex items-center gap-2"><TrendingUp className="w-4 h-4" /> Subject-wise</div>
          {(!data?.summary || data.summary.length === 0) && <div className="text-sm text-muted-foreground">No sessions yet. Once faculty locks a session it will appear here.</div>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(data?.summary || []).map((s) => (
              <div key={s.subject_id} className="p-4 border border-border/70 rounded-md" data-testid={`subject-${s.subject_code}`}>
                <div className="flex justify-between items-center">
                  <div>
                    <div className="font-display font-medium">{s.subject_name}</div>
                    <div className="text-xs font-mono text-muted-foreground">{s.subject_code}</div>
                  </div>
                  <div className={`font-display text-2xl font-bold ${s.percent >= 75 ? "text-emerald-600" : s.percent >= 50 ? "text-amber-600" : "text-red-600"}`}>
                    {s.percent}%
                  </div>
                </div>
                <div className="h-1.5 mt-3 rounded-full bg-muted overflow-hidden">
                  <div
                    className={`h-full ${s.percent >= 75 ? "bg-emerald-500" : s.percent >= 50 ? "bg-amber-500" : "bg-red-500"}`}
                    style={{ width: `${s.percent}%` }}
                  />
                </div>
                <div className="text-xs text-muted-foreground mt-2 font-mono">{s.present} / {s.total} sessions</div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card className="card-elev p-6 mt-6">
        <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground mb-4 flex items-center gap-2"><CalendarDays className="w-4 h-4" /> Session history</div>
        <div className="divide-y divide-border/70">
          {(!data?.records || data.records.length === 0) && <div className="text-sm text-muted-foreground py-6">Nothing yet.</div>}
          {data?.records?.map((r) => (
            <div key={r.session_id} className="flex items-center justify-between py-3 -mx-3 px-3 hover:bg-muted/50 rounded-md" data-testid={`record-${r.session_id.slice(0,6)}`}>
              <div>
                <div className="font-display font-medium">{r.subject_name} <span className="text-xs font-mono text-muted-foreground">· {r.subject_code}</span></div>
                <div className="text-xs text-muted-foreground font-mono">{r.date}</div>
              </div>
              {r.present ? (
                <Badge className="rounded-full bg-emerald-500 text-white font-normal"><CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Present</Badge>
              ) : (
                <Badge variant="outline" className="rounded-full text-red-600 border-red-300 font-normal"><XCircle className="w-3.5 h-3.5 mr-1" /> Absent</Badge>
              )}
            </div>
          ))}
        </div>
      </Card>
    </Shell>
  );
}
