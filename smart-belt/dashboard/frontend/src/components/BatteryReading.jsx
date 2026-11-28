import { BatteryEmpty, BatteryFull, BatteryLow, BatteryMedium } from '@phosphor-icons/react';
import { cn } from '@/lib/utils';

/**
 * Mức pin: biểu tượng + %, "yếu" khi dưới 20%
 */
export default function BatteryReading({ value, size = 16, className = '' }) {
  if (value === null || value === undefined) {
    return (
      <span className={cn('inline-flex items-center gap-1.5 text-muted-foreground', className)}>
        <BatteryEmpty size={size} aria-hidden="true" />Chưa rõ
      </span>
    );
  }
  const Icon = value >= 70 ? BatteryFull : value >= 30 ? BatteryMedium : value > 0 ? BatteryLow : BatteryEmpty;
  const low = value < 20;
  return (
    <span className={cn('inline-flex items-center gap-1.5', low && 'text-alarm', className)} title={`Pin ${value}%`}>
      <Icon size={size} weight={low ? 'bold' : 'regular'} aria-hidden="true" />
      <span className="num">{value}%</span>
      {low && <span className="font-medium">yếu</span>}
    </span>
  );
}
