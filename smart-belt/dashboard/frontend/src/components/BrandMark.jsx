/**
 * Dấu nhận diện: dải đai lưng (xanh an toàn) cắt ngang ô mực, khoá đai ở giữa
 */
export default function BrandMark({ className = 'h-7 w-7' }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="8" className="fill-foreground" />
      <rect x="5" y="13" width="22" height="6" rx="1.5" className="fill-safe" />
      <rect x="13.5" y="11" width="5" height="10" rx="1.5" className="fill-background" />
    </svg>
  );
}
