import { WORKFLOW_STAGES, type DiscoveryRun } from "@/lib/discovery-model";
import { WorkflowStageItem } from "@/components/discovery/workflow-stage";

interface WorkflowStepperProps {
  run: DiscoveryRun | null;
  className?: string;
}

export function WorkflowStepper({ run, className = "" }: WorkflowStepperProps) {
  return (
    <div
      className={`overflow-x-auto rounded-xl border border-border bg-card p-4 sm:p-5 ${className}`}
    >
      <div className="flex flex-col md:flex-row md:items-start md:justify-between">
        {WORKFLOW_STAGES.map((label, index) => {
          const stageDetail = run?.stages?.[index];
          return (
            <WorkflowStageItem
              key={label}
              index={index}
              label={label}
              status={stageDetail?.status}
              detail={stageDetail?.detail}
              isLast={index === WORKFLOW_STAGES.length - 1}
            />
          );
        })}
      </div>
    </div>
  );
}
