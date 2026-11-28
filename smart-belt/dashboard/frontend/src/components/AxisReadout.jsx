import { ACCEL, AXES, GYRO, formatAxis } from '../lib/axes';

function Swatch({ color }) {
  return <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: color }} aria-hidden="true" />;
}

/**
 * Bảng giá trị tức thời X/Y/Z của gia tốc và con quay
 */
export default function AxisReadout({ sample }) {
  const rows = [
    { ...ACCEL, name: 'Gia tốc' },
    { ...GYRO, name: 'Con quay' },
  ];
  return (
    <table className="w-full text-left">
      <caption className="sr-only">Giá trị cảm biến mới nhất</caption>
      <thead>
        <tr className="text-xs text-muted-foreground">
          <th scope="col" className="pb-2 pr-3 font-medium"><span className="sr-only">Cảm biến</span></th>
          {AXES.map((a) => (
            <th key={a.key} scope="col" className="pb-2 pr-3 text-right font-medium">
              <span className="inline-flex items-center gap-1.5"><Swatch color={a.color} />{a.label}</span>
            </th>
          ))}
          <th scope="col" className="pb-2 font-medium"><span className="sr-only">Đơn vị</span></th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.name} className="border-t">
            <th scope="row" className="py-2.5 pr-3 font-medium">{r.name}</th>
            {r.channels.map((ch) => (
              <td key={ch} className="num py-2.5 pr-3 text-right text-2xl font-medium">
                {sample ? formatAxis(sample[ch], r.digits) : '-'}
              </td>
            ))}
            <td className="py-2.5 text-sm text-muted-foreground">{r.unit}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Dạng gọn trong bảng danh sách: X +0.02  Y −0.98  Z +0.10 g
 */
export function AxisInline({ sample }) {
  if (!sample) return null;
  return (
    <span className="num inline-flex items-baseline gap-x-2.5 whitespace-nowrap text-[13px]">
      {AXES.map((a, i) => (
        <span key={a.key} className="inline-flex items-center gap-1">
          <Swatch color={a.color} />
          <span className="text-muted-foreground">{a.label}</span>
          <span>{formatAxis(sample[ACCEL.channels[i]], 2)}</span>
        </span>
      ))}
      <span className="text-muted-foreground">g</span>
    </span>
  );
}
