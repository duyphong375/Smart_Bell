import { useEffect, useId, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { toast } from 'sonner';
import { BellSlash, MapPin, Phone, Siren } from '@phosphor-icons/react';
import { useAlerts } from '../context/AlertContext';
import { errorMessage } from '../services/api';
import { formatPhone, formatTime, shortName, telHref, timeAgo } from '../lib/format';
import { useNow } from '../hooks/useNow';
import { PointMap } from './LiveMap';
import { Button } from './ui/button';
import { Label } from './ui/label';
import { Textarea } from './ui/textarea';

/**
 * Popup toàn cục khi có alert:new (docs/02 §11.3): ai, ở đâu, gọi ai.
 * Chuông kêu tới khi bấm "Đã xử lý" hoặc "Tắt chuông". Esc = tắt chuông, không đóng mất cảnh báo.
 */
export default function AlertPopup() {
  const { popupAlert: alert, isRinging, queuedCount, soundReady, silence, resolve } = useAlerts();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const callRef = useRef(null);
  const noteId = useId();
  const now = useNow(5000);

  const alertId = alert ? alert.id : null;

  useEffect(() => {
    setNote('');
  }, [alertId]);

  if (!alert) return null;

  const worker = alert.worker;
  const device = alert.device;
  const isFall = alert.type === 'FALL';
  const hasPosition = alert.lat !== null && alert.lat !== undefined && alert.lng !== null && alert.lng !== undefined;
  const callNumber = worker && (worker.emergency_phone || worker.phone);

  const handleResolve = async () => {
    setBusy(true);
    try {
      await resolve(alert.id, note.trim() || null);
      toast.success(`Đã xử lý cảnh báo của ${worker ? worker.full_name : device ? device.code : 'đai'}`);
    } catch (err) {
      toast.error(errorMessage(err, 'Không lưu được, thử lại'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogPrimitive.Root open>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[1100] bg-[hsl(var(--shadow)/0.6)] backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <div className="fixed inset-0 z-[1100] overflow-y-auto px-4 py-8 sm:py-12">
          <DialogPrimitive.Content
            role="alertdialog"
            className="relative mx-auto w-full max-w-3xl overflow-hidden rounded-lg border border-alarm bg-card shadow-float data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-4"
            onOpenAutoFocus={(e) => {
              if (callRef.current) {
                e.preventDefault();
                callRef.current.focus();
              }
            }}
            onEscapeKeyDown={(e) => {
              e.preventDefault();
              silence(alert.id);
            }}
            onPointerDownOutside={(e) => e.preventDefault()}
            onInteractOutside={(e) => e.preventDefault()}
          >
            <header className="bg-alarm px-6 pb-5 pt-5 text-alarm-foreground sm:px-7">
              <p className="flex items-center gap-2 text-sm font-medium">
                <Siren size={18} weight="bold" aria-hidden="true" />
                {isFall ? 'Té ngã, công nhân không tự hủy' : 'SOS, công nhân bấm nút cứu hộ'}
                <span className="num ml-auto font-normal text-alarm-foreground/80">
                  {formatTime(alert.createdAt)}, {timeAgo(alert.createdAt, now).toLowerCase()}
                </span>
              </p>
              <DialogPrimitive.Title className="condensed mt-3 text-4xl font-bold leading-[1.05] tracking-[-0.02em] sm:text-5xl">
                {worker ? worker.full_name : 'Đai chưa gán công nhân'}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-2 text-alarm-foreground/85">
                {[worker && worker.team, device && `Đai ${device.code}`].filter(Boolean).join(', ')}
                {isFall && alert.probability !== null && alert.probability !== undefined && `. AI chắc chắn ${Math.round(alert.probability * 100)}%`}
              </DialogPrimitive.Description>
            </header>

            <div className="grid md:grid-cols-[1.1fr_1fr]">
              <div className="flex flex-col gap-5 px-6 py-6 sm:px-7">
                {callNumber ? (
                  <a
                    ref={callRef}
                    href={telHref(callNumber)}
                    className="group flex items-center gap-4 rounded-md border border-foreground/15 bg-background px-4 py-3 transition-colors hover:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-foreground text-background">
                      <Phone size={22} weight="fill" aria-hidden="true" />
                    </span>
                    <span>
                      <span className="block text-sm text-muted-foreground">
                        {worker.emergency_phone ? `Gọi người thân của ${shortName(worker.full_name)}` : `Gọi ${shortName(worker.full_name)}`}
                      </span>
                      <span className="num text-2xl font-medium leading-tight group-hover:underline">
                        {formatPhone(callNumber)}
                      </span>
                    </span>
                  </a>
                ) : (
                  <p className="rounded-md border border-dashed px-4 py-3 text-sm">Chưa có số điện thoại. Bấm "Sửa người dùng" ở trang Giám sát để cập nhật.</p>
                )}
                {worker && worker.emergency_phone && worker.phone && (
                  <p className="-mt-2 text-sm text-muted-foreground">
                    Máy công nhân: <a className="num font-medium text-foreground underline" href={telHref(worker.phone)}>{formatPhone(worker.phone)}</a>
                  </p>
                )}

                <div className="grid gap-2">
                  <Label htmlFor={noteId}>Ghi chú xử lý</Label>
                  <Textarea
                    id={noteId}
                    rows={2}
                    maxLength={255}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Ví dụ: đã đưa đi sơ cứu, trượt chân nhẹ"
                    className="resize-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button size="lg" onClick={handleResolve} disabled={busy}>
                    {busy ? 'Đang lưu…' : 'Đã xử lý'}
                  </Button>
                  <Button size="lg" variant="outline" onClick={() => silence(alert.id)} disabled={busy}>
                    {isRinging && <BellSlash aria-hidden="true" />}
                    {isRinging ? 'Tắt chuông, xử lý sau' : 'Đóng'}
                  </Button>
                </div>

                {isRinging && !soundReady && (
                  <p className="text-sm text-muted-foreground">Trình duyệt đang chặn âm thanh. Bấm bất kỳ đâu trên trang để bật chuông.</p>
                )}
                {queuedCount > 0 && (
                  <p className="text-sm font-semibold text-alarm">Còn {queuedCount} cảnh báo mới khác đang chờ.</p>
                )}
              </div>

              <div className="min-h-[260px] border-t bg-muted p-2 md:border-l md:border-t-0">
                {hasPosition ? (
                  <PointMap
                    key={alert.id}
                    lat={alert.lat}
                    lng={alert.lng}
                    label={worker ? shortName(worker.full_name) : device ? device.code : 'Vị trí'}
                    className="h-full min-h-[260px] rounded-md"
                  />
                ) : (
                  <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2 px-6 text-center text-sm text-muted-foreground">
                    <MapPin size={28} aria-hidden="true" />
                    <p>Chưa có vị trí. Đai chưa bắt được GPS (trong nhà, tầng hầm) và chưa có vị trí cuối.</p>
                  </div>
                )}
              </div>
            </div>
          </DialogPrimitive.Content>
        </div>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
