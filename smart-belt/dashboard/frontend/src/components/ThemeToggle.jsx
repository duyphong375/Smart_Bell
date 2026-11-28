import { Moon, Sun } from '@phosphor-icons/react';
import { useTheme } from '../context/ThemeContext';
import { Button } from './ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';

/**
 * Nút chuyển nhanh nền Sáng / Tối 1 chạm (hiển thị trực tiếp trên Top Bar và trang Đăng nhập).
 */
export default function ThemeToggle({ showLabel = false, className = '' }) {
  const { resolved, setTheme } = useTheme();
  const isDark = resolved === 'dark';
  const next = isDark ? 'light' : 'dark';
  const label = isDark ? 'Chuyển sang nền sáng' : 'Chuyển sang nền tối';

  const button = (
    <Button
      type="button"
      variant="ghost"
      size={showLabel ? 'sm' : 'icon-sm'}
      onClick={() => setTheme(next)}
      aria-label={label}
      className={className}
    >
      {isDark ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
      {showLabel && <span>{isDark ? 'Nền sáng' : 'Nền tối'}</span>}
    </Button>
  );

  if (showLabel) return button;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
