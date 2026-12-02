/**
 * Authentication Routes — Prompt 13.
 *
 * Login, registration, password reset, and email verification routes.
 */

import { createFileRoute } from "@tanstack/react-router";
import { LoginForm } from "@/components/auth/login-form";
import { RegisterForm } from "@/components/auth/register-form";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { EmailVerificationPage } from "@/components/auth/email-verification";
import { AppShell } from "@/components/layout/app-shell";
import { PublicRoute } from "@/components/auth/protected-route";

export const LoginRoute = createFileRoute("/login")({
  component: LoginPage,
});

function LoginPage() {
  return (
    <PublicRoute>
      <AppShell title="Sign In" eyebrow="Authentication">
        <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-4 py-12">
          <LoginForm />
        </div>
      </PublicRoute>
    );
  );
}

export const RegisterRoute = createFileRoute("/register")({
  component: RegisterPage,
});

function RegisterPage() {
  return (
    <PublicRoute>
      <AppShell title="Create Account" eyebrow="Authentication">
        <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-4 py-12">
          <RegisterForm />
        </div>
      </PublicRoute>
    );
  );
}

export const ForgotPasswordRoute = createFileRoute("/forgot-password")({
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  return (
    <PublicRoute>
      <AppShell title="Reset Password" eyebrow="Authentication">
        <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-4 py-12">
          <ForgotPasswordForm />
        </div>
      </PublicRoute>
    );
  );
}

export const ResetPasswordRoute = createFileRoute("/reset-password")({
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  return (
    <PublicRoute>
      <AppShell title="Set New Password" eyebrow="Authentication">
        <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-4 py-12">
          <ResetPasswordForm />
        </div>
      </PublicRoute>
    );
  );
}

export const EmailVerificationRoute = createFileRoute("/email-verification")({
  component: EmailVerificationPage,
});

function EmailVerificationPage() {
  return (
    <PublicRoute>
      <AppShell title="Verify Email" eyebrow="Authentication">
        <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-4 py-12">
          <EmailVerificationPage />
        </div>
      </PublicRoute>
    );
  );
}