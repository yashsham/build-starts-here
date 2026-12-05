/**
 * Email Verification Page — Prompt 13.
 *
 * Shown after registration, prompts user to check their email.
 */

import { Link, useNavigate } from "@tanstack/react-router";
import { Mail, Loader2, CheckCircle, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/lib/supabase-client";
import { useEffect, useState } from "react";

export function EmailVerificationPage() {
  const navigate = useNavigate();
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Check for email verification token in URL
  useEffect(() => {
    const hash = window.location.hash.substring(1);
    const params = new URLSearchParams(hash);
    const type = params.get("type");
    const accessToken = params.get("access_token");
    const refreshToken = params.get("refresh_token");

    if (type === "signup" && accessToken && refreshToken) {
      // The Supabase client will automatically establish the session
      // We just need to wait for the auth state change
      setVerifying(true);

      // Give Supabase a moment to process the tokens
      setTimeout(() => {
        supabase.auth
          .getSession()
          .then(({ data: { session } }) => {
            if (session) {
              setVerified(true);
            } else {
              setError("Email verification failed. Please try signing in.");
            }
            setVerifying(false);
          })
          .catch((err) => {
            setError(
              err instanceof Error
                ? err.message
                : "Email verification is unavailable because Supabase is not configured.",
            );
            setVerifying(false);
          });
      }, 1000);
    }
  }, []);

  if (verifying) {
    return (
      <Card className="w-full max-w-md mx-auto">
        <CardHeader className="text-center">
          <CardTitle className="text-2xl font-display">Verifying your email</CardTitle>
          <CardDescription>Please wait while we confirm your email address</CardDescription>
        </CardHeader>
        <CardContent className="text-center py-8">
          <Loader2 className="size-8 mx-auto animate-spin text-primary" />
          <p className="mt-4 text-muted-foreground">This should only take a moment...</p>
        </CardContent>
      </Card>
    );
  }

  if (verified) {
    return (
      <Card className="w-full max-w-md mx-auto">
        <CardHeader className="text-center">
          <div className="mx-auto size-16 rounded-full bg-green-100 flex items-center justify-center mb-4">
            <CheckCircle className="size-8 text-green-600" />
          </div>
          <CardTitle className="text-2xl font-display">Email verified!</CardTitle>
          <CardDescription>Your account is ready to use</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-center text-muted-foreground">
            You can now sign in and start discovering school influencers.
          </p>
          <Button onClick={() => navigate({ to: "/login" })} className="w-full">
            Sign In
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full max-w-md mx-auto">
      <CardHeader className="text-center">
        <div className="mx-auto size-16 rounded-full bg-blue-100 flex items-center justify-center mb-4">
          <Mail className="size-8 text-blue-600" />
        </div>
        <CardTitle className="text-2xl font-display">Check your email</CardTitle>
        <CardDescription>We've sent a verification link to your email address</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="text-center text-muted-foreground">
          <p>Click the link in the email to verify your account.</p>
          <p className="text-sm mt-2">The link expires in 24 hours.</p>
        </div>
        {error && (
          <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 p-3 rounded-lg">
            <AlertCircle className="size-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}
        <div className="space-y-2">
          <Button onClick={() => navigate({ to: "/login" })} variant="outline" className="w-full">
            I've already verified - Sign In
          </Button>
          <Button onClick={() => navigate({ to: "/register" })} variant="ghost" className="w-full">
            Resend verification email
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
