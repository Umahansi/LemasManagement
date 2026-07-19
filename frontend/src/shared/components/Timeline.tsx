import { Check } from 'lucide-react';

export type TimelineStepState = 'completed' | 'current' | 'upcoming';

export type TimelineStep = {
    label: string;
    subLabel?: string;
    state: TimelineStepState;
};

function Timeline({ steps }: { steps: TimelineStep[] }) {
    return (
        <div className="flex w-full">
            {steps.map((step, index) => {
                const isFirst = index === 0;
                const isLast = index === steps.length - 1;
                const leftLineColor = !isFirst && steps[index - 1].state === 'completed' ? 'bg-chart-1' : 'bg-border';
                const rightLineColor = step.state === 'completed' ? 'bg-chart-1' : 'bg-border';

                return (
                    <div key={step.label} className="flex flex-1 flex-col items-center">
                        <div className="flex w-full items-center">
                            <div className={['h-0.5 flex-1', isFirst ? 'bg-transparent' : leftLineColor].join(' ')} />
                            <div
                                className={[
                                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors',
                                    step.state === 'completed'
                                        ? 'border-chart-1 bg-chart-1 text-white'
                                        : step.state === 'current'
                                            ? 'border-chart-1 bg-card ring-2 ring-accent'
                                            : 'border-border bg-card',
                                ].join(' ')}
                            >
                                {step.state === 'completed' ? (
                                    <Check className="h-3 w-3" />
                                ) : step.state === 'current' ? (
                                    <span className="h-1.5 w-1.5 rounded-full bg-chart-1" />
                                ) : null}
                            </div>
                            <div className={['h-0.5 flex-1', isLast ? 'bg-transparent' : rightLineColor].join(' ')} />
                        </div>

                        <div className="mt-1.5 px-1 text-center">
                            <p
                                className={[
                                    'text-xs font-medium',
                                    step.state === 'upcoming' ? 'text-muted-foreground' : 'text-foreground',
                                ].join(' ')}
                            >
                                {step.label}
                            </p>
                            {step.subLabel && (
                                <p className="mt-0.5 text-[11px] text-muted-foreground">{step.subLabel}</p>
                            )}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

export default Timeline;
