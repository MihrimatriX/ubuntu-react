// The Resources page: CPU (one line per logical core, or stacked areas), Memory and Swap, and Network history
// graphs over the last 60 samples, each with GNOME's legend of colour swatches and current values underneath.
import type { ReactNode } from "react";
import { formatBytes, formatRate, OPTIONS, SAMPLES } from "./model";
import { useOption } from "./preferences";

export type History = {
  cpu: number[][];
  memory: number[];
  swap: number[];
  received: number[];
  sent: number[];
  totalReceived: number;
  totalSent: number;
};

/** GNOME System Monitor's default CPU colours, repeated for machines with many cores. */
const CPU_COLORS = ["#e66100", "#3584e4", "#2ec27e", "#f5c211", "#9141ac", "#1c71d8", "#c01c28", "#865e3c"];
const MEMORY_COLOR = "#9141ac";
const SWAP_COLOR = "#2ec27e";
const RECEIVING_COLOR = "#3584e4";
const SENDING_COLOR = "#e01b24";

const GB = 1000 ** 3;
// navigator.deviceMemory is rounded (and capped at 8 by Chromium); the kernel reports a little less.
const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
const TOTAL_MEMORY = deviceMemory * 0.965 * GB;
const TOTAL_SWAP = 2 * GB;

function Graph({
  label,
  series,
  max,
  axis,
  stacked,
}: {
  label: string;
  series: { values: number[]; color: string }[];
  max: number;
  axis: (value: number) => string;
  /** Fills the area of each series on top of the ones before it. */
  stacked?: boolean;
}) {
  const line = (values: number[]) =>
    values
      .map((value, index) => `${(index / (SAMPLES - 1)) * 600},${150 - (Math.min(value, max) / max) * 148}`)
      .join(" ");
  const totals = series.map((_, last) =>
    Array.from({ length: SAMPLES }, (__, at) =>
      series.slice(0, last + 1).reduce((sum, { values }) => sum + (values[at] ?? 0), 0),
    ),
  );
  return (
    <div className="flex gap-2">
      <svg
        viewBox="0 0 600 150"
        preserveAspectRatio="none"
        role="img"
        aria-label={`${label} history`}
        className="h-32 min-w-0 flex-1 rounded-lg border border-line bg-view"
      >
        {[30, 60, 90, 120].map((y) => (
          <line key={y} x1="0" x2="600" y1={y} y2={y} stroke="var(--line)" vectorEffect="non-scaling-stroke" />
        ))}
        {[100, 200, 300, 400, 500].map((x) => (
          <line key={x} x1={x} x2={x} y1="0" y2="150" stroke="var(--line)" vectorEffect="non-scaling-stroke" />
        ))}
        {stacked
          ? // The tallest area first, so each one below covers its part of it.
            [...totals.keys()]
              .reverse()
              .map((index) => (
                <polygon key={index} points={`0,150 ${line(totals[index]!)} 600,150`} fill={series[index]!.color} />
              ))
          : series.map(({ values, color }, index) => (
              <polyline
                key={index}
                points={line(values)}
                fill="none"
                stroke={color}
                strokeWidth="1.5"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
      </svg>
      <div className="flex w-14 flex-col justify-between py-0.5 text-right text-[11px] text-fg-dim tabular-nums">
        <span>{axis(max)}</span>
        <span>{axis(max / 2)}</span>
        <span>{axis(0)}</span>
      </div>
    </div>
  );
}

function Section({ title, seconds, children }: { title: string; seconds: number; children: ReactNode }) {
  return (
    <section className="mb-6">
      <h3 className="mb-2 text-sm font-bold">{title}</h3>
      {children}
      <div className="mr-16 mt-1 flex justify-between text-[11px] text-fg-dim">
        <span>{seconds} seconds</span>
        <span>{seconds / 2}</span>
        <span>0</span>
      </div>
    </section>
  );
}

function Legend({ color, title, value, ring }: { color: string; title: string; value: string; ring?: number }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      {ring === undefined ? (
        <span className="size-3.5 shrink-0 rounded-full" style={{ background: color }} />
      ) : (
        // GNOME draws memory and swap as small pie charts.
        <span
          className="size-6 shrink-0 rounded-full border border-line"
          style={{ background: `conic-gradient(${color} ${ring * 3.6}deg, transparent 0)` }}
        />
      )}
      <div className="min-w-0">
        <div className="truncate text-xs">{title}</div>
        <div className="truncate text-xs text-fg-dim tabular-nums">{value}</div>
      </div>
    </div>
  );
}

export function Resources({ history, seconds }: { history: History; seconds: number }) {
  const isOn = useOption();
  const stacked = isOn(OPTIONS.stacked);
  const iec = isOn(OPTIONS.iec);
  const memory = history.memory.at(-1)!;
  const swap = history.swap.at(-1)!;
  const networkMax = Math.max(1000, ...history.received, ...history.sent) * 1.2;
  const rate = (bytes: number) => formatRate(bytes, isOn(OPTIONS.bits));
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-6">
      <Section title="CPU" seconds={seconds}>
        <Graph
          label="CPU"
          max={100}
          stacked={stacked}
          axis={(value) => `${Math.round(value)} %`}
          series={history.cpu.map((values, index) => ({
            // Stacked, the areas add up to the whole machine's load.
            values: stacked ? values.map((value) => value / history.cpu.length) : values,
            color: CPU_COLORS[index % CPU_COLORS.length]!,
          }))}
        />
      </Section>
      <div className="-mt-3 mb-6 grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-2">
        {history.cpu.map((values, index) => (
          <Legend
            key={index}
            color={CPU_COLORS[index % CPU_COLORS.length]!}
            title={`CPU${index + 1}`}
            value={`${values.at(-1)!.toFixed(1)}%`}
          />
        ))}
      </div>

      <Section title="Memory and Swap" seconds={seconds}>
        <Graph
          label="Memory and Swap"
          max={100}
          axis={(value) => `${Math.round(value)} %`}
          series={[
            { values: history.memory, color: MEMORY_COLOR },
            { values: history.swap, color: SWAP_COLOR },
          ]}
        />
      </Section>
      <div className="-mt-3 mb-6 grid grid-cols-2 gap-4">
        <Legend
          color={MEMORY_COLOR}
          ring={memory}
          title="Memory"
          value={`${formatBytes((memory / 100) * TOTAL_MEMORY, iec)} (${memory.toFixed(1)}%) of ${formatBytes(TOTAL_MEMORY, iec)}`}
        />
        <Legend
          color={SWAP_COLOR}
          ring={swap}
          title="Swap"
          value={`${formatBytes((swap / 100) * TOTAL_SWAP, iec)} (${swap.toFixed(1)}%) of ${formatBytes(TOTAL_SWAP, iec)}`}
        />
      </div>

      <Section title="Network" seconds={seconds}>
        <Graph
          label="Network"
          max={networkMax}
          axis={(value) => rate(value).replace(" bytes/s", " B/s")}
          series={[
            { values: history.received, color: RECEIVING_COLOR },
            { values: history.sent, color: SENDING_COLOR },
          ]}
        />
      </Section>
      <div className="-mt-3 grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-2">
          <Legend color={RECEIVING_COLOR} title="Receiving" value={rate(history.received.at(-1)!)} />
          <Legend color="transparent" title="Total Received" value={formatBytes(history.totalReceived)} />
        </div>
        <div className="flex flex-col gap-2">
          <Legend color={SENDING_COLOR} title="Sending" value={rate(history.sent.at(-1)!)} />
          <Legend color="transparent" title="Total Sent" value={formatBytes(history.totalSent)} />
        </div>
      </div>
    </div>
  );
}
