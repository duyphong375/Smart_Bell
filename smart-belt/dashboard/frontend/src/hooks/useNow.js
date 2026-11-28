import { useEffect, useState } from 'react';

/**
 * Thời gian hiện tại, cập nhật định kỳ (đồng hồ, "x giây trước")
 */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
