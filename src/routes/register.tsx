import { createFileRoute } from "@tanstack/react-router";

import { RegisterForm } from "@/components/auth/register-form";
import { AppShell } from "@/components/layout/app-shell";
import { PublicRoute } from "@/components/auth/protected-route";

export const Route = createFileRoute("/register")({
  component: RegisterPage,
});

function RegisterPage() {
  return (
    <PublicRoute>
      <AppShell title="Create Account" eyebrow="Authentication">
        <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-4 py-12">
          <RegisterForm />
        </div>
      </AppShell>
    </PublicRoute>
  );
}
