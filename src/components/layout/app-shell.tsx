import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { CircleHelp } from "lucide-react";
import { AppSidebar, BrandLockup } from "@/components/layout/app-sidebar";
import { AppHeader } from "@/components/layout/app-header";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

interface AppShellProps {
  title: string;
  eyebrow?: string;
  children: ReactNode;
}

export function AppShell({ title, eyebrow, children }: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-background text-foreground antialiased">
      {/* Desktop sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-border bg-card transition-[width] duration-200 lg:flex ${
          collapsed ? "w-[76px]" : "w-[264px]"
        }`}
      >
        <div
          className={`flex h-16 items-center border-b border-border px-4 ${
            collapsed ? "justify-center" : "px-5"
          }`}
        >
          <BrandLockup collapsed={collapsed} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <AppSidebar collapsed={collapsed} />
        </div>
      </aside>

      {/* Mobile drawer */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-[min(84vw,300px)] p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>EDXSO workspace navigation</SheetTitle>
            <SheetDescription>Choose a workspace page.</SheetDescription>
          </SheetHeader>
          <div className="flex h-16 items-center border-b border-border px-5">
            <BrandLockup />
          </div>
          <div className="h-[calc(100vh-4rem)] overflow-y-auto">
            <AppSidebar onNavigate={() => setMobileOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      {/* Main content wrapper */}
      <div
        className={`min-h-screen min-w-0 transition-[margin] duration-200 ${
          collapsed ? "lg:ml-[76px]" : "lg:ml-[264px]"
        }`}
      >
        <AppHeader
          title={title}
          eyebrow={eyebrow}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((val) => !val)}
          onOpenMobile={() => setMobileOpen(true)}
        />

        <main className="mx-auto w-full max-w-[1580px] p-4 sm:p-6 lg:p-8">
          {children}

          <footer className="mt-12 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-foreground">EDXSO</span>
              <span>·</span>
              <span>School Influencer Intelligence Platform</span>
            </div>
            <div className="flex items-center gap-4">
              <Link to="/sources" className="hover:text-foreground">
                Authorised Sources
              </Link>
              <Link
                to="/settings"
                className="inline-flex items-center gap-1.5 hover:text-foreground"
              >
                <CircleHelp className="size-3.5" />
                Privacy & Data Retention
              </Link>
            </div>
          </footer>
        </main>
      </div>
    </div>
  );
}
