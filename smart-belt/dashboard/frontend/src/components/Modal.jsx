import { cn } from '@/lib/utils';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from './ui/dialog';

/**
 * Hộp thoại (shadcn Dialog). onClose = undefined khi đang lưu → không cho đóng.
 * Phần tử có data-autofocus được focus khi mở.
 */
export default function Modal({ open, onClose, title, description, children, footer, width = 'max-w-lg' }) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && onClose) onClose(); }}>
      <DialogContent
        className={cn(width)}
        onOpenAutoFocus={(e) => {
          const target = e.currentTarget.querySelector('[data-autofocus]');
          if (target) {
            e.preventDefault();
            target.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description
            ? <DialogDescription>{description}</DialogDescription>
            : <DialogDescription className="sr-only">{title}</DialogDescription>}
        </DialogHeader>
        <div>{children}</div>
        {footer && <DialogFooter>{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}
