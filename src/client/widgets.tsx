import { useId } from "react";
import { GOAL_STATUS_LABEL, KPI_STATUS_LABEL, MONTHS } from "../shared/constants.ts";
import { formatNumber } from "../shared/format.ts";
import type { GoalStatus, KpiStatus } from "../shared/types.ts";

export function StatusIcon({ status }: { status: string }) {
  const common = { width: 16, height: 16, viewBox: "0 0 16 16", "aria-hidden": true as const, focusable: false as const };
  if (status === "on_track") {
    return (
      <svg {...common}>
        <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M4.8 8.2 7 10.3 11.3 5.6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (status === "done") {
    return (
      <svg {...common}>
        <rect x="1.6" y="1.6" width="12.8" height="12.8" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M4.6 8.2 7 10.4 11.4 5.6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (status === "at_risk") {
    return (
      <svg {...common}>
        <path d="M8 2.2 14.2 13.4H1.8L8 2.2Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M8 6.3v3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="8" cy="11.15" r="0.8" fill="currentColor" />
      </svg>
    );
  }
  if (status === "off_track") {
    return (
      <svg {...common}>
        <path d="M8 1.5 14.4 8 8 14.5 1.6 8 8 1.5Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M6 6.1 10 10M10 6.1 6 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (status === "not_started") {
    return (
      <svg {...common}>
        <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M3.5 8h9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function StatusPill({ status, kind }: { status: string; kind: "kpi" | "goal" }) {
  const label =
    kind === "goal"
      ? GOAL_STATUS_LABEL[status as GoalStatus] ?? status
      : KPI_STATUS_LABEL[status as KpiStatus] ?? status;
  return (
    <span className={`status status-${status}`}>
      <span className="status-icon">
        <StatusIcon status={status} />
      </span>
      <span>{label}</span>
    </span>
  );
}

export function ProgressBar({ value, label }: { value: number | null; label: string }) {
  const width = value === null ? 0 : Math.min(100, Math.max(0, value));
  const shown = value === null ? "—" : `${Math.round(value)}%`;
  return (
    <div className="progress">
      <div className="progress-top">
        <span>{label}</span>
        <span className="progress-value">{shown}</span>
      </div>
      <div
        className="bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value === null ? undefined : Math.round(width)}
        aria-valuetext={value === null ? "No actuals" : `${Math.round(width)} percent`}
        aria-label={label}
      >
        <span className="bar-fill" style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

function pointsOf(actuals: readonly (number | null)[]): { index: number; value: number }[] {
  return actuals.flatMap((value, index) =>
    typeof value === "number" && Number.isFinite(value) ? [{ index, value }] : [],
  );
}

function segments(points: { index: number; value: number }[]): { index: number; value: number }[][] {
  const groups: { index: number; value: number }[][] = [];
  let current: { index: number; value: number }[] = [];
  let previous = -1;
  for (const point of points) {
    if (current.length && point.index !== previous + 1) {
      groups.push(current);
      current = [];
    }
    current.push(point);
    previous = point.index;
  }
  if (current.length) groups.push(current);
  return groups;
}

export function Sparkline({ actuals }: { actuals: (number | null)[] }) {
  const points = pointsOf(actuals);
  if (points.length === 0) return <span className="spark-empty">No trend</span>;
  const values = points.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const width = 128;
  const height = 36;
  const x = (index: number) => 2 + (index / 11) * (width - 4);
  const y = (value: number) => 4 + (1 - (value - min) / span) * (height - 8);
  return (
    <svg className="spark" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {segments(points).map((group, index) =>
        group.length === 1 ? (
          <circle key={index} cx={x(group[0]?.index ?? 0)} cy={y(group[0]?.value ?? 0)} r="2.2" />
        ) : (
          <polyline
            key={index}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={group.map((point) => `${x(point.index)},${y(point.value)}`).join(" ")}
          />
        ),
      )}
    </svg>
  );
}

export function TrendChart({
  actuals,
  target,
  baseline,
  decimals,
  selected,
  onSelect,
}: {
  actuals: (number | null)[];
  target: number | null;
  baseline: number | null;
  decimals: number;
  selected: number | null;
  onSelect: (index: number) => void;
}) {
  const points = pointsOf(actuals);
  const guides = [target, baseline].filter((value): value is number => value !== null);
  if (points.length === 0 && guides.length === 0) {
    return <p className="chart-empty">No points to chart for this year.</p>;
  }
  const values = [...points.map((point) => point.value), ...guides];
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const pad = (max - min) * 0.12;
  min -= pad;
  max += pad;
  const width = 640;
  const height = 240;
  const left = 44;
  const right = 16;
  const top = 16;
  const bottom = 32;
  const x = (index: number) => left + (index / 11) * (width - left - right);
  const y = (value: number) => top + (1 - (value - min) / (max - min)) * (height - top - bottom);
  const ticks = [max - pad, (min + pad + (max - pad)) / 2, min + pad];
  return (
    <svg className="trend" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Monthly trend with target and baseline">
      {ticks.map((tick) => (
        <g key={tick}>
          <line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} className="grid-line" />
          <text x={left - 8} y={y(tick) + 4} className="tick" textAnchor="end">
            {formatNumber(tick, decimals)}
          </text>
        </g>
      ))}
      {baseline !== null ? (
        <line x1={left} x2={width - right} y1={y(baseline)} y2={y(baseline)} className="baseline-line" />
      ) : null}
      {target !== null ? (
        <line x1={left} x2={width - right} y1={y(target)} y2={y(target)} className="target-line" />
      ) : null}
      {segments(points).map((group, index) =>
        group.length < 2 ? null : (
          <polyline
            key={index}
            fill="none"
            className="actual-line"
            points={group.map((point) => `${x(point.index)},${y(point.value)}`).join(" ")}
          />
        ),
      )}
      {points.map((point) => (
        <circle
          key={point.index}
          cx={x(point.index)}
          cy={y(point.value)}
          r={selected === point.index ? 6 : 4}
          className={selected === point.index ? "point selected" : "point"}
          tabIndex={0}
          role="button"
          aria-label={`${MONTHS[point.index]} ${formatNumber(point.value, decimals)}${selected === point.index ? ", selected" : ""}`}
          onClick={() => onSelect(point.index)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onSelect(point.index);
            }
          }}
        />
      ))}
      {MONTHS.map((month, index) => (
        <text key={month} x={x(index)} y={height - 8} className="tick" textAnchor="middle">
          {month}
        </text>
      ))}
    </svg>
  );
}

export function FilterBar({
  legend,
  name,
  value,
  options,
  onChange,
}: {
  legend: string;
  name: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <fieldset className="filter-group">
      <legend>{legend}</legend>
      <div className="segmented" role="presentation">
        {options.map((option) => {
          const optionId = `${id}-${option.value}`;
          return (
            <label key={option.value} className="choice" htmlFor={optionId}>
              <input
                id={optionId}
                type="radio"
                name={name}
                value={option.value}
                checked={value === option.value}
                onChange={() => onChange(option.value)}
              />
              <span>{option.label}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function SummaryText({ text }: { text: string }) {
  return (
    <p className="summary" data-testid="summary" aria-live="polite">
      {text}
    </p>
  );
}
