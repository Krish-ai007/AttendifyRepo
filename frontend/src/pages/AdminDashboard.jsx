import { useEffect, useState, useCallback } from "react";
import { motion } from "framer-motion";
import { Building2, Users, GraduationCap, BookOpen, Camera, CalendarCheck, ScanLine, TrendingUp } from "lucide-react";
import Shell from "@/components/Shell";
import { api } from "@/lib/api";

const Stat = ({ label, value, Icon, testid }) => (
  <motion.div
    initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
    className="card-elev p-6"
    data-testid={testid}
  >
    <div className="flex items-center justify-between">
      <div className="text-xs uppercase tracking-[0.16em] text-muted-foreground">{label}</div>
      <Icon className="w-4 h-4 text-primary" />
    </div>
    <div className="font-display text-3xl font-bold mt-3 tracking-tight">{value ?? "—"}</div>
  </motion.div>
);

export default function AdminDashboard() {
  const [stats, setStats] = useState(null);

  useEffect(() => {
    api.get("/admin/stats").then((r) => setStats(r.data)).catch(() => {});
  }, []);

  return (
    <Shell role="admin" title="Overview" subtitle="Everything happening across your institute today.">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Stat label="Departments" value={stats?.departments} Icon={Building2} testid="stat-departments" />
        <Stat label="Divisions" value={stats?.divisions} Icon={Users} testid="stat-divisions" />
        <Stat label="Subjects" value={stats?.subjects} Icon={BookOpen} testid="stat-subjects" />
        <Stat label="Faculty" value={stats?.faculty} Icon={GraduationCap} testid="stat-faculty" />
        <Stat label="Students" value={stats?.students} Icon={Users} testid="stat-students" />
        <Stat label="Cameras" value={stats?.cameras} Icon={Camera} testid="stat-cameras" />
        <Stat label="Sessions today" value={stats?.sessions_today} Icon={ScanLine} testid="stat-sessions-today" />
        <Stat label="Locked today" value={stats?.sessions_locked_today} Icon={CalendarCheck} testid="stat-locked-today" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-10">
        <div className="card-elev p-8 lg:col-span-2">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-muted-foreground mb-4">
            <TrendingUp className="w-3.5 h-3.5" /> How Attendify works
          </div>
          <ol className="space-y-4 text-sm leading-relaxed">
            <li className="flex gap-3"><span className="font-mono text-primary">01</span>
              Admin enrols each student — capture 3–5 face shots. Attendify stores 128-D embeddings in MongoDB
              and originals on disk.
            </li>
            <li className="flex gap-3"><span className="font-mono text-primary">02</span>
              Register CCTV cameras (RTSP URLs) against each division and set the timetable.
            </li>
            <li className="flex gap-3"><span className="font-mono text-primary">03</span>
              Faculty picks their class → division → camera and starts a session. A snapshot is scanned against
              enrolled embeddings; matches appear instantly.
            </li>
            <li className="flex gap-3"><span className="font-mono text-primary">04</span>
              Faculty verifies, corrects and locks. Students see it in their dashboard.
            </li>
          </ol>
        </div>
        <div className="card-elev p-8">
          <div className="text-xs uppercase tracking-[0.2em] text-muted-foreground mb-2">Quick tips</div>
          <ul className="text-sm text-muted-foreground space-y-2 mt-3">
            <li>• Add at least one department, division and subject before enrolment.</li>
            <li>• Enrolment needs a clear, front-facing face per capture.</li>
            <li>• For best RTSP scanning, use 720p+ streams and steady exposure.</li>
          </ul>
        </div>
      </div>
    </Shell>
  );
}
