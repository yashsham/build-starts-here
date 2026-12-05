import { createFileRoute } from "@tanstack/react-router";

import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { AppShell } from "@/components/layout/app-shell";
import { PublicRoute } from "@/components/auth/protected-route";

export const Route = createFileRoute("/reset-password")({
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  return (
    <PublicRoute>
      <AppShell title="Set New Password" eyebrow="Authentication">
        <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-4 py-12">
          <ResetPasswordForm />
        </div>
      </AppShell>
    </PublicRoute>
  );
}
