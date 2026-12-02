import { Loader2 } from "lucide-react";

interface LoadingStateProps {
  label?: string;
  detail?: string;
}

export function LoadingState({
  label = "Processing discovery...",
  detail = "Extracting records and analyzing school-network context",
}: LoadingStateProps) {
  return (
    <div className="flex min-h-56 flex-col items-center justify-center p-8 text-center">
      <Loader2 className="mb-4 size-8 animate-spin text-primary" />
      <h3 className="font-display text-base font-semibold text-foreground">{label}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{detail}</p>
    </div>
  );
}
