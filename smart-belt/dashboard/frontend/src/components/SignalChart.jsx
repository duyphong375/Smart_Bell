import { useEffect, useMemo, useRef, useState } from 'react';
import { AXES, formatAxis } from '../lib/axes';

const HEIGHT = 190;
const PAD = { top: 10, right: 76, bottom: 24, left: 44 };
const WINDOW_MS = 10000;

function niceStep(span) {
  const raw = span / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
}

/**
 * Biểu đồ đường 10 giây gần nhất của 3 trục (một trục y, một đơn vị).
 * Rê chuột để xem giá trị từng trục tại một thời điểm.
 */
export default function SignalChart({ history, config }) {
  const wrapRef = useRef(null);
  const [width, setWidth] = useState(640);
  const [hoverIdx, setHoverIdx] = useState(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { channels, unit, digits, minSpan, title } = config;
  const now = history.length ? history[history.length - 1].t : Date.now();
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;

  const { yMin, yMax, ticks } = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of history) {
      for (const ch of channels) {
        if (p.v[ch] < lo) lo = p.v[ch];
        if (p.v[ch] > hi) hi = p.v[ch];
      }
    }
    if (!Number.isFinite(lo)) { lo = -minSpan / 2; hi = minSpan / 2; }
    // Luôn chứa 0 và đủ khoảng tối thiểu để nhiễu nhỏ không bị phóng to thành sóng lớn
    lo = Math.min(lo, 0);
    hi = Math.max(hi, 0);
    if (hi - lo < minSpan) {
      const mid = (hi + lo) / 2;
      lo = Math.min(mid - minSpan / 2, lo);
      hi = Math.max(mid + minSpan / 2, hi);
    }
    const step = niceStep(hi - lo);
    const min = Math.floor(lo / step) * step;
    const max = Math.ceil(hi / step) * step;
    const list = [];
    for (let v = min; v <= max + step / 2; v += step) list.push(Number(v.toFixed(6)));
    return { yMin: min, yMax: max, ticks: list };
  }, [history, channels, minSpan]);

  const x = (t) => PAD.left + ((t - (now - WINDOW_MS)) / WINDOW_MS) * plotW;
  const y = (v) => PAD.top + (1 - (v - yMin) / (yMax - yMin)) * plotH;

  const paths = useMemo(() => channels.map((ch) => {
    let d = '';
    for (let i = 0; i < history.length; i++) {
      const p = history[i];
      // Ngắt nét khi mất dữ liệu > 0.3 s (đai rớt mạng), không nối thẳng qua khoảng trống
      const gap = i > 0 && p.t - history[i - 1].t > 300;
      d += `${d === '' || gap ? 'M' : 'L'}${x(p.t).toFixed(1)},${y(p.v[ch]).toFixed(1)}`;
    }
    return d;
  }), [history, channels, yMin, yMax, plotW, now]);

  const last = history[history.length - 1];
  const hover = hoverIdx !== null ? history[hoverIdx] : null;

  const onMove = (e) => {
    if (!history.length) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * width;
    const t = now - WINDOW_MS + ((px - PAD.left) / plotW) * WINDOW_MS;
    let lo = 0;
    let hi = history.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (history[mid].t < t) lo = mid + 1; else hi = mid;
    }
    if (lo > 0 && Math.abs(history[lo - 1].t - t) < Math.abs(history[lo].t - t)) lo -= 1;
    setHoverIdx(lo);
  };

  // Nhãn trực tiếp ở cuối đường, đẩy cách nhau tối thiểu 14px để không chồng chữ
  const endLabels = useMemo(() => {
    if (!last) return [];
    const items = channels.map((ch, i) => ({ i, ch, yy: y(last.v[ch]) })).sort((a, b) => a.yy - b.yy);
    for (let k = 1; k < items.length; k++) {
      if (items[k].yy - items[k - 1].yy < 14) items[k].yy = items[k - 1].yy + 14;
    }
    return items;
  }, [last, channels, yMin, yMax]);

  return (
    <figure className="m-0">
      <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <span className="section-title">{title} <span className="text-sm font-normal tracking-normal text-muted-foreground">({unit}), 10 giây gần nhất</span></span>
        <span className="flex gap-3 text-sm text-muted-foreground" aria-label="Chú giải">
          {AXES.map((a) => (
            <span key={a.key} className="inline-flex items-center gap-1.5">
              <span className="inline-block h-[3px] w-4 rounded-full" style={{ background: a.color }} aria-hidden="true" />
              Trục {a.label}
            </span>
          ))}
        </span>
      </figcaption>

      <div ref={wrapRef} className="relative">
        {history.length === 0 ? (
          <div className="flex h-[190px] items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">
            Chưa có dữ liệu cảm biến. Đai đang tắt hoặc chưa kết nối.
          </div>
        ) : (
          <svg
            width="100%"
            height={HEIGHT}
            viewBox={`0 0 ${width} ${HEIGHT}`}
            role="img"
            aria-label={`${title} 3 trục trong 10 giây gần nhất`}
            onPointerMove={onMove}
            onPointerLeave={() => setHoverIdx(null)}
            className="block touch-none"
          >
            {ticks.map((v) => (
              <g key={v}>
                <line x1={PAD.left} x2={PAD.left + plotW} y1={y(v)} y2={y(v)} className={v === 0 ? 'stroke-muted-foreground/60' : 'stroke-foreground/[0.07]'} />
                <text x={PAD.left - 8} y={y(v)} dy="0.32em" textAnchor="end" fontSize="11" className="fill-muted-foreground font-mono">
                  {Number(v.toFixed(digits + 1))}
                </text>
              </g>
            ))}
            {[10, 5, 0].map((s) => (
              <text key={s} x={x(now - s * 1000)} y={HEIGHT - 6} textAnchor={s === 10 ? 'start' : s === 0 ? 'end' : 'middle'} fontSize="11" className="fill-muted-foreground">
                {s === 0 ? 'bây giờ' : `−${s} s`}
              </text>
            ))}

            {paths.map((d, i) => (
              <path key={AXES[i].key} d={d} fill="none" style={{ stroke: AXES[i].color }} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            ))}

            {endLabels.map(({ i, ch, yy }) => (
              <text key={AXES[i].key} x={PAD.left + plotW + 8} y={yy} dy="0.32em" fontSize="12" className="fill-foreground font-mono">
                <tspan fontWeight="600">{AXES[i].label}</tspan> {formatAxis(last.v[ch], digits)}
              </text>
            ))}

            {hover && (
              <g pointerEvents="none">
                <line x1={x(hover.t)} x2={x(hover.t)} y1={PAD.top} y2={PAD.top + plotH} className="stroke-foreground/35" />
                {channels.map((ch, i) => (
                  <circle key={ch} cx={x(hover.t)} cy={y(hover.v[ch])} r="4" style={{ fill: AXES[i].color }} className="stroke-card" strokeWidth="2" />
                ))}
              </g>
            )}
          </svg>
        )}

        {hover && (
          <div
            className="pointer-events-none absolute top-1 z-10 rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-float"
            style={{
              left: `${(x(hover.t) / width) * 100}%`,
              transform: x(hover.t) > width * 0.6 ? 'translateX(calc(-100% - 10px))' : 'translateX(10px)',
            }}
          >
            <p className="mb-1 text-muted-foreground">{((now - hover.t) / 1000).toFixed(2)} giây trước</p>
            {channels.map((ch, i) => (
              <p key={ch} className="num flex items-center gap-2">
                <span className="inline-block h-2 w-2 rounded-[2px]" style={{ background: AXES[i].color }} aria-hidden="true" />
                {AXES[i].label}
                <span className="ml-auto pl-3 font-semibold">{formatAxis(hover.v[ch], digits)} {unit}</span>
              </p>
            ))}
          </div>
        )}
      </div>
    </figure>
  );
}
