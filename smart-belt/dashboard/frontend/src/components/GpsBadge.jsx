import { GpsFix, GpsSlash, MapPin } from '@phosphor-icons/react';
import { cn } from '@/lib/utils';
import { gpsStatus } from '../lib/gps';

const TONES = {
  live: 'text-foreground',
  stale: 'text-muted-foreground',
  none: 'text-muted-foreground',
};
const ICONS = { live: GpsFix, stale: MapPin, none: GpsSlash };

/**
 * Tình trạng GPS: "7 vệ tinh" / "Mất GPS" (kèm giờ vị trí cuối) / "Chưa có vị trí"
 * showDetail: in thêm dòng chi tiết bên dưới (bảng, trang chi tiết)
 */
export default function GpsBadge({ device, now, showDetail = false }) {
  const s = gpsStatus(device, now);
  const Icon = ICONS[s.kind];
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap text-sm', TONES[s.kind])} title={s.detail}>
        <Icon size={15} weight={s.kind === 'live' ? 'bold' : 'regular'} aria-hidden="true" />
        {s.label}
      </span>
      {showDetail && <span className="text-xs text-muted-foreground">{s.detail}</span>}
    </span>
  );
}
