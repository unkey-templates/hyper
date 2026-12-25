import type { LinkStats } from "../links/schemas.ts";
import { clicksLabel, formatCompact, formatDay, formatNumber } from "./format.ts";

/** A column with a rounded top and a square foot. */
function column(x: number, top: number, width: number, height: number, radius: number): string {
  const r = Math.min(radius, width / 2, height);
  return `M${x} ${top + height}v${r - height}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}v${height - r}z`;
}

/** The smallest 1, 2, or 5 times a power of ten that gives at most four steps up to `max`. */
function tickStep(max: number): number {
  const rough = Math.max(1, max / 4);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const multiple = [1, 2, 5, 10].find((m) => m * magnitude >= rough) ?? 10;
  return multiple * magnitude;
}

const TOP = 16;
const PLOT_HEIGHT = 200;
const LABEL_BAND = 28;
const HEIGHT = TOP + PLOT_HEIGHT + LABEL_BAND;

/**
 * Clicks per day, with a tooltip for each day and a table with the same numbers. Widths are
 * percentages and heights are pixels, so the text keeps its size on a phone.
 */
export function DailyChart({ daily }: { daily: LinkStats["daily"] }) {
  const max = Math.max(...daily.map((point) => point.clicks));
  const step = tickStep(max);
  const steps = Math.max(1, Math.ceil(max / step));
  const ticks = Array.from({ length: steps + 1 }, (_, i) => i * step);
  const tall = (clicks: number) => (clicks / (steps * step)) * PLOT_HEIGHT;
  const y = (clicks: number) => TOP + PLOT_HEIGHT - tall(clicks);
  const slot = 100 / daily.length;
  const bar = slot * (daily.length > 7 ? 0.75 : 0.25);
  const labelEvery = Math.ceil(daily.length / 8);

  return (
    <figure class="stack-tight">
      <div class="chart">
        <svg height={HEIGHT} aria-hidden="true">
          {ticks.map((tick) => (
            <text key={tick} x="30" y={y(tick) + 4} text-anchor="end">
              {formatCompact(tick)}
            </text>
          ))}
        </svg>
        <svg height={HEIGHT} role="group" aria-label="Clicks per day">
          {ticks.map((tick) => (
            <line
              key={tick}
              class={tick === 0 ? "base" : "grid"}
              x2="100%"
              y1={y(tick)}
              y2={y(tick)}
            />
          ))}
          {/* Clips the bars at the baseline, so only their tops are round. */}
          <svg y={TOP} height={PLOT_HEIGHT}>
            {daily.map(({ date, clicks }, i) => (
              <g key={date} class="day">
                {clicks > 0 && (
                  <rect
                    class="mark"
                    x={`${i * slot + (slot - bar) / 2}%`}
                    y={PLOT_HEIGHT - tall(clicks)}
                    width={`${bar}%`}
                    height={tall(clicks) + 4}
                    rx="4"
                  />
                )}
                <rect
                  class="hit"
                  x={`${i * slot}%`}
                  width={`${slot}%`}
                  height={PLOT_HEIGHT}
                  // One tab stop for the chart. The script moves it with the arrow keys.
                  tabindex={i === daily.length - 1 ? 0 : -1}
                  role="img"
                  aria-label={`${formatDay(date)}: ${clicksLabel(clicks)}`}
                  data-value={clicksLabel(clicks)}
                  data-date={formatDay(date)}
                />
              </g>
            ))}
          </svg>
          {daily.map(({ date }, i) => {
            const label = (daily.length - 1 - i) / labelEvery;
            return Number.isInteger(label) ? (
              <text
                key={date}
                // Phones have room for every second label.
                class={label % 2 === 1 ? "between" : undefined}
                x={`${(i + 0.5) * slot}%`}
                y={HEIGHT - 8}
                text-anchor="middle"
              >
                {formatDay(date)}
              </text>
            ) : null;
          })}
        </svg>
        <div class="tip" hidden>
          <strong />
          <span />
        </div>
      </div>
      <details>
        <summary>Show as a table</summary>
        <table class="data">
          <thead>
            <tr>
              <th scope="col">Day (UTC)</th>
              <th scope="col">Clicks</th>
            </tr>
          </thead>
          <tbody>
            {daily.toReversed().map(({ date, clicks }) => (
              <tr key={date}>
                <td>{formatDay(date)}</td>
                <td>{formatNumber(clicks)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** A small trend for a table row. The count beside it carries the number. */
export function Sparkline({ points }: { points: readonly number[] }) {
  const width = 128;
  const height = 28;
  const max = Math.max(1, ...points);
  const slot = width / points.length;
  return (
    <svg class="spark" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <line
        class="grid"
        x1="0"
        x2={width}
        y1={height - 0.5}
        y2={height - 0.5}
        stroke="currentColor"
        stroke-opacity="0.15"
      />
      {points.map((clicks, i) => {
        const tall = (clicks / max) * (height - 2);
        return clicks > 0 ? (
          <path
            key={i}
            class="mark"
            d={column(i * slot + 0.6, height - tall, slot - 1.2, tall, 1.5)}
          />
        ) : null;
      })}
    </svg>
  );
}

interface RankedProps {
  title: string;
  /** Small print under the bars. */
  note?: string;
  rows: readonly { readonly label: string; readonly clicks: number }[];
}

/** Clicks by category, largest first. */
export function RankedBars({ title, note, rows }: RankedProps) {
  const max = Math.max(1, ...rows.map((row) => row.clicks));
  return (
    <section class="card stack-tight">
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p class="muted">No clicks in this period.</p>
      ) : (
        <table class="bars">
          <colgroup>
            <col />
            <col class="n" />
            <col class="track" />
          </colgroup>
          <thead class="visually-hidden">
            <tr>
              <th scope="col">{title}</th>
              <th scope="col">Clicks</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ label, clicks }) => (
              <tr key={label}>
                <th scope="row" title={label}>
                  {label}
                </th>
                <td class="n">{formatNumber(clicks)}</td>
                <td class="track" aria-hidden="true">
                  <svg viewBox="0 0 100 10" preserveAspectRatio="none">
                    <rect class="mark" width={(clicks / max) * 100} height="10" />
                  </svg>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {note && <p class="muted small">{note}</p>}
    </section>
  );
}
