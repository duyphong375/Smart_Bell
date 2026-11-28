import { useCallback, useEffect, useState } from 'react';
import { getAlerts } from '../services/alertService';
import { errorMessage } from '../services/api';
import { useAlerts } from '../context/AlertContext';

/**
 * Danh sách cảnh báo cho trang Cảnh báo; tự tải lại khi có alert:new / alert:update.
 * @param {string|{status?:string,type?:string,from?:string,to?:string,q?:string,limit?:number}} filters
 */
export function useAlertList(filters) {
  const { version } = useAlerts();
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const filterKey = typeof filters === 'string' ? filters : JSON.stringify(filters || {});

  const reload = useCallback(async () => {
    try {
      const parsed = typeof filters === 'string' ? filters : JSON.parse(filterKey);
      setAlerts(await getAlerts(parsed));
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Không tải được danh sách cảnh báo'));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey]);

  // Đổi bộ lọc → hiện trạng thái đang tải; sự kiện realtime → tải lại âm thầm
  useEffect(() => {
    setLoading(true);
  }, [filterKey]);

  useEffect(() => {
    reload();
  }, [reload, version]);

  return { alerts, loading, error, reload };
}
