import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  ChartBar, DownloadSimple, MagnifyingGlass, MapPin, Trash, X,
} from '@phosphor-icons/react';
import Modal from '../components/Modal';
import DeleteAlertDialog from '../components/DeleteAlertDialog';
import { PointMap } from '../components/LiveMap';
import { AlertStatusBadge } from '../components/StatusBadge';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { Button, buttonVariants } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Skeleton } from '../components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs';
import { useAlertList } from '../hooks/useAlertList';
import { useAlerts } from '../context/AlertContext';
import { errorMessage } from '../services/api';
import { getAlertStats } from '../services/alertService';
import { downloadCsv } from '../lib/csv';
import { ALERT_STATUSES, ALERT_TYPES } from '../lib/states';
import { formatDateTime, formatPhone, shortName, telHref } from '../lib/format';

const COLS = 7;
const PRIMARY_CODE = 'BELT-000001';

function AlertDetail({ alert, onClose, onDelete }) {
  if (!alert) return null;
  const hasPosition = alert.lat !== null && alert.lat !== undefined && alert.lng !== null && alert.lng !== undefined;
  const worker = alert.worker;
  const rows = [
    ['Loại', ALERT_TYPES[alert.type]],
    ['Thời điểm', <span className="num">{formatDateTime(alert.createdAt)}</span>],
    ['Đai', <span className="num">{alert.device ? alert.device.code : PRIMARY_CODE}</span>],
    ['SĐT người dùng', worker && worker.phone && <a className="num underline" href={telHref(worker.phone)}>{formatPhone(worker.phone)}</a>],
    ['SĐT người thân', worker && worker.emergency_phone && <a className="num underline" href={telHref(worker.emergency_phone)}>{formatPhone(worker.emergency_phone)}</a>],
    ['AI chắc chắn', alert.probability !== null && alert.probability !== undefined && `${Math.round(alert.probability * 100)}%`],
    ['Tọa độ GPS', hasPosition && <span className="num">{Number(alert.lat).toFixed(6)}, {Number(alert.lng).toFixed(6)}</span>],
    ['Xử lý lúc', alert.resolved_at && <span className="num">{formatDateTime(alert.resolved_at)}</span>],
    ['Ghi chú', alert.note],
  ].filter(([, v]) => v);

  return (
    <Modal
      open
      onClose={onClose}
      title={worker ? worker.full_name : PRIMARY_CODE}
      width="max-w-2xl"
      footer={(
        <div className="flex w-full items-center justify-between gap-2">
          <Button variant="destructive" size="sm" onClick={() => onDelete(alert)}>
            <Trash aria-hidden="true" /> Xóa cảnh báo
          </Button>
          <Button variant="outline" onClick={onClose}>Đóng</Button>
        </div>
      )}
    >
      <div className="mb-4"><AlertStatusBadge status={alert.status} /></div>
      <div className="grid gap-5 sm:grid-cols-2">
        <dl className="space-y-3">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        {hasPosition ? (
          <PointMap
            lat={alert.lat}
            lng={alert.lng}
            label={worker ? shortName(worker.full_name) : PRIMARY_CODE}
            state={alert.status === 'PENDING' ? 'ALERT' : 'OFFLINE'}
            className="h-64 rounded-md border"
          />
        ) : (
          <div className="flex h-64 flex-col items-center justify-center gap-2 rounded-md border border-dashed px-6 text-center text-sm text-muted-foreground">
            <MapPin size={24} aria-hidden="true" />
            Không có vị trí: lúc xảy ra đai chưa bắt được GPS.
          </div>
        )}
      </div>
    </Modal>
  );
}

function StatsOverview({ stats, days, onDaysChange }) {
  if (!stats) return null;

  const maxDay = Math.max(1, ...stats.daily.map((d) => d.total));
  const cancelRate = stats.total > 0 ? Math.round((stats.byStatus.CANCELLED / stats.total) * 100) : 0;

  return (
    <section aria-label="Đồ thị thống kê cảnh báo" className="panel space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="section-title flex items-center gap-2">
          <ChartBar size={18} aria-hidden="true" />
          Đồ thị thống kê cảnh báo ({PRIMARY_CODE})
        </h2>
        <div className="flex gap-1" role="group" aria-label="Khoảng ngày thống kê">
          {[7, 14, 30].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => onDaysChange(d)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                days === d
                  ? 'border-foreground bg-foreground text-background'
                  : 'bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              {d} ngày
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-md border bg-background px-4 py-3">
          <p className="text-xs text-muted-foreground">Tổng cảnh báo</p>
          <p className="num mt-1 text-2xl font-medium">{stats.total}</p>
        </div>
        <div className="rounded-md border bg-background px-4 py-3">
          <p className="text-xs text-muted-foreground">Đã xử lý / Chờ</p>
          <p className="num mt-1 text-2xl font-medium">
            {stats.byStatus.RESOLVED}
            <span className="text-sm text-muted-foreground"> / {stats.byStatus.PENDING} chờ</span>
          </p>
        </div>
        <div className="rounded-md border bg-background px-4 py-3">
          <p className="text-xs text-muted-foreground">Té ngã (AI) / SOS</p>
          <p className="num mt-1 text-2xl font-medium">
            {stats.byType.FALL} <span className="text-sm text-muted-foreground">/ {stats.byType.SOS}</span>
          </p>
        </div>
        <div className="rounded-md border bg-background px-4 py-3">
          <p className="text-xs text-muted-foreground">Tự hủy báo nhầm</p>
          <p className="num mt-1 text-2xl font-medium">
            {stats.byStatus.CANCELLED} <span className="text-sm text-muted-foreground">({cancelRate}%)</span>
          </p>
        </div>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
          <span>Xu hướng {stats.days} ngày gần nhất</span>
          <span className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-[2px] bg-caution" /> Té ngã</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-[2px] bg-alarm" /> SOS</span>
          </span>
        </div>
        <div className="flex h-28 items-end gap-1.5 rounded-md border bg-background p-3">
          {stats.daily.map((d) => {
            const fallH = Math.round((d.FALL / maxDay) * 100);
            const sosH = Math.round((d.SOS / maxDay) * 100);
            const label = d.date.slice(5).replace('-', '/');
            return (
              <div key={d.date} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${label}: ${d.FALL} té ngã, ${d.SOS} SOS`}>
                <div className="flex w-full max-w-[24px] flex-1 flex-col justify-end gap-0.5">
                  {d.SOS > 0 && <div className="w-full rounded-t-[2px] bg-alarm" style={{ height: `${Math.max(8, sosH)}%` }} />}
                  {d.FALL > 0 && <div className="w-full rounded-t-[2px] bg-caution" style={{ height: `${Math.max(8, fallH)}%` }} />}
                  {d.total === 0 && <div className="h-[2px] w-full bg-muted" />}
                </div>
                {stats.days <= 14 && (
                  <span className="num text-[10px] text-muted-foreground">{label}</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export default function AlertsPage() {
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [statsDays, setStatsDays] = useState(7);
  const [stats, setStats] = useState(null);
  const [detail, setDetail] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const { alerts, loading, error, reload } = useAlertList({
    code: PRIMARY_CODE,
    status: status || undefined,
    type: type || undefined,
    q: search.trim() || undefined,
    from: fromDate || undefined,
    to: toDate || undefined,
    limit: 200,
  });
  const { inspect, remove, clearHistory, version } = useAlerts();

  useEffect(() => {
    let active = true;
    getAlertStats(statsDays, PRIMARY_CODE)
      .then((data) => { if (active) setStats(data); })
      .catch(() => {});
    return () => { active = false; };
  }, [statsDays, version]);

  const open = (a) => (a.status === 'PENDING' ? inspect(a.id) : setDetail(a));

  const hasFilters = Boolean(type || search.trim() || fromDate || toDate);
  const clearFilters = () => {
    setType('');
    setSearch('');
    setFromDate('');
    setToDate('');
  };

  const historyCount = stats ? stats.byStatus.RESOLVED + stats.byStatus.CANCELLED : 0;

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await remove(deleteTarget.id);
      if (detail && detail.id === deleteTarget.id) setDetail(null);
      setDeleteTarget(null);
      toast.success('Đã xóa cảnh báo khỏi lịch sử');
    } catch (err) {
      toast.error(errorMessage(err, 'Không xóa được cảnh báo'));
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmClearHistory = async () => {
    setDeleting(true);
    try {
      const targetStatus = status === 'RESOLVED' || status === 'CANCELLED' ? status : undefined;
      const res = await clearHistory({ code: PRIMARY_CODE, status: targetStatus });
      setConfirmClear(false);
      setDetail(null);
      toast.success(`Đã xóa ${res.deletedCount || 0} bản ghi lịch sử cảnh báo`);
    } catch (err) {
      toast.error(errorMessage(err, 'Không xóa được lịch sử'));
    } finally {
      setDeleting(false);
    }
  };

  const handleExportCsv = () => {
    downloadCsv(
      `canh-bao-${PRIMARY_CODE}-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Thời gian', 'Loại', 'Người dùng', 'Mã đai', 'SĐT người thân', 'Trạng thái', 'AI (%)', 'Vị trí GPS', 'Xử lý lúc', 'Ghi chú'],
      alerts.map((a) => [
        formatDateTime(a.createdAt),
        ALERT_TYPES[a.type] || a.type,
        a.worker ? a.worker.full_name : '',
        a.device ? a.device.code : PRIMARY_CODE,
        a.worker ? (a.worker.emergency_phone || '') : '',
        ALERT_STATUSES[a.status] || a.status,
        a.probability !== null && a.probability !== undefined ? Math.round(a.probability * 100) : '',
        a.lat != null && a.lng != null ? `${Number(a.lat).toFixed(6)}, ${Number(a.lng).toFixed(6)}` : '',
        a.resolved_at ? formatDateTime(a.resolved_at) : '',
        a.note || '',
      ]),
    );
    toast.success(`Đã xuất ${alerts.length} cảnh báo ra file CSV`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Lịch sử cảnh báo</h1>
          <p className="mt-1 text-muted-foreground">
            Toàn bộ lịch sử phát hiện ngã &amp; SOS của đai <span className="num">{PRIMARY_CODE}</span>. Bấm vào một dòng để xem vị trí và chi tiết xử lý.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={() => setConfirmClear(true)}
            disabled={historyCount === 0}
            title="Xóa các cảnh báo đã xử lý và tự hủy (giữ lại cảnh báo đang chờ)"
          >
            <Trash aria-hidden="true" />
            Xóa lịch sử
          </Button>
          <Button variant="outline" onClick={handleExportCsv} disabled={alerts.length === 0}>
            <DownloadSimple aria-hidden="true" />
            Xuất CSV
          </Button>
        </div>
      </div>

      <StatsOverview stats={stats} days={statsDays} onDaysChange={setStatsDays} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={status || 'ALL'} onValueChange={(v) => setStatus(v === 'ALL' ? '' : v)} className="max-w-full">
          <TabsList aria-label="Lọc trạng thái cảnh báo" className="max-w-full overflow-x-auto">
            <TabsTrigger value="ALL">
              Tất cả{stats ? <span className="num ml-1.5 text-xs opacity-70">({stats.total})</span> : null}
            </TabsTrigger>
            <TabsTrigger value="PENDING">
              Chưa xử lý{stats ? <span className="num ml-1.5 text-xs opacity-70">({stats.byStatus.PENDING})</span> : null}
            </TabsTrigger>
            <TabsTrigger value="RESOLVED">
              Đã xử lý{stats ? <span className="num ml-1.5 text-xs opacity-70">({stats.byStatus.RESOLVED})</span> : null}
            </TabsTrigger>
            <TabsTrigger value="CANCELLED">
              Tự hủy{stats ? <span className="num ml-1.5 text-xs opacity-70">({stats.byStatus.CANCELLED})</span> : null}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <MagnifyingGlass size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên, ghi chú…"
              aria-label="Tìm kiếm trong lịch sử cảnh báo"
              className="w-44 pl-8 sm:w-52"
            />
          </div>

          <Input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            aria-label="Từ ngày"
            title="Từ ngày"
            className="w-auto"
          />
          <Input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            aria-label="Đến ngày"
            title="Đến ngày"
            className="w-auto"
          />

          <select
            aria-label="Lọc loại cảnh báo"
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="h-9 rounded-md border border-input bg-card px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">Tất cả loại</option>
            <option value="FALL">Té ngã (AI)</option>
            <option value="SOS">SOS (Nút bấm)</option>
          </select>

          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              <X aria-hidden="true" /> Xóa lọc
            </Button>
          )}
        </div>
      </div>

      <div className="panel overflow-hidden">
        <Table className="min-w-[820px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Thời gian</TableHead>
              <TableHead>Loại</TableHead>
              <TableHead>Người dùng</TableHead>
              <TableHead>Vị trí / AI</TableHead>
              <TableHead>Ghi chú &amp; Xử lý</TableHead>
              <TableHead>Trạng thái</TableHead>
              <TableHead className="w-[70px] text-right">Thao tác</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 3 }, (_, i) => (
                <TableRow key={i} className="hover:bg-transparent">
                  {Array.from({ length: COLS }, (__, j) => <TableCell key={j}><Skeleton className="h-4 w-full max-w-[140px]" /></TableCell>)}
                </TableRow>
              ))
            ) : error ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={COLS} className="py-10 text-center">
                  {error} <Button variant="link" className="ml-2" onClick={reload}>Thử lại</Button>
                </TableCell>
              </TableRow>
            ) : alerts.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={COLS} className="py-12 text-center text-muted-foreground">
                  {status === 'PENDING' && !hasFilters ? 'Không có cảnh báo nào đang chờ.' : 'Chưa có bản ghi lịch sử nào khớp bộ lọc.'}
                </TableCell>
              </TableRow>
            ) : alerts.map((a) => {
              const hasPos = a.lat !== null && a.lat !== undefined && a.lng !== null && a.lng !== undefined;
              return (
                <TableRow
                  key={a.id}
                  tabIndex={0}
                  onClick={() => open(a)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(a); } }}
                  className="cursor-pointer focus-visible:bg-muted focus-visible:outline-none"
                >
                  <TableCell className="num whitespace-nowrap text-muted-foreground">{formatDateTime(a.createdAt)}</TableCell>
                  <TableCell className="font-medium">{ALERT_TYPES[a.type]}</TableCell>
                  <TableCell>
                    <span className="block font-medium">{a.worker ? a.worker.full_name : PRIMARY_CODE}</span>
                    <span className="num block text-xs text-muted-foreground">{a.device ? a.device.code : PRIMARY_CODE}</span>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {a.probability !== null && a.probability !== undefined && (
                      <span className="num block font-medium text-foreground">AI: {Math.round(a.probability * 100)}%</span>
                    )}
                    {hasPos ? (
                      <span className="num block">{Number(a.lat).toFixed(5)}, {Number(a.lng).toFixed(5)}</span>
                    ) : (
                      <span>Chưa có GPS</span>
                    )}
                  </TableCell>
                  <TableCell className="max-w-[240px]">
                    <span className="block truncate text-sm text-foreground">{a.note || '-'}</span>
                    {a.resolved_at && (
                      <span className="num block text-xs text-muted-foreground">Xử lý: {formatDateTime(a.resolved_at)}</span>
                    )}
                  </TableCell>
                  <TableCell><AlertStatusBadge status={a.status} /></TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-destructive"
                      aria-label="Xóa cảnh báo"
                      title="Xóa cảnh báo này"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteTarget(a);
                      }}
                    >
                      <Trash size={16} aria-hidden="true" />
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <AlertDetail
        alert={detail}
        onClose={() => setDetail(null)}
        onDelete={(a) => setDeleteTarget(a)}
      />

      <DeleteAlertDialog
        alert={deleteTarget}
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />

      <AlertDialog open={confirmClear} onOpenChange={(openDlg) => { if (!openDlg && !deleting) setConfirmClear(false); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa lịch sử cảnh báo?</AlertDialogTitle>
            <AlertDialogDescription>
              {status === 'RESOLVED' || status === 'CANCELLED'
                ? `Xóa toàn bộ các cảnh báo "${ALERT_STATUSES[status]}" của ${PRIMARY_CODE}. Hành động này không thể hoàn tác.`
                : `Xóa toàn bộ lịch sử đã xử lý và tự hủy (${historyCount} bản ghi) của ${PRIMARY_CODE}. Các cảnh báo chưa xử lý (nếu có) vẫn được giữ lại.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Hủy</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); handleConfirmClearHistory(); }}
              disabled={deleting}
              className={buttonVariants({ variant: 'destructive' })}
            >
              {deleting ? 'Đang xóa…' : 'Xóa lịch sử'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
