import { money } from "../lib/format";
import { useScramble } from "../lib/scramble";
import type { Chapter, Stat } from "./chapters";

/** A legend swatch: a dot, a ring, a fill, a line, a solid bar, or the heat gradient. */
export function Swatch({ spec }: { spec: string }) {
  const [kind, color] = spec.split(" ");
  if (kind === "heat") return <span className="swatch swatch-heat" />;
  return <span className={`swatch swatch-${kind}`} style={{ background: color, borderColor: color }} />;
}

/** The year of sales as a ticker: the month landing now, its count and median, and a bar per month lit as it arrives. */
export function Timeline({ buckets, tick }: { buckets: Array<{ label: string; count: number; median: number }>; tick: number }) {
  const at = tick < 0 ? buckets.length - 1 : Math.min(buckets.length - 1, tick);
  const bucket = buckets[at];
  const most = Math.max(1, ...buckets.map((b) => b.count));
  if (!bucket) return null;
  return (
    <div className="timeline">
      <div className="timeline-head">
        <span className="timeline-month">{bucket.label}</span>
        <span className="timeline-meta">{bucket.count} sales · median {money(bucket.median)}</span>
      </div>
      <div className="timeline-bar">
        {buckets.map((b, i) => (
          <span key={b.label + i} className={i <= at ? "on" : ""} style={{ height: `${Math.max(8, Math.round((b.count / most) * 100))}%` }} title={`${b.label}: ${b.count} sales`} />
        ))}
      </div>
    </div>
  );
}

/** A headline whose accent word is drawn in the lime accent, decoding into place when it changes. */
export function Headline({ text, accent, className }: { text: string; accent?: string; className?: string }) {
  const shown = useScramble(text);
  const start = accent ? text.indexOf(accent) : -1;
  if (start < 0 || !accent) return <h2 className={className}>{shown}</h2>;
  return (
    <h2 className={className}>
      {shown.slice(0, start)}
      <em>{shown.slice(start, start + accent.length)}</em>
      {shown.slice(start + accent.length)}
    </h2>
  );
}

export function Sparkline({ series }: { series: Array<{ year: number; index: number }> }) {
  if (series.length < 2) return null;
  const width = 300;
  const height = 44;
  const values = series.map((p) => p.index);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const x = (i: number) => (i / (series.length - 1)) * width;
  const y = (v: number) => height - 6 - ((v - min) / Math.max(1e-9, max - min)) * (height - 16);
  const line = series.map((p, i) => `${x(i).toFixed(1)},${y(p.index).toFixed(1)}`).join(" ");
  return (
    <svg className="spark" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      <polygon className="spark-area" points={`0,${height} ${line} ${width},${height}`} />
      <polyline className="spark-line" points={line} />
      <text className="spark-axis" x="0" y={height - 1}>{series[0].year}</text>
      <text className="spark-axis" x={width} y={height - 1} textAnchor="end">{series[series.length - 1].year}</text>
    </svg>
  );
}

/** "Apr 2026" for a sale `monthsAgo` months before the end of the sales window ("2026-10"). */
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function saleMonth(windowTo: string, monthsAgo: number): string {
  const [year, month] = windowTo.split("-").map(Number);
  if (!year || !month) return "";
  const index = month - 1 - monthsAgo;
  return `${MONTH_SHORT[((index % 12) + 12) % 12]} ${year + Math.floor(index / 12)}`;
}

export function Question({ text }: { text: string }) {
  const shown = useScramble(text, 600);
  return <div className="question">{shown}</div>;
}

/** The stat column: each figure with its label, optional note, and optional sparkline. */
export function StatColumn({ chapter }: { chapter: Chapter }) {
  return (
    <aside className="stats" key={chapter.id}>
      {chapter.stats.map((stat: Stat, i: number) => (
        <div key={stat.label} className={`stat tone-${stat.tone ?? "white"}`} style={{ transitionDelay: `${i * 30}ms` }}>
          <div className="stat-value">{stat.value}</div>
          <div className="stat-label">{stat.label}</div>
          {stat.series && <Sparkline series={stat.series} />}
          {stat.note && <div className="stat-note">{stat.note}</div>}
        </div>
      ))}
      {chapter.sources && chapter.sources.length > 0 && <div className="stat-sources">{chapter.sources.join(" · ")}</div>}
    </aside>
  );
}
