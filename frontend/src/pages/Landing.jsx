import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { GraduationCap, ShieldCheck, ScanFace, ArrowRight, Camera, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

const roles = [
  {
    key: "student",
    title: "Student",
    subtitle: "Track your daily attendance & subject-wise percentages.",
    Icon: GraduationCap,
    accent: "from-sky-500 to-blue-600",
  },
  {
    key: "faculty",
    title: "Faculty",
    subtitle: "Scan a classroom, verify who's present, lock the record.",
    Icon: ScanFace,
    accent: "from-blue-600 to-indigo-700",
  },
  {
    key: "admin",
    title: "Admin",
    subtitle: "Manage departments, cameras, timetables and enrolment.",
    Icon: ShieldCheck,
    accent: "from-indigo-700 to-slate-900",
  },
];

export default function Landing() {
  return (
    <div className="min-h-screen bg-background bp-grid" data-testid="landing-page">
      {/* Header */}
      <header className="border-b border-border/60 bg-background/70 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-7xl mx-auto flex items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-md bg-primary text-primary-foreground grid place-items-center shadow-sm">
              <ScanFace className="w-5 h-5" />
            </div>
            <div className="leading-tight">
              <div className="font-display font-bold text-lg">Attendify</div>
              <div className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">by Pixelin</div>
            </div>
          </div>
          <Link to="/login">
            <Button data-testid="header-sign-in" className="rounded-full px-5">Sign in <ArrowRight className="w-4 h-4 ml-1" /></Button>
          </Link>
        </div>
      </header>

      {/* Hero */}
      <section className="max-w-7xl mx-auto px-6 pt-16 pb-10">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
          <div className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.24em] text-primary/80 mb-4">
            <Sparkles className="w-3.5 h-3.5" /> Face-first attendance
          </div>
          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight max-w-4xl">
            CCTV attendance, verified in seconds.<br />
            <span className="text-primary">Not minutes.</span>
          </h1>
          <p className="text-muted-foreground text-base sm:text-lg mt-5 max-w-2xl leading-relaxed">
            Attendify captures a classroom snapshot from your CCTV feed, matches every face against enrolled students,
            and hands your faculty a verified roll-call — one click to lock.
          </p>
          <div className="flex flex-wrap gap-3 mt-8">
            <Link to="/login"><Button size="lg" data-testid="hero-primary-cta" className="rounded-full px-7">Get started</Button></Link>
            <a href="#roles"><Button size="lg" variant="outline" data-testid="hero-secondary-cta" className="rounded-full px-7">See the roles</Button></a>
          </div>
        </motion.div>

        {/* Visual */}
        <motion.div
          initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.1 }}
          className="mt-14 relative rounded-xl overflow-hidden border border-border/70 shadow-sm"
        >
          <img
            src="https://images.unsplash.com/photo-1524178232363-1fb2b075b655?crop=entropy&cs=srgb&fm=jpg&q=85&w=1600"
            alt="Classroom"
            className="w-full h-[380px] object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-background/85 via-transparent" />
          <div className="scanline" />
          {/* Simulated face boxes */}
          {[
            { top: "38%", left: "22%", w: 46 },
            { top: "45%", left: "42%", w: 44 },
            { top: "42%", left: "60%", w: 48 },
            { top: "48%", left: "78%", w: 42 },
          ].map((b, i) => (
            <div key={i}
              className="absolute border-2 border-emerald-400 rounded-sm shadow-[0_0_10px_rgba(52,211,153,0.5)]"
              style={{ top: b.top, left: b.left, width: b.w, height: b.w }}>
              <div className="absolute -top-6 left-0 text-[10px] font-mono bg-emerald-500 text-white px-1.5 py-0.5 rounded-sm">
                0.9{i + 1}
              </div>
            </div>
          ))}
          <div className="absolute bottom-4 left-4 flex items-center gap-2 text-xs font-mono bg-background/80 backdrop-blur px-3 py-1.5 rounded-md border border-border/60">
            <Camera className="w-3.5 h-3.5 text-primary" /> RTSP • Room 301 • 30fps
          </div>
        </motion.div>
      </section>

      {/* Roles */}
      <section id="roles" className="max-w-7xl mx-auto px-6 pb-24">
        <div className="text-xs uppercase tracking-[0.2em] text-muted-foreground mb-3">Three doors. One truth.</div>
        <h2 className="font-display text-2xl sm:text-3xl font-medium tracking-tight mb-10">Pick your role</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {roles.map(({ key, title, subtitle, Icon, accent }, i) => (
            <motion.div
              key={key}
              initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }} transition={{ duration: 0.4, delay: i * 0.08 }}
              className="card-elev p-8 relative overflow-hidden group"
              data-testid={`role-card-${key}`}
            >
              <div className={`absolute -top-10 -right-10 w-40 h-40 rounded-full bg-gradient-to-br ${accent} opacity-10 group-hover:opacity-20 transition-opacity`} />
              <Icon className="w-8 h-8 text-primary mb-6" />
              <h3 className="font-display text-xl font-medium">{title}</h3>
              <p className="text-sm text-muted-foreground mt-2 leading-relaxed">{subtitle}</p>
              <Link to="/login" state={{ role: key }}>
                <Button variant="outline" className="mt-6 rounded-full" data-testid={`role-signin-${key}`}>
                  Sign in as {title} <ArrowRight className="w-4 h-4 ml-1" />
                </Button>
              </Link>
            </motion.div>
          ))}
        </div>
      </section>

      <footer className="border-t border-border/60 py-8">
        <div className="max-w-7xl mx-auto px-6 flex flex-col md:flex-row items-center justify-between gap-2 text-xs text-muted-foreground">
          <div>© {new Date().getFullYear()} Pixelin · Attendify</div>
          <div className="font-mono">v1.0 · face-api-128d · RTSP-ready</div>
        </div>
      </footer>
    </div>
  );
}
