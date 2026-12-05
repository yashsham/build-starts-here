import { Link, useNavigate } from "@tanstack/react-router";
import {
  Bell,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  Sparkles,
  User,
  ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/lib/auth";

interface AppHeaderProps {
  title: string;
  eyebrow?: string | undefined;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onOpenMobile: () => void;
}

export function AppHeader({
  title,
  eyebrow,
  collapsed,
  onToggleCollapse,
  onOpenMobile,
}: AppHeaderProps) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();

  const handleSignOut = async () => {
    await signOut();
    navigate({ to: "/login" });
  };

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border bg-background/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <Button
          className="lg:hidden"
          variant="ghost"
          size="icon"
          aria-label="Open navigation menu"
          onClick={onOpenMobile}
        >
          <Menu className="size-5" />
        </Button>
        <Button
          className="hidden lg:inline-flex"
          variant="ghost"
          size="icon"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          onClick={onToggleCollapse}
        >
          {collapsed ? <PanelLeftOpen className="size-5" /> : <PanelLeftClose className="size-5" />}
        </Button>

        <div className="min-w-0">
          {eyebrow ? (
            <p className="truncate text-xs text-muted-foreground">
              <span className="hidden sm:inline">EDXSO / </span>
              {eyebrow}
            </p>
          ) : null}
          <p className="truncate font-display text-sm font-semibold text-foreground">{title}</p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <Link
          to="/sources"
          className="hidden items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted sm:flex"
        >
          <span className="size-2 rounded-full bg-warning" />
          <span>Provider: Demo / Upload Mode</span>
        </Link>

        <Link
          to="/discovery"
          className="hidden items-center gap-1.5 rounded-lg bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/20 sm:flex"
        >
          <Sparkles className="size-3.5" />
          <span>Start Discovery</span>
        </Link>

        <Link
          to="/settings"
          aria-label="Settings and privacy notifications"
          className="grid size-9 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Bell className="size-4" />
        </Link>

        {user ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="relative h-9 w-9 rounded-full">
                <div className="grid size-8 place-items-center rounded-full bg-primary/10">
                  <User className="size-4 text-primary" />
                </div>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56" align="end" forceMount>
              <div className="p-2 border-b">
                <p className="text-sm font-medium truncate">{user.email ?? "User"}</p>
                <p className="text-xs text-muted-foreground truncate">{user.workspaceId}</p>
              </div>
              <DropdownMenuItem onClick={() => navigate({ to: "/settings" })}>
                <ShieldCheck className="size-4 mr-2" />
                Settings
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={handleSignOut}
                className="text-destructive focus:text-destructive"
              >
                <LogOut className="size-4 mr-2" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <div className="flex items-center gap-2 border-l border-border pl-3">
            <span className="grid size-8 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
              ED
            </span>
            <span className="hidden text-xs font-medium text-foreground sm:inline">Workspace</span>
          </div>
        )}
      </div>
    </header>
  );
}
