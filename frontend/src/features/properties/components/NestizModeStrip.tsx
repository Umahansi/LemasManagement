import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import type { NestizStatus } from '../services/nestizService'

/**
 * Whether the key in use is the test key or the live one, plus the queue and
 * the checklist, in one line.
 *
 * Loud on purpose, and on every page that can change what the platforms see:
 * the same buttons either poke a sandbox or change what real guests can book.
 */
export default function NestizModeStrip({ status }: { status: NestizStatus }) {
    const modeIsLive = status.currentMode === 'live'
    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold uppercase tracking-wide ${
                modeIsLive
                    ? 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300'
                    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
            }`}>
                {status.currentMode ?? 'unknown'} mode
            </span>
            {modeIsLive && (
                <span className="text-xs text-red-600 dark:text-red-400">Changes here reach real platforms.</span>
            )}
            <span className="text-xs text-muted-foreground">
                Queue: {status.outbox.pending} pending
                {status.outbox.failed > 0 && (
                    <span className="text-red-600 dark:text-red-400"> &middot; {status.outbox.failed} failed</span>
                )}
            </span>
            {status.checklist && (
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    {status.checklist.readyForLive
                        ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        : <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />}
                    Nestiz checklist {status.checklist.done}/{status.checklist.total}
                </span>
            )}
        </div>
    )
}
