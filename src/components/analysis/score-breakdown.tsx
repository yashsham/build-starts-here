import { RelevanceScore } from "@/components/analysis/relevance-score";

interface ScoreBreakdownProps {
  score: number | null;
  indicatorsCount: number;
  postCount: number;
}

export function ScoreBreakdown({ score, indicatorsCount, postCount }: ScoreBreakdownProps) {
  return (
    <div className="flex items-center gap-3">
      <RelevanceScore score={score} size="md" />
      <div className="text-[11px] leading-tight text-muted-foreground">
        <p className="font-semibold text-foreground">
          {score !== null ? `${score}/100 Influence` : "Unrated"}
        </p>
        <p>
          {indicatorsCount} indicator{indicatorsCount === 1 ? "" : "s"} · {postCount} post link
          {postCount === 1 ? "" : "s"}
        </p>
      </div>
    </div>
  );
}
