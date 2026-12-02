import { Link, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  BookOpen,
  Clock3,
  Database,
  Download,
  Layers3,
  Plus,
  Settings2,
  Target,
  type LucideIcon,
  User,
} from "lucide-react";
import logoAsset from "@/assets/edxso-logo.png.asset.json";
import { useAuth } from "@/lib/auth";

export interface NavItem {
  title: string;
  to: string;
  icon: LucideIcon;
  group: "Workspace" | "Data" | "Account";
  requiresAuth?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { title: "Overview", to: "/", icon: Activity, group: "Workspace" },
  { title: "New discovery", to: "/discovery", icon: Plus, group: "Workspace" },
  { title: "Discovery results", to: "/results", icon: Layers3, group: "Workspace" },
  { title: "Ranked profiles", to: "/ranked", icon: Target, group: "Workspace" },
  { title: "Post library", to: "/posts", icon: BookOpen, group: "Data" },
  { title: "Search history", to: "/history", icon: Clock3, group: "Data" },
  { title: "Data sources", to: "/sources", icon: Database, group: "Data" },
  { title: "Export centre", to: "/exports", icon: Download, group: "Data" },
  { title: "Settings", to: "/settings", icon: Settings2, group: "Account" },
];

export function BrandLockup({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <Link
      to="/"
      className={`flex items-center gap-3 transition-opacity hover:opacity-90 ${collapsed ? "justify-center" : ""}`}
    >
      <img src={logoAsset.url} alt="EDXSO" className="h-auto w-[84px] shrink-0 object-contain" />
      {!collapsed ? (
        <div className="min-w-0 border-l border-border pl-3">
          <p className="font-display text-sm font-semibold tracking-tight text-foreground">
            Influencer Intel
          </p>
          <p className="text-[11px] text-muted-foreground">School Ecosystem Discovery</p>
        </div>
      ) : null}
    </Link>
  );
}

export function AppSidebar({
  collapsed,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const groups = ["Workspace", "Data", "Account"] as const;
  const { user } = useAuth();

  return (
    <div className="flex h-full flex-col justify-between">
      <nav aria-label="Main navigation" className="flex flex-col gap-6 px-3 py-5">
        {groups.map((group) => {
          const items = NAV_ITEMS.filter((item) => item.group === group);
          // Filter out auth-required items if not authenticated
          const visibleItems = items.filter((item) => !item.requiresAuth || user);
          if (visibleItems.length === 0) return null;
          return (
            <div key={group}>
              {!collapsed ? (
                <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80">
                  {group}
                </p>
              ) : null}
              <div className="space-y-1">
                {visibleItems.map((item) => {
                  const active = pathname === item.to;
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={onNavigate}
                      title={collapsed ? item.title : undefined}
                      aria-current={active ? "page" : undefined}
                      className={`flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                        active
                          ? "bg-primary/10 text-primary font-semibold"
                          : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                      } ${collapsed ? "justify-center px-2" : ""}`}
                    >
                      <Icon className="size-[18px] shrink-0" aria-hidden="true" />
                      {!collapsed ? (
                        <span className="truncate">{item.title}</span>
                      ) : (
                        <span className="sr-only">{item.title}</span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className={`border-t border-border p-3 ${collapsed ? "px-2" : ""}`}>
        {user ? (
          <div className="flex items-center gap-2.5 rounded-lg bg-muted/50 p-2.5">
            <div className="grid size-8 place-items-center rounded-full bg-primary/10">
              <User className="size-4 text-primary" />
            </div>
            {!collapsed ? (
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground truncate">{user.email ?? "User"}</p>
                <p className="truncate text-[10px] text-muted-foreground">{user.workspaceId}</p>
              </div>
            ) : null}
          </div>
        ) : (
          <div
            className={`flex items-center gap-2.5 rounded-lg bg-muted/50 p-2.5 ${
              collapsed ? "justify-center p-2" : ""
            }`}
          >
            <span className="size-2 shrink-0 rounded-full bg-emerald-500" />
            {!collapsed ? (
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground">Local Session Store</p>
                <p className="truncate text-[10px] text-muted-foreground">Browser Memory Active</p>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
