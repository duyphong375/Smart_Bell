import { useId, useState } from 'react';
import { cn } from '@/lib/utils';
import { Input } from './ui/input';
import { Label } from './ui/label';

const EMPTY = { code: '', full_name: '', phone: '', team: '', emergency_phone: '' };
const PHONE = /^\+?[\d\s.-]{9,15}$/;

function validate(v) {
  const errors = {};
  if (!v.code.trim()) errors.code = 'Nhập mã công nhân, ví dụ CN006';
  if (!v.full_name.trim()) errors.full_name = 'Nhập họ tên';
  if (v.phone.trim() && !PHONE.test(v.phone.trim())) errors.phone = 'Số điện thoại chưa đúng (9 đến 11 chữ số)';
  if (v.emergency_phone.trim() && !PHONE.test(v.emergency_phone.trim())) {
    errors.emergency_phone = 'Số điện thoại chưa đúng (9 đến 11 chữ số)';
  }
  return errors;
}

/**
 * Form thêm / sửa công nhân (dùng trong Modal)
 */
export default function WorkerForm({ id, initial, teams = [], onSubmit }) {
  const uid = useId();
  const [values, setValues] = useState(() => ({ ...EMPTY, ...clean(initial) }));
  const [errors, setErrors] = useState({});

  const set = (field) => (e) => {
    setValues((v) => ({ ...v, [field]: e.target.value }));
    if (errors[field]) setErrors((er) => ({ ...er, [field]: undefined }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const found = validate(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    onSubmit({
      code: values.code.trim().toUpperCase(),
      full_name: values.full_name.trim(),
      phone: values.phone.trim(),
      team: values.team.trim(),
      emergency_phone: values.emergency_phone.trim(),
    });
  };

  const field = (name, label, props = {}) => (
    <div className="grid gap-2">
      <Label htmlFor={`${uid}-${name}`}>{label}</Label>
      <Input
        id={`${uid}-${name}`}
        className={cn('h-10', errors[name] && 'border-alarm focus-visible:border-alarm')}
        value={values[name]}
        onChange={set(name)}
        aria-invalid={!!errors[name]}
        aria-describedby={errors[name] ? `${uid}-${name}-err` : undefined}
        {...props}
      />
      {errors[name] && <p id={`${uid}-${name}-err`} className="text-sm font-medium text-alarm">{errors[name]}</p>}
    </div>
  );

  return (
    <form id={id} onSubmit={handleSubmit} noValidate className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
      {field('code', 'Mã công nhân', { placeholder: 'CN006', autoComplete: 'off', 'data-autofocus': true })}
      {field('full_name', 'Họ tên', { placeholder: 'Nguyễn Văn Phúc', autoComplete: 'off' })}
      {field('phone', 'Số điện thoại', { type: 'tel', placeholder: '0901 234 567', inputMode: 'tel' })}
      <div className="grid gap-2">
        <Label htmlFor={`${uid}-team`}>Tổ đội</Label>
        <Input id={`${uid}-team`} className="h-10" list={`${uid}-teams`} value={values.team} onChange={set('team')} placeholder="Tổ 1 - Xây dựng" />
        <datalist id={`${uid}-teams`}>
          {teams.map((t) => <option key={t} value={t} />)}
        </datalist>
      </div>
      <div className="sm:col-span-2">
        {field('emergency_phone', 'Số điện thoại người thân', { type: 'tel', placeholder: 'Gọi số này khi công nhân gặp nạn', inputMode: 'tel' })}
      </div>
    </form>
  );
}

function clean(obj) {
  if (!obj) return {};
  const out = {};
  for (const k of Object.keys(EMPTY)) out[k] = obj[k] ?? '';
  return out;
}
