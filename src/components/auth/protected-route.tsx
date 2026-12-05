/**
 * Protected Route Wrapper — Prompt 13.
 *
 * Wraps routes that require authentication.
 * Redirects to login if not authenticated.
 */

import { useEffect, type ReactNode } from "react";
import { Outlet, Navigate, useLocation } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth";

export function ProtectedRoute({ children }: { children?: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="size-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!user) {
    // Store the intended destination for post-login redirect
    return <Navigate to="/login" search={{ redirect: location.pathname }} replace />;
  }

  // Used both as a layout route (children absent -> render the outlet) and as a
  // wrapper around a single page.
  return <>{children ?? <Outlet />}</>;
}

export function PublicRoute({ children }: { children?: ReactNode }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="size-8 animate-spin text-primary" />
      </div>
    );
  }

  if (user) {
    return <Navigate to="/" replace />;
  }

  return <>{children ?? <Outlet />}</>;
}
