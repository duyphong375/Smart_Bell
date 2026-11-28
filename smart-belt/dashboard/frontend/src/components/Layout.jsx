import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { toast } from 'sonner';
import { Bell, BellRinging, BellSlash, Cpu, Pulse, Siren } from '@phosphor-icons/react';
import { useAlerts } from '../context/AlertContext';
import { useRealtime } from '../context/RealtimeContext';
import { getDashboardStatus } from '../services/dashboardService';
import { SITE_NAME } from '../lib/config';
import { cn } from '@/lib/utils';
import AlertPopup from './AlertPopup';
import BrandMark from './BrandMark';
import ThemeToggle from './ThemeToggle';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';

const NAV = [
  { to: '/', label: 'Giám sát', icon: Pulse, end: true },
  { to: '/alerts', label: 'Cảnh báo', icon: Siren },
];

/**
 * Khung giao diện basic cho 1 thiết bị (BELT-000001), không cần đăng nhập.
 */
export default function Layout() {
  const { pending, soundReady, ringingCount, unlockAndTest, inspect } = useAlerts();
  const { connected } = useRealtime();
  const [sysStatus, setSysStatus] = useState(null);
  const alarming = pending.length > 0;

  useEffect(() => {
    let active = true;
    const load = () => {
      getDashboardStatus()
        .then((data) => { if (active) setSysStatus(data); })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, 30000);
    return () => { active = false; clearInterval(timer); };
  }, [connected]);

  const handleBellClick = async () => {
    const ok = await unlockAndTest();
    if (pending.length > 0) {
      inspect(pending[0].id);
      return;
    }
    if (ok) {
      toast.success('Chuông báo động đã sẵn sàng.');
    } else {
      toast('Trình duyệt chưa cấp quyền âm thanh, hãy bấm lại.');
    }
  };

  const ai = sysStatus && sysStatus.ai;
  const aiLabel = !ai
    ? 'AI'
    : ai.mock
      ? 'AI: Ngưỡng 2.5g'
      : ai.status === 'ok'
        ? 'AI: ONNX'
        : 'AI: Dự phòng';

  const aiTitle = !ai
    ? 'Đang kiểm tra dịch vụ AI'
    : ai.mock
      ? 'AI_MOCK=true: đang dùng ngưỡng gia tốc 2.5 g'
      : ai.status === 'ok'
        ? `Mô hình ${ai.model || '1D-CNN'} đang hoạt động`
        : 'Không kết nối được dịch vụ AI (tạm dùng ngưỡng 2.5 g)';

  return (
    <div className="flex min-h-[100dvh] flex-col bg-background">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[1200] focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:shadow-float">
        Bỏ qua điều hướng
      </a>

      <header className={cn(
        'sticky top-0 z-[1000] border-b bg-card/90 backdrop-blur supports-[backdrop-filter]:bg-card/80',
        alarming && 'border-t-[3px] border-t-alarm',
      )}>
        <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-3 px-4 sm:gap-6 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandMark />
            <div className="min-w-0 leading-tight">
              <p className="flex items-center gap-2 truncate text-sm font-semibold tracking-[-0.01em]">
                <span>Smart Belt</span>
                <span className="num rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">BELT-000001</span>
              </p>
              <p className="hidden truncate text-xs text-muted-foreground sm:block">{SITE_NAME}</p>
            </div>
          </div>

          <nav aria-label="Chính" className="-mb-px flex h-full items-center gap-1">
            {NAV.map((item) => {
              const Icon = item.icon;
              const showBadge = item.to === '/alerts' && alarming;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) => cn(
                    'relative flex h-full shrink-0 items-center gap-2 px-2.5 text-sm font-medium transition-colors sm:px-3',
                    'after:absolute after:inset-x-2.5 after:bottom-0 after:h-0.5 after:rounded-full after:transition-colors',
                    isActive ? 'text-foreground after:bg-foreground' : 'text-muted-foreground after:bg-transparent hover:text-foreground',
                  )}
                >
                  <Icon size={17} weight="duotone" className="hidden sm:inline" aria-hidden="true" />
                  <span>{item.label}</span>
                  {showBadge && (
                    <span className="num rounded-sm bg-alarm px-1.5 text-xs font-semibold leading-5 text-alarm-foreground" aria-label={`${pending.length} chưa xử lý`}>
                      {pending.length}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            {ai && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="hidden items-center gap-1.5 rounded-md border bg-muted/50 px-2 py-1 text-xs text-muted-foreground lg:inline-flex">
                    <Cpu size={14} aria-hidden="true" />
                    <span>{aiLabel}</span>
                  </span>
                </TooltipTrigger>
                <TooltipContent>{aiTitle}</TooltipContent>
              </Tooltip>
            )}

            <span
              className="flex items-center gap-1.5 rounded-md border bg-muted/50 px-2 py-1 text-xs text-muted-foreground"
              role="status"
              title={connected ? 'Đang nhận dữ liệu realtime từ máy chủ' : 'Mất kết nối máy chủ, đang thử lại'}
            >
              <span className={cn('relative flex h-2 w-2 rounded-full', connected ? 'bg-safe' : 'bg-offline')} aria-hidden="true">
                {connected && <span className="absolute inset-0 animate-ping rounded-full bg-safe/60 [animation-duration:2.4s]" />}
              </span>
              <span className="hidden sm:inline">{connected ? 'Trực tuyến' : 'Mất kết nối'}</span>
            </span>

            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={handleBellClick}
                  className={cn(
                    'flex h-8 items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    ringingCount > 0
                      ? 'border-alarm bg-alarm text-alarm-foreground'
                      : soundReady
                        ? 'bg-background text-muted-foreground hover:bg-accent hover:text-foreground'
                        : 'border-caution bg-caution/20 text-foreground hover:bg-caution/30',
                  )}
                  aria-label={ringingCount > 0 ? 'Đang có cảnh báo kêu chuông, bấm để xem' : soundReady ? 'Chuông đã bật, bấm để thử tiếng' : 'Bấm để bật chuông báo động'}
                >
                  {ringingCount > 0
                    ? <BellRinging size={16} weight="fill" aria-hidden="true" />
                    : soundReady
                      ? <Bell size={16} aria-hidden="true" />
                      : <BellSlash size={16} aria-hidden="true" />}
                  {!soundReady && <span className="hidden md:inline">Bật chuông</span>}
                  {ringingCount > 0 && <span className="num font-semibold">{ringingCount}</span>}
                </button>
              </TooltipTrigger>
              <TooltipContent>
                {ringingCount > 0
                  ? `Có ${ringingCount} cảnh báo đang chờ, bấm để xử lý`
                  : soundReady
                    ? 'Chuông báo động đã bật (bấm để thử tiếng)'
                    : 'Trình duyệt đang chặn âm thanh — bấm để bật chuông'}
              </TooltipContent>
            </Tooltip>

            <ThemeToggle />
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-10 pt-5 sm:px-6 md:pt-6">
        <Outlet />
      </main>

      <AlertPopup />
    </div>
  );
}
