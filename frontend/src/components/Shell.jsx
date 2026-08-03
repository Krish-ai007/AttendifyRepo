import { Link, useNavigate, useLocation } from "react-router-dom";
import { LogOut, LayoutDashboard, Building2, Users, GraduationCap, BookOpen, Camera, CalendarClock, ScanFace, ChevronRight, Upload } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

const adminLinks = [
  { to: "/admin", label: "Overview", Icon: LayoutDashboard },
  { to: "/admin/departments", label: "Departments", Icon: Building2 },
  { to: "/admin/divisions", label: "Divisions", Icon: Users },
  { to: "/admin/subjects", label: "Subjects", Icon: BookOpen },
  { to: "/admin/faculty", label: "Faculty", Icon: GraduationCap },
  { to: "/admin/students", label: "Students", Icon: Users },
  { to: "/admin/bulk-import", label: "Bulk import", Icon: Upload },
  { to: "/admin/cameras", label: "Cameras", Icon: Camera },
  { to: "/admin/timetable", label: "Timetable", Icon: CalendarClock },
];

export default function Shell({ children, title, subtitle, role = "admin", actions }) {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const location = useLocation();

  const doLogout = async () => {
    await logout();
    toast.success("Signed out");
    nav("/", { replace: true });
  };

  const showSidebar = role === "admin";

  return (
    <div className="min-h-screen flex bp-grid">
      {showSidebar && (
        <aside className="hidden md:flex w-64 shrink-0 border-r border-border/60 bg-card/70 backdrop-blur-md flex-col">
          <div className="px-5 py-5 border-b border-border/60 flex items-center gap-2">
            <div className="w-8 h-8 rounded-md bg-primary text-primary-foreground grid place-items-center">
              <ScanFace className="w-4 h-4" />
            </div>
            <div>
              <div className="font-display font-bold text-sm leading-tight">Attendify</div>
              <div className="text-[9px] uppercase tracking-[0.2em] text-muted-foreground">Admin console</div>
            </div>
          </div>
          <nav className="p-3 space-y-0.5 flex-1">
            {adminLinks.map(({ to, label, Icon }) => {
              const active = location.pathname === to;
              return (
                <Link
                  key={to} to={to}
                  data-testid={`nav-${label.toLowerCase()}`}
                  className={`flex items-center justify-between text-sm px-3 py-2 rounded-md transition-colors ${
                    active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground"
                  }`}
                >
                  <span className="flex items-center gap-2"><Icon className="w-4 h-4" /> {label}</span>
                  {active && <ChevronRight className="w-3.5 h-3.5" />}
                </Link>
              );
            })}
          </nav>
          <div className="p-3 border-t border-border/60">
            <div className="text-xs text-muted-foreground px-2 pb-2 truncate">{user?.email}</div>
            <Button variant="outline" size="sm" onClick={doLogout} data-testid="logout-btn" className="w-full rounded-md">
              <LogOut className="w-3.5 h-3.5 mr-2" /> Sign out
            </Button>
          </div>
        </aside>
      )}

      <main className="flex-1 min-w-0">
        <header className="sticky top-0 z-30 bg-background/80 backdrop-blur-md border-b border-border/60">
          <div className="flex items-center justify-between px-6 md:px-8 py-4 gap-4">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">
                {role === "admin" ? "Admin" : role === "faculty" ? "Faculty" : "Student"} · Attendify
              </div>
              <h1 className="font-display text-xl md:text-2xl font-medium tracking-tight truncate">{title}</h1>
              {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
            </div>
            <div className="flex items-center gap-3">
              {actions}
              {!showSidebar && (
                <>
                  <div className="text-xs text-muted-foreground hidden sm:block">{user?.name}</div>
                  <Button variant="outline" size="sm" onClick={doLogout} data-testid="logout-btn" className="rounded-full">
                    <LogOut className="w-3.5 h-3.5 mr-1.5" /> Sign out
                  </Button>
                </>
              )}
            </div>
          </div>
        </header>
        <div className="p-6 md:p-8 fade-in-up">{children}</div>
      </main>
    </div>
  );
}
