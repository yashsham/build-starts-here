interface RelevanceScoreProps {
  score: number | null;
  size?: "sm" | "md" | "lg";
  showLabel?: boolean;
}

export function getScoreTier(score: number | null): "high" | "medium" | "low" | "none" {
  if (score === null || score === undefined) return "none";
  if (score >= 75) return "high";
  if (score >= 50) return "medium";
  return "low";
}

export function RelevanceScore({ score, size = "md", showLabel = false }: RelevanceScoreProps) {
  if (score === null || score === undefined) {
    return <span className="text-xs text-muted-foreground">Not available</span>;
  }

  const tier = getScoreTier(score);

  const style =
    tier === "high"
      ? "border-success/40 bg-success/10 text-success"
      : tier === "medium"
        ? "border-warning/40 bg-warning/15 text-warning-foreground"
        : "border-border bg-muted/60 text-muted-foreground";

  const sizeClasses =
    size === "lg"
      ? "size-11 text-base font-bold"
      : size === "sm"
        ? "size-7 text-xs font-semibold"
        : "size-8 text-xs font-bold";

  return (
    <div className="inline-flex items-center gap-2">
      <span className={`grid place-items-center rounded-full border ${sizeClasses} ${style}`}>
        {score}
      </span>
      {showLabel ? (
        <span className="text-xs font-semibold capitalize text-foreground">{tier} relevance</span>
      ) : null}
    </div>
  );
}
