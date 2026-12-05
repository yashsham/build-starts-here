import { createFileRoute } from "@tanstack/react-router";

import { EmailVerificationPage } from "@/components/auth/email-verification";
import { AppShell } from "@/components/layout/app-shell";
import { PublicRoute } from "@/components/auth/protected-route";

export const Route = createFileRoute("/email-verification")({
  component: VerifyEmailPage,
});

function VerifyEmailPage() {
  return (
    <PublicRoute>
      <AppShell title="Verify Email" eyebrow="Authentication">
        <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-4 py-12">
          <EmailVerificationPage />
        </div>
      </AppShell>
    </PublicRoute>
  );
}
