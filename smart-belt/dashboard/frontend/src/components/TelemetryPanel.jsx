import { useCallback, useEffect, useState } from 'react';
import { Broadcast, Database, GlobeSimple } from '@phosphor-icons/react';
import { cn } from '@/lib/utils';
import { useRealtime } from '../context/RealtimeContext';
import { useNow } from '../hooks/useNow';
import { getTelemetry, getTelemetrySummary } from '../services/telemetryService';
import { formatTime, timeAgo } from '../lib/format';
import { Badge } from './ui/badge';

const LIMIT = 8;
// Quá 15 s (3 chu kỳ 5 s) không có bản ghi mới → coi như giao thức đang không gửi
const STALE_MS = 15000;

const SOURCES = [
  {
    key: 'http',
    title: 'HTTP POST',
    icon: GlobeSimple,
    detail: 'ESP32 gửi POST /api/telemetry (JSON) mỗi 5 giây',
  },
  {
    key: 'mqtt',
    title: 'MQTT',
    icon: Broadcast,
    detail: 'Topic smartbelt/…/data mỗi giây, backend lưu tóm tắt 5 giây một bản ghi',
  },
];

const fmt = (v, d = 2) => (v === null || v === undefined ? '-' : Number(v).toFixed(d));

function SourceColumn({ source, summary, records, now }) {
  const Icon = source.icon;
  const lastAt = summary && summary.last_at ? new Date(summary.last_at).getTime() : null;
  const active = lastAt && now - lastAt < STALE_MS;

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex items-center gap-2 font-semibold">
          <Icon size={18} aria-hidden="true" />
          {source.title}
        </span>
        <Badge variant={active ? 'safe' : 'offline'}>{active ? 'Đang nhận' : 'Chưa nhận'}</Badge>
        <span className="text-xs text-muted-foreground">
          {lastAt ? <>Lần cuối <span className="num">{formatTime(lastAt)}</span>, {timeAgo(lastAt, now).toLowerCase()}</> : 'Chưa có bản ghi'}
        </span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {source.detail}.{' '}
        {summary && <>Đã lưu <span className="num text-foreground">{summary.total}</span> bản ghi, <span className="num text-foreground">{summary.last_hour}</span> trong 1 giờ qua.</>}
      </p>

      <div className="mt-3 overflow-x-auto rounded-md border">
        <table className="w-full min-w-[480px] text-left text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Nhận lúc</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Gia tốc X, Y, Z (g)</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Đỉnh</th>
              <th scope="col" className="px-3 py-2 font-medium">GPS</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Pin</th>
            </tr>
          </thead>
          <tbody>
            {records.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">Chưa có dữ liệu qua {source.title}.</td>
              </tr>
            ) : records.map((r, i) => (
              <tr key={r.id} className={cn('border-t', i === 0 && 'bg-accent/40')}>
                <td className="num whitespace-nowrap px-3 py-1.5">{formatTime(r.received_at)}</td>
                <td className="num whitespace-nowrap px-3 py-1.5 text-right">
                  {r.acc ? `${fmt(r.acc.x)}, ${fmt(r.acc.y)}, ${fmt(r.acc.z)}` : '-'}
                </td>
                <td className="num px-3 py-1.5 text-right">{r.peak_g !== null && r.peak_g !== undefined ? `${fmt(r.peak_g)} g` : '-'}</td>
                <td className="num whitespace-nowrap px-3 py-1.5 text-xs">
                  {r.lat !== null && r.lat !== undefined ? `${fmt(r.lat, 5)}, ${fmt(r.lng, 5)}` : <span className="text-muted-foreground">Mất GPS</span>}
                </td>
                <td className="num px-3 py-1.5 text-right">{r.battery !== null && r.battery !== undefined ? `${r.battery}%` : '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Minh chứng dữ liệu cảm biến được lưu vào database qua CẢ 2 giao thức (collection telemetry, trường source)
 */
export default function TelemetryPanel({ code }) {
  const { socket } = useRealtime();
  const now = useNow(1000);
  const [summary, setSummary] = useState(null);
  const [records, setRecords] = useState({ http: [], mqtt: [] });
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const [s, http, mqtt] = await Promise.all([
        getTelemetrySummary(code),
        getTelemetry(code, 'http', LIMIT),
        getTelemetry(code, 'mqtt', LIMIT),
      ]);
      setSummary(s);
      setRecords({ http, mqtt });
      setError(null);
    } catch {
      setError('Không tải được dữ liệu đã lưu');
    }
  }, [code]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [load]);

  // Bản ghi mới (cả HTTP lẫn MQTT) đẩy qua Socket.IO ngay khi backend lưu xong
  useEffect(() => {
    if (!socket) return undefined;
    const onNew = (r) => {
      if (r.code !== code || (r.source !== 'http' && r.source !== 'mqtt')) return;
      setRecords((prev) => ({ ...prev, [r.source]: [r, ...prev[r.source]].slice(0, LIMIT) }));
      setSummary((prev) => {
        const cur = (prev && prev[r.source]) || { total: 0, last_hour: 0, last_at: null };
        return { ...prev, [r.source]: { total: cur.total + 1, last_hour: cur.last_hour + 1, last_at: r.received_at } };
      });
    };
    socket.on('telemetry:new', onNew);
    return () => socket.off('telemetry:new', onNew);
  }, [socket, code]);

  return (
    <section className="panel px-5 py-5" aria-labelledby="telemetry-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="telemetry-title" className="section-title flex items-center gap-2">
            <Database size={20} aria-hidden="true" /> Dữ liệu đã lưu trong database
          </h2>
          <p className="text-sm text-muted-foreground">
            Cùng một đai gửi đồng thời qua 2 giao thức. Mỗi bản ghi ghi rõ nguồn (collection <span className="num">telemetry</span>, trường <span className="num">source</span>).
          </p>
        </div>
        {error && <p className="text-sm text-alarm">{error}</p>}
      </div>
      <div className="mt-4 grid gap-6 xl:grid-cols-2">
        {SOURCES.map((s) => (
          <SourceColumn key={s.key} source={s} summary={summary && summary[s.key]} records={records[s.key]} now={now} />
        ))}
      </div>
    </section>
  );
}
