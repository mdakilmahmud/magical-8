import { useEffect, useState, type ReactNode } from "react";

/** Re-renders a few times a second while a countdown is showing. */
export function useNow(active: boolean, clockOffset: number): number {
  const [now, setNow] = useState(() => Date.now() + clockOffset);

  useEffect(() => {
    if (!active) return;
    const update = () => setNow(Date.now() + clockOffset);
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [active, clockOffset]);

  return now;
}

export function secondsLeft(deadline: number | undefined, now: number): number | null {
  if (deadline === undefined) return null;
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

interface RingProps {
  /** Server time when the turn runs out. Undefined shows a plain ring. */
  deadline?: number;
  /** Full length of the turn in seconds. */
  seconds?: number;
  now: number;
  active: boolean;
  children: ReactNode;
}

/** A ring around an avatar that drains as the turn timer runs down. */
export function TimerRing({ deadline, seconds, now, active, children }: RingProps) {
  const radius = 22;
  const length = 2 * Math.PI * radius;
  const timed = active && deadline !== undefined && seconds !== undefined && seconds > 0;
  const fraction = timed ? Math.min(1, Math.max(0, (deadline - now) / (seconds * 1000))) : 1;
  const left = timed ? secondsLeft(deadline, now) : null;
  const urgent = left !== null && left <= 10;

  return (
    <span className={`timer-ring ${active ? "is-active" : ""} ${urgent ? "is-urgent" : ""}`}>
      <svg viewBox="0 0 50 50" aria-hidden="true">
        <circle className="timer-track" cx="25" cy="25" r={radius} />
        {active ? (
          <circle
            className="timer-fill"
            cx="25"
            cy="25"
            r={radius}
            strokeDasharray={length}
            strokeDashoffset={length * (1 - fraction)}
          />
        ) : null}
      </svg>
      {children}
      {left !== null ? <span className="timer-seconds" aria-hidden="true">{left}</span> : null}
    </span>
  );
}

export function Avatar({ name, index }: { name: string; index: number }) {
  return (
    <span className={`player-avatar avatar-${((index % 8) + 8) % 8}`} aria-hidden="true">
      {name.charAt(0).toUpperCase() || "?"}
    </span>
  );
}
