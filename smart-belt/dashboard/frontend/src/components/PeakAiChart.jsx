import { useEffect, useMemo, useRef, useState } from 'react';

const HEIGHT = 180;
const PAD = { top: 14, right: 44, bottom: 24, left: 42 };
const WINDOW_MS = 60000;

/**
 * Biểu đồ theo dõi liên tục 60 giây gần nhất:
 * - Đường chính: Đỉnh gia tốc SVM (g) — kèm vạch ngưỡng mock 2.5 g
 * - Cột nền / đường phụ: Xác suất té ngã AI (%) — 0..100%
 */
export default function PeakAiChart({ metrics = [], now = Date.now() }) {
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

  const latestT = metrics.length ? Math.max(now, metrics[metrics.length - 1].t) : now;
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;

  const yMaxG = useMemo(() => {
    let hi = 3;
    for (const m of metrics) if (m.peakG > hi) hi = m.peakG;
    return Math.ceil(hi);
  }, [metrics]);

  const x = (t) => PAD.left + ((t - (latestT - WINDOW_MS)) / WINDOW_MS) * plotW;
  const yG = (g) => PAD.top + (1 - Math.min(g, yMaxG) / yMaxG) * plotH;
  const yAi = (p) => PAD.top + (1 - Math.max(0, Math.min(1, p))) * plotH;

  const gPath = useMemo(() => {
    let d = '';
    for (let i = 0; i < metrics.length; i++) {
      const m = metrics[i];
      const gap = i > 0 && m.t - metrics[i - 1].t > 2500;
      d += `${d === '' || gap ? 'M' : 'L'}${x(m.t).toFixed(1)},${yG(m.peakG).toFixed(1)}`;
    }
    return d;
  }, [metrics, yMaxG, plotW, latestT]);

  const aiPath = useMemo(() => {
    let d = '';
    for (let i = 0; i < metrics.length; i++) {
      const m = metrics[i];
      if (m.fallProbability === null || m.fallProbability === undefined) continue;
      const prev = i > 0 ? metrics[i - 1] : null;
      const gap = !prev || prev.fallProbability === null || prev.fallProbability === undefined || m.t - prev.t > 2500;
      d += `${d === '' || gap ? 'M' : 'L'}${x(m.t).toFixed(1)},${yAi(m.fallProbability).toFixed(1)}`;
    }
    return d;
  }, [metrics, plotW, latestT]);

  const onMove = (e) => {
    if (!metrics.length) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * width;
    const t = latestT - WINDOW_MS + ((px - PAD.left) / plotW) * WINDOW_MS;
    let lo = 0;
    let hi = metrics.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (metrics[mid].t < t) lo = mid + 1; else hi = mid;
    }
    if (lo > 0 && Math.abs(metrics[lo - 1].t - t) < Math.abs(metrics[lo].t - t)) lo -= 1;
    setHoverIdx(lo);
  };

  const hover = hoverIdx !== null ? metrics[hoverIdx] : null;
  const last = metrics[metrics.length - 1];

  return (
    <figure className="m-0">
      <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <span className="section-title">
          Đỉnh gia tốc &amp; Xác suất ngã AI <span className="text-sm font-normal tracking-normal text-muted-foreground">(60 giây gần nhất)</span>
        </span>
        <span className="flex flex-wrap gap-4 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-[3px] w-4 rounded-full bg-[var(--axis-x)]" aria-hidden="true" />
            Đỉnh SVM (g){last ? `: ${last.peakG.toFixed(2)} g` : ''}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-[3px] w-4 rounded-full bg-alarm" aria-hidden="true" />
            AI ngã (%){last && last.fallProbability != null ? `: ${Math.round(last.fallProbability * 100)}%` : ''}
          </span>
        </span>
      </figcaption>

      <div ref={wrapRef} className="relative">
        {metrics.length === 0 ? (
          <div className="flex h-[180px] items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">
            Đang chờ dữ liệu liên tục từ đai…
          </div>
        ) : (
          <svg
            width="100%"
            height={HEIGHT}
            viewBox={`0 0 ${width} ${HEIGHT}`}
            role="img"
            aria-label="Biểu đồ đỉnh gia tốc và xác suất ngã AI trong 60 giây"
            onPointerMove={onMove}
            onPointerLeave={() => setHoverIdx(null)}
            className="block touch-none"
          >
            {[0, 1, 2, yMaxG].map((g) => (
              <g key={g}>
                <line x1={PAD.left} x2={PAD.left + plotW} y1={yG(g)} y2={yG(g)} className="stroke-foreground/[0.07]" />
                <text x={PAD.left - 8} y={yG(g)} dy="0.32em" textAnchor="end" fontSize="11" className="fill-muted-foreground font-mono">
                  {g}g
                </text>
              </g>
            ))}

            {/* Ngưỡng 2.5g tham khảo */}
            <line
              x1={PAD.left}
              x2={PAD.left + plotW}
              y1={yG(2.5)}
              y2={yG(2.5)}
              strokeDasharray="4 4"
              className="stroke-caution/80"
            />

            {[0, 50, 100].map((pct) => (
              <text key={pct} x={PAD.left + plotW + 8} y={yAi(pct / 100)} dy="0.32em" fontSize="10" className="fill-muted-foreground font-mono">
                {pct}%
              </text>
            ))}

            {[60, 30, 0].map((s) => (
              <text key={s} x={x(latestT - s * 1000)} y={HEIGHT - 6} textAnchor={s === 60 ? 'start' : s === 0 ? 'end' : 'middle'} fontSize="11" className="fill-muted-foreground">
                {s === 0 ? 'bây giờ' : `−${s} s`}
              </text>
            ))}

            <path d={gPath} fill="none" stroke="var(--axis-x)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {aiPath && <path d={aiPath} fill="none" className="stroke-alarm" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}

            {hover && (
              <g pointerEvents="none">
                <line x1={x(hover.t)} x2={x(hover.t)} y1={PAD.top} y2={PAD.top + plotH} className="stroke-foreground/35" />
                <circle cx={x(hover.t)} cy={yG(hover.peakG)} r="4" fill="var(--axis-x)" className="stroke-card" strokeWidth="2" />
                {hover.fallProbability !== null && hover.fallProbability !== undefined && (
                  <circle cx={x(hover.t)} cy={yAi(hover.fallProbability)} r="4" className="fill-alarm stroke-card" strokeWidth="2" />
                )}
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
            <p className="mb-1 text-muted-foreground">{Math.max(0, (latestT - hover.t) / 1000).toFixed(1)} giây trước</p>
            <p className="num">Đỉnh SVM: <strong>{hover.peakG.toFixed(2)} g</strong></p>
            {hover.fallProbability !== null && hover.fallProbability !== undefined && (
              <p className="num">Khả năng ngã: <strong>{Math.round(hover.fallProbability * 100)}%</strong></p>
            )}
          </div>
        )}
      </div>
    </figure>
  );
}
