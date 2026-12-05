import { createFileRoute } from "@tanstack/react-router";

import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { AppShell } from "@/components/layout/app-shell";
import { PublicRoute } from "@/components/auth/protected-route";

export const Route = createFileRoute("/forgot-password")({
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  return (
    <PublicRoute>
      <AppShell title="Reset Password" eyebrow="Authentication">
        <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-4 py-12">
          <ForgotPasswordForm />
        </div>
      </AppShell>
    </PublicRoute>
  );
}
