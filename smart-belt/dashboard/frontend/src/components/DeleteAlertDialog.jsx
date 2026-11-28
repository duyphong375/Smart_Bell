import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from './ui/alert-dialog';
import { buttonVariants } from './ui/button';
import { formatDateTime } from '../lib/format';
import { ALERT_TYPES } from '../lib/states';

/**
 * Hộp thoại xác nhận xóa 1 bản ghi cảnh báo (dùng chung cho Giám sát & Lịch sử cảnh báo)
 */
export default function DeleteAlertDialog({ alert, busy, onClose, onConfirm }) {
  return (
    <AlertDialog open={Boolean(alert)} onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Xóa cảnh báo này?</AlertDialogTitle>
          <AlertDialogDescription>
            {alert && (
              <>
                Bản ghi <strong>{ALERT_TYPES[alert.type] || alert.type}</strong> lúc{' '}
                <span className="num">{formatDateTime(alert.createdAt)}</span> sẽ bị xóa vĩnh viễn khỏi cơ sở dữ liệu.
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Hủy</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => { e.preventDefault(); onConfirm(); }}
            disabled={busy}
            className={buttonVariants({ variant: 'destructive' })}
          >
            {busy ? 'Đang xóa…' : 'Xóa'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
