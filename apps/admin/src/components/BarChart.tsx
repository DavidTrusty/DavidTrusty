'use client';
import { useState } from 'react';
import { niceMax } from '@/lib/format';

export interface BarDatum { key: string; label: string; value: number; display: string }

/**
 * Single-series daily bar chart (inline SVG, no library). One measure per chart — never two y-scales.
 * Bars are anchored to the baseline with rounded tops; every bar has a hover/focus tooltip and the
 * same numbers are available as a table for assistive technology.
 */
export function BarChart({ data, title, formatTick, height = 190 }: { data: BarDatum[]; title: string; formatTick: (v: number) => string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = height;
  const pad = { l: 56, r: 8, t: 12, b: 26 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const ticks = [0, max / 2, max];
  const slot = iw / Math.max(1, data.length);
  const bw = Math.min(28, slot - 6);
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const h = hover !== null ? data[hover] : undefined;
  return (
    <figure className="chart" aria-label={title}>
      <div className="chart-plot">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} preserveAspectRatio="xMidYMid meet">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className={t === 0 ? 'chart-axis' : 'chart-grid'} />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="chart-tick">{formatTick(t)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = pad.l + slot * i + slot / 2;
            const bh = d.value > 0 ? Math.max(2, (d.value / max) * ih) : 0;
            const r = Math.min(4, bw / 2, bh);
            const x0 = cx - bw / 2;
            const yTop = pad.t + ih - bh;
            const showLabel = i === data.length - 1 || (data.length - 1 - i) % 2 === 0;
            return (
              <g key={d.key}>
                {bh > 0 ? (
                  <path className={`chart-bar${hover === i ? ' hover' : ''}`} d={`M${x0},${pad.t + ih} V${yTop + r} Q${x0},${yTop} ${x0 + r},${yTop} H${x0 + bw - r} Q${x0 + bw},${yTop} ${x0 + bw},${yTop + r} V${pad.t + ih} Z`} />
                ) : null}
                {showLabel ? <text x={cx} y={H - 8} textAnchor="middle" className="chart-tick">{d.label}</text> : null}
                <rect x={pad.l + slot * i} y={pad.t} width={slot} height={ih} fill="transparent" tabIndex={0} aria-label={`${d.key}: ${d.display}`}
                  onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
              </g>
            );
          })}
        </svg>
        {h && hover !== null ? (
          <div className="chart-tip" style={{ left: `${((pad.l + slot * hover + slot / 2) / W) * 100}%` }}>
            <span className="muted">{h.key}</span>
            <strong>{h.display}</strong>
          </div>
        ) : null}
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead><tr><th>Day</th><th>Value</th></tr></thead>
        <tbody>{data.map((d) => <tr key={d.key}><td>{d.key}</td><td>{d.display}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
