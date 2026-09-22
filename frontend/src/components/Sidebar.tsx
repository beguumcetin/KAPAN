import { useState } from "react";
import { NavLink } from "react-router-dom";
import {
  LayoutDashboard, Activity, Network, AlertTriangle,
  BarChart3, ChevronLeft, ChevronRight, Code2, Play, BookOpen, ShieldBan,
} from "lucide-react";
import { cn } from "@/lib/utils";
import DemoModal from "./DemoModal";
import logoUrl from "@/assets/logo.svg";

const NAV = [
  { to: "/dashboard",  icon: LayoutDashboard, label: "Dashboard"        },
  { to: "/live",       icon: Activity,         label: "Canlı İzleme"    },
  { to: "/graph",      icon: Network,          label: "Network Grafiği" },
  { to: "/alerts",     icon: AlertTriangle,    label: "Alert Yönetimi"  },
  { to: "/analytics",  icon: BarChart3,        label: "Analitik"        },
  { to: "/watchlist",  icon: ShieldBan,        label: "İzleme Listesi"  },
  { to: "/kpn-guide",  icon: BookOpen,         label: "KPN Kod Rehberi" },
  { to: "/api-docs",   icon: Code2,            label: "API Docs"        },
];

export default function Sidebar() {
  const [collapsed, setCollapsed] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);

  return (
    <>
      <aside
        className={cn(
          "flex flex-col h-screen bg-slate-950 border-r border-slate-800 transition-all duration-300 shrink-0",
          collapsed ? "w-16" : "w-56"
        )}
      >
        {/* Logo */}
        <div className="flex items-center gap-3 px-4 py-5 border-b border-slate-800">
          <img
            src={logoUrl}
            alt="KAPAN"
            className="shrink-0 w-9 h-9 rounded-lg object-contain"
          />
          {!collapsed && (
            <div>
              <p className="text-sm font-bold text-slate-100 leading-none">KAPAN</p>
              <p className="text-[10px] text-slate-500 mt-0.5">AML Platform</p>
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-2 py-4 space-y-1 overflow-y-auto">
          {NAV.map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150 group",
                  isActive
                    ? "bg-brand/15 text-brand border border-brand/25"
                    : "text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon size={18} className={cn("shrink-0", isActive ? "text-brand" : "text-slate-500 group-hover:text-slate-300")} />
                  {!collapsed && <span>{label}</span>}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        {/* Demo button */}
        <div className="px-2 pb-2">
          <button
            onClick={() => setDemoOpen(true)}
            className={cn(
              "w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition-all",
              "bg-brand/10 border border-brand/30 text-brand hover:bg-brand/20",
            )}
            title="Demo Senaryosu Başlat"
          >
            <Play size={16} className="shrink-0" />
            {!collapsed && "Demo Başlat"}
          </button>
        </div>

        {/* Collapse toggle */}
        <button
          onClick={() => setCollapsed((v) => !v)}
          className="flex items-center justify-center h-10 border-t border-slate-800 text-slate-500 hover:text-slate-300 hover:bg-slate-800 transition-colors"
        >
          {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
      </aside>

      {demoOpen && <DemoModal onClose={() => setDemoOpen(false)} />}
    </>
  );
}
