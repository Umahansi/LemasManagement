import { useEffect, useRef, useState } from 'react';
import { animate } from 'framer-motion';

/**
 * Animates a stat-card number counting up from its previous value to the
 * next one whenever `value` changes (including the initial 0 -> value on
 * mount) - rounds every frame so it never flashes a fractional number.
 *
 * `displayedRef` tracks the actually-reached value from inside `onUpdate`,
 * not a value pre-set to the target - in StrictMode's dev-only double effect
 * (mount -> cleanup -> mount), the first run's animation gets stopped before
 * it paints a frame, so the replay run has to resume from what was really
 * shown (0), not from a "previous" ref that had already jumped to the
 * target - otherwise that replay becomes a zero-distance animation that
 * never calls `onUpdate` at all, leaving the number stuck at 0.
 */
export function useCountUp(value: number, durationSeconds = 1.1): number {
    const [display, setDisplay] = useState(0);
    const displayedRef = useRef(0);

    useEffect(() => {
        const controls = animate(displayedRef.current, value, {
            duration: durationSeconds,
            ease: 'easeOut',
            onUpdate: (latest) => {
                displayedRef.current = latest;
                setDisplay(Math.round(latest));
            },
        });
        return () => controls.stop();
    }, [value, durationSeconds]);

    return display;
}
