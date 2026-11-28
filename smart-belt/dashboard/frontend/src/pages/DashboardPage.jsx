import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ArrowRight, Crosshair, PencilSimple, Phone, Siren, SpeakerHigh, SpeakerSlash, Timer, Trash, User,
} from '@phosphor-icons/react';
import LiveMap from '../components/LiveMap';
import SignalChart from '../components/SignalChart';
import PeakAiChart from '../components/PeakAiChart';
import TelemetryPanel from '../components/TelemetryPanel';
import AxisReadout from '../components/AxisReadout';
import GpsBadge from '../components/GpsBadge';
import Modal from '../components/Modal';
import DeleteAlertDialog from '../components/DeleteAlertDialog';
import WorkerForm from '../components/WorkerForm';
import { AlertStatusBadge, DeviceStatusBadge } from '../components/StatusBadge';
import { Button } from '../components/ui/button';
import { Label } from '../components/ui/label';
import { Skeleton } from '../components/ui/skeleton';
import { Switch } from '../components/ui/switch';
import { useDevices } from '../hooks/useDevices';
import { useWorkers } from '../hooks/useWorkers';
import { useNow } from '../hooks/useNow';
import { useAlerts } from '../context/AlertContext';
import { useRealtime } from '../context/RealtimeContext';
import { getAlerts } from '../services/alertService';
import { errorMessage } from '../services/api';
import { ACCEL, GYRO } from '../lib/axes';
import { ALERT_TYPES, stateOf } from '../lib/states';
import { formatDateTime, formatPhone, formatTime, telHref, timeAgo } from '../lib/format';

const PRIMARY_CODE = 'BELT-000001';

function Fact({ label, children }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium">{children}</dd>
    </div>
  );
}

function FallDetectedBanner({ code, cancelDeadlineAt }) {
  const now = useNow(1000);
  const remainingSec = cancelDeadlineAt
    ? Math.max(0, Math.ceil((cancelDeadlineAt - now) / 1000))
    : null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-caution bg-caution px-5 py-3 text-caution-foreground shadow-panel">
      <div className="flex items-center gap-3">
        <Timer size={22} weight="bold" className="shrink-0" aria-hidden="true" />
        <div>
          <p className="font-semibold">Phát hiện nghi ngã trên {code}</p>
          <p className="text-sm opacity-90">
            Còi trên đai đang kêu — chờ người dùng bấm nút tự hủy
            {remainingSec !== null ? <> (<span className="num font-bold">còn {remainingSec} giây</span>)</> : ''}.
          </p>
        </div>
      </div>
    </div>
  );
}

function PendingStrip({ alerts, onOpen }) {
  const now = useNow(1000);
  if (alerts.length === 0) return null;
  return (
    <section aria-label="Cảnh báo chưa xử lý" className="space-y-2">
      {alerts.map((a) => {
        const phone = a.worker && (a.worker.emergency_phone || a.worker.phone);
        return (
          <div key={a.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg bg-alarm px-5 py-3.5 text-alarm-foreground shadow-float">
            <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
              <p className="condensed text-2xl font-bold leading-tight">
                {a.worker ? a.worker.full_name : PRIMARY_CODE}
              </p>
              <p className="text-sm text-alarm-foreground/90">
                {ALERT_TYPES[a.type]} lúc <span className="num">{formatTime(a.createdAt)}</span>, {timeAgo(a.createdAt, now).toLowerCase()}
              </p>
            </div>
            {phone && (
              <a href={telHref(phone)} className="num flex items-center gap-2 text-lg font-medium underline decoration-alarm-foreground/40 underline-offset-4 hover:decoration-alarm-foreground">
                <Phone size={18} weight="fill" aria-hidden="true" />
                {formatPhone(phone)}
              </a>
            )}
            <Button variant="inverse" onClick={() => onOpen(a.id)}>Xem và xử lý</Button>
          </div>
        );
      })}
    </section>
  );
}

function SensorStatusCard({ device, isOffline }) {
  const { sensor: sensorMap } = useRealtime();
  const now = useNow(1000);
  const sensor = sensorMap[device.code] || null;
  const sensorFresh = sensor && now - sensor.at < 5000;
  const fallPct = sensorFresh && sensor.fallProbability !== null && sensor.fallProbability !== undefined
    ? Math.round(Math.max(0, Math.min(1, sensor.fallProbability)) * 100)
    : null;
  const hasPosition = device.last_lat !== null && device.last_lat !== undefined;
  const worker = device.worker;

  return (
    <section className="panel space-y-5 px-5 py-5" aria-labelledby="sensor-title">
      <div>
        <h2 id="sensor-title" className="section-title">Cảm biến &amp; Trạng thái</h2>
        <p className="text-sm text-muted-foreground">
          {sensorFresh ? <>Cập nhật <span className="num">{formatTime(sensor.at)}</span></> : 'Chờ tín hiệu cảm biến mới từ đai'}
        </p>
      </div>
      <AxisReadout sample={sensorFresh ? sensor.latest : null} />

      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 border-t pt-4">
        <Fact label="Đỉnh gia tốc (1 s)">
          {sensorFresh ? <span className="num">{sensor.peakG.toFixed(2)} g</span> : '-'}
        </Fact>
        <Fact label="Khả năng ngã (AI)">
          {fallPct !== null ? <span className="num">{fallPct}%</span> : 'Chờ đủ 3 giây dữ liệu'}
        </Fact>
        <Fact label="Trạng thái kết nối">{isOffline ? timeAgo(device.last_seen_at, now) : 'Đang gửi dữ liệu'}</Fact>
        <Fact label="Vị trí GPS">
          {hasPosition
            ? <span className="num text-sm">{Number(device.last_lat).toFixed(6)}, {Number(device.last_lng).toFixed(6)}</span>
            : 'Chưa bắt được GPS'}
        </Fact>
        <Fact label="Tín hiệu GPS"><GpsBadge device={device} now={now} showDetail /></Fact>
        <Fact label="Người dùng">
          <span className="inline-flex items-center gap-1.5">
            <User size={14} aria-hidden="true" />
            {worker ? worker.full_name : 'Chưa thiết lập'}
          </span>
        </Fact>
        <Fact label="SĐT người thân">
          {worker && worker.emergency_phone
            ? <a href={telHref(worker.emergency_phone)} className="num underline">{formatPhone(worker.emergency_phone)}</a>
            : <span className="text-muted-foreground">Chưa có</span>}
        </Fact>
      </dl>
    </section>
  );
}

function LiveChartsSection({ code }) {
  const { sensor: sensorMap } = useRealtime();
  const now = useNow(1000);
  const sensor = sensorMap[code] || null;
  const sensorFresh = sensor && now - sensor.at < 5000;
  const history = sensor ? sensor.history.filter((p) => now - p.t <= 10500) : [];
  const metricsHistory = sensor && Array.isArray(sensor.metricsHistory)
    ? sensor.metricsHistory.filter((m) => now - m.t <= 60500)
    : [];

  return (
    <section className="panel space-y-6 px-5 py-5" aria-label="Biểu đồ cảm biến">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <h2 className="section-title">Đồ thị cảm biến thời gian thực</h2>
        <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
          <span className={`h-2 w-2 rounded-full ${sensorFresh ? 'animate-pulse bg-safe' : 'bg-offline'}`} aria-hidden="true" />
          {sensorFresh ? 'Đang cập nhật liên tục (50 Hz)' : 'Chờ gói dữ liệu tiếp theo'}
        </span>
      </div>
      <div className="grid gap-8 xl:grid-cols-2">
        <SignalChart history={history} config={ACCEL} />
        <SignalChart history={history} config={GYRO} />
      </div>
      <div className="border-t pt-5">
        <PeakAiChart metrics={metricsHistory} now={now} />
      </div>
    </section>
  );
}

function RecentAlertsSection({ code }) {
  const { version, inspect, remove } = useAlerts();
  const [recent, setRecent] = useState([]);
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let active = true;
    getAlerts({ code, limit: 5 })
      .then((rows) => { if (active) setRecent(rows); })
      .catch(() => {})
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [code, version]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await remove(deleteTarget.id);
      setDeleteTarget(null);
      toast.success('Đã xóa cảnh báo');
    } catch (err) {
      toast.error(errorMessage(err, 'Không xóa được cảnh báo'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className="panel px-5 py-5" aria-labelledby="recent-alerts-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="recent-alerts-title" className="section-title flex items-center gap-2">
            <Siren size={20} aria-hidden="true" /> Lịch sử cảnh báo gần đây
          </h2>
          <p className="text-sm text-muted-foreground">
            5 bản ghi mới nhất của đai <span className="num">{code}</span>.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/alerts">
            Xem tất cả lịch sử <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </div>

      <div className="mt-4 overflow-x-auto rounded-md border">
        <table className="w-full min-w-[600px] text-left text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Thời gian</th>
              <th scope="col" className="px-3 py-2 font-medium">Loại</th>
              <th scope="col" className="px-3 py-2 font-medium">AI / GPS</th>
              <th scope="col" className="px-3 py-2 font-medium">Ghi chú</th>
              <th scope="col" className="px-3 py-2 font-medium">Trạng thái</th>
              <th scope="col" className="w-12 px-3 py-2 text-right font-medium">Xóa</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="px-3 py-5 text-center text-muted-foreground">Đang tải lịch sử…</td>
              </tr>
            ) : recent.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">Chưa có lịch sử cảnh báo nào.</td>
              </tr>
            ) : recent.map((a) => (
              <tr
                key={a.id}
                className="border-t transition-colors hover:bg-muted/40"
              >
                <td className="num whitespace-nowrap px-3 py-2 text-muted-foreground">{formatDateTime(a.createdAt)}</td>
                <td className="px-3 py-2 font-medium">{ALERT_TYPES[a.type] || a.type}</td>
                <td className="num whitespace-nowrap px-3 py-2 text-xs text-muted-foreground">
                  {a.probability != null ? `AI ${Math.round(a.probability * 100)}%` : 'SOS'}
                  {a.lat != null && a.lng != null ? ` · ${Number(a.lat).toFixed(4)}, ${Number(a.lng).toFixed(4)}` : ''}
                </td>
                <td className="max-w-[220px] truncate px-3 py-2 text-muted-foreground">{a.note || '-'}</td>
                <td className="px-3 py-2">
                  {a.status === 'PENDING' ? (
                    <button type="button" onClick={() => inspect(a.id)} className="hover:opacity-80">
                      <AlertStatusBadge status={a.status} />
                    </button>
                  ) : (
                    <AlertStatusBadge status={a.status} />
                  )}
                </td>
                <td className="px-3 py-2 text-right">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-destructive"
                    aria-label="Xóa cảnh báo"
                    onClick={() => setDeleteTarget(a)}
                  >
                    <Trash size={15} aria-hidden="true" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <DeleteAlertDialog
        alert={deleteTarget}
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </section>
  );
}

export default function DashboardPage() {
  const { devices, loading, error, reload, sendCommand, assign } = useDevices();
  const { create: createWorker, update: updateWorker, reload: reloadWorkers } = useWorkers();
  const { pending, inspect } = useAlerts();
  const [follow, setFollow] = useState(true);
  const [recenter, setRecenter] = useState(0);
  const [cmdBusy, setCmdBusy] = useState(false);
  const [editingWorker, setEditingWorker] = useState(false);
  const [savingWorker, setSavingWorker] = useState(false);

  const device = devices.find((d) => d.code === PRIMARY_CODE) || devices[0] || null;
  const targetAlerts = pending.filter((a) => !a.device || a.device.code === (device ? device.code : PRIMARY_CODE));

  if (loading) {
    return (
      <div className="space-y-5" aria-busy="true">
        <Skeleton className="h-9 w-72" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Skeleton className="h-[440px] rounded-lg" />
          <Skeleton className="h-[440px] rounded-lg" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-lg rounded-lg border border-dashed px-6 py-10 text-center">
        <p>{error}</p>
        <Button variant="outline" className="mt-4" onClick={reload}>Thử lại</Button>
      </div>
    );
  }

  if (!device) {
    return (
      <div className="mx-auto max-w-lg rounded-lg border border-dashed px-6 py-10 text-center">
        <p className="section-title">Chưa có thiết bị {PRIMARY_CODE}</p>
        <p className="mt-1 text-sm text-muted-foreground">Khởi động lại backend để tự tạo thiết bị mặc định.</p>
        <Button variant="outline" className="mt-4" onClick={reload}>Tải lại</Button>
      </div>
    );
  }

  const state = stateOf(device);
  const isOffline = state === 'OFFLINE';
  const worker = device.worker;
  const hasPosition = device.last_lat !== null && device.last_lat !== undefined;
  const callNumber = worker && (worker.emergency_phone || worker.phone);

  const handleCmd = async (cmd) => {
    setCmdBusy(true);
    try {
      await sendCommand(device.id, cmd);
      toast.success(cmd === 'BUZZER_ON' ? `Đã gửi lệnh bật còi tới ${device.code}` : `Đã gửi lệnh tắt còi tới ${device.code}`);
    } catch (err) {
      toast.error(errorMessage(err, 'Không gửi được lệnh xuống đai'));
    } finally {
      setCmdBusy(false);
    }
  };

  const handleSaveWorker = async (data) => {
    setSavingWorker(true);
    try {
      if (worker) {
        await updateWorker(worker.id, data);
      } else {
        const created = await createWorker(data);
        await assign(device.id, created.id);
      }
      await Promise.all([reload(), reloadWorkers()]);
      toast.success('Đã cập nhật thông tin người sử dụng');
      setEditingWorker(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSavingWorker(false);
    }
  };

  return (
    <div className="space-y-5">
      {state === 'FALL_DETECTED' && (
        <FallDetectedBanner code={device.code} cancelDeadlineAt={device.cancelDeadlineAt} />
      )}

      <PendingStrip alerts={targetAlerts} onOpen={inspect} />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="page-title">{worker ? worker.full_name : device.code}</h1>
            <DeviceStatusBadge state={state} className="text-sm" />
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span className="num font-medium text-foreground">{device.code}</span>
            {worker && worker.code && <span className="num">Mã: {worker.code}</span>}
            {worker && worker.team && <span>{worker.team}</span>}
            {worker && worker.phone && (
              <span>SĐT: <a href={telHref(worker.phone)} className="num hover:underline">{formatPhone(worker.phone)}</a></span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditingWorker(true)}>
            <PencilSimple aria-hidden="true" />
            {worker ? 'Sửa người dùng' : 'Thêm người dùng'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={isOffline || cmdBusy}
            onClick={() => handleCmd('BUZZER_ON')}
            title={isOffline ? 'Đai đang mất kết nối' : 'Phát còi kiểm tra trên đai qua MQTT'}
          >
            <SpeakerHigh aria-hidden="true" /> Thử còi
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={isOffline || cmdBusy}
            onClick={() => handleCmd('BUZZER_OFF')}
            title={isOffline ? 'Đai đang mất kết nối' : 'Tắt còi trên đai qua MQTT'}
          >
            <SpeakerSlash aria-hidden="true" /> Tắt còi
          </Button>
          {callNumber && (
            <Button asChild size="sm">
              <a href={telHref(callNumber)}>
                <Phone weight="fill" aria-hidden="true" />
                {worker.emergency_phone ? 'Gọi người thân' : 'Gọi người dùng'}
                <span className="num">{formatPhone(callNumber)}</span>
              </a>
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <LiveMap
          devices={[device]}
          selectedCode={device.code}
          follow={follow}
          recenterSignal={recenter}
          showDetailLink={false}
          className="panel h-[380px] lg:h-[480px]"
        >
          {hasPosition && (
            <div className="absolute right-3 top-3 z-[500] flex items-center gap-3 rounded-md border bg-card/95 py-1.5 pl-3 pr-1.5 shadow-float backdrop-blur">
              <div className="flex items-center gap-2">
                <Switch id="follow" checked={follow} onCheckedChange={setFollow} />
                <Label htmlFor="follow" className="cursor-pointer text-sm font-normal">Bám theo</Label>
              </div>
              <Button size="sm" onClick={() => setRecenter((n) => n + 1)}>
                <Crosshair aria-hidden="true" /> Về vị trí hiện tại
              </Button>
            </div>
          )}
        </LiveMap>

        <SensorStatusCard device={device} isOffline={isOffline} />
      </div>

      <LiveChartsSection code={device.code} />

      <TelemetryPanel code={device.code} />

      <RecentAlertsSection code={device.code} />

      <Modal
        open={editingWorker}
        onClose={savingWorker ? undefined : () => setEditingWorker(false)}
        title={`Thông tin người dùng ${device.code}`}
        width="max-w-2xl"
        footer={(
          <>
            <Button variant="outline" onClick={() => setEditingWorker(false)} disabled={savingWorker}>Huỷ</Button>
            <Button type="submit" form="primary-worker-form" disabled={savingWorker}>
              {savingWorker ? 'Đang lưu…' : 'Lưu thông tin'}
            </Button>
          </>
        )}
      >
        <WorkerForm
          id="primary-worker-form"
          initial={worker || { code: 'CN001', full_name: 'Nguyễn Phước Bảo Minh' }}
          onSubmit={handleSaveWorker}
        />
      </Modal>
    </div>
  );
}
