import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { clearAlertHistory, deleteAlert, getAlerts, resolveAlert } from '../services/alertService';
import { createSiren } from '../lib/siren';
import { useRealtime } from './RealtimeContext';

const AlertContext = createContext(null);

/**
 * Cảnh báo dùng chung mọi trang:
 * - pending: cảnh báo PENDING (mới nhất trước)
 * - alert:new → popup + chuông cho tới khi "Đã xử lý" hoặc "Tắt chuông"
 * - version: tăng mỗi khi có thay đổi để trang Cảnh báo tải lại
 */
export function AlertProvider({ children }) {
  const { socket, connected } = useRealtime();
  const sirenRef = useRef(null);
  if (!sirenRef.current) sirenRef.current = createSiren();

  const [pending, setPending] = useState([]);
  const [ringingIds, setRingingIds] = useState([]); // cảnh báo mới, đang kêu chuông
  const [inspectId, setInspectId] = useState(null); // cảnh báo mở xem (không kêu chuông)
  const [soundReady, setSoundReady] = useState(false);
  const [version, setVersion] = useState(0);

  const knownIdsRef = useRef(null); // null = chưa tải lần nào

  const refreshPending = useCallback(async () => {
    try {
      const list = await getAlerts('PENDING');
      // Cảnh báo phát sinh lúc mất kết nối socket (không nhận được alert:new) → vẫn đổ chuông
      if (knownIdsRef.current) {
        const missed = list.filter((a) => !knownIdsRef.current.has(a.id)).map((a) => a.id);
        if (missed.length) setRingingIds((ids) => [...ids, ...missed.filter((id) => !ids.includes(id))]);
      }
      knownIdsRef.current = new Set(list.map((a) => a.id));
      setPending(list);
    } catch {
      // Lỗi mạng: giữ danh sách cũ, lần kết nối lại sẽ tải lại
    }
  }, []);

  // Tải lúc vào trang và mỗi lần socket kết nối lại (có thể đã lỡ sự kiện)
  useEffect(() => {
    refreshPending();
  }, [refreshPending]);

  useEffect(() => {
    if (connected) refreshPending();
  }, [connected, refreshPending]);

  // Trình duyệt chặn âm thanh tới khi người dùng bấm vào trang
  useEffect(() => {
    const unlock = () => {
      sirenRef.current.unlock().then(() => setSoundReady(sirenRef.current.isUnlocked()));
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    if (!socket) return undefined;

    const onNew = (alert) => {
      if (!alert) return;
      if (knownIdsRef.current) knownIdsRef.current.add(alert.id);
      setPending((list) => [alert, ...list.filter((a) => a.id !== alert.id)]);
      setRingingIds((ids) => (ids.includes(alert.id) ? ids : [...ids, alert.id]));
      setVersion((v) => v + 1);
    };

    const onUpdate = (alert) => {
      if (!alert) return;
      if (alert.status !== 'PENDING') {
        setPending((list) => list.filter((a) => a.id !== alert.id));
        setRingingIds((ids) => ids.filter((id) => id !== alert.id));
        setInspectId((id) => (id === alert.id ? null : id));
      }
      setVersion((v) => v + 1);
    };

    const onDeleted = ({ id } = {}) => {
      if (!id) return;
      if (knownIdsRef.current) knownIdsRef.current.delete(id);
      setPending((list) => list.filter((a) => a.id !== id));
      setRingingIds((ids) => ids.filter((x) => x !== id));
      setInspectId((x) => (x === id ? null : x));
      setVersion((v) => v + 1);
    };

    const onCleared = () => {
      refreshPending();
      setVersion((v) => v + 1);
    };

    socket.on('alert:new', onNew);
    socket.on('alert:update', onUpdate);
    socket.on('alert:deleted', onDeleted);
    socket.on('alert:cleared', onCleared);
    return () => {
      socket.off('alert:new', onNew);
      socket.off('alert:update', onUpdate);
      socket.off('alert:deleted', onDeleted);
      socket.off('alert:cleared', onCleared);
    };
  }, [socket, refreshPending]);

  // Chuông kêu khi còn cảnh báo mới chưa ai xác nhận
  useEffect(() => {
    const siren = sirenRef.current;
    if (ringingIds.length > 0 && soundReady) siren.start();
    else siren.stop();
  }, [ringingIds.length, soundReady]);

  useEffect(() => () => sirenRef.current.stop(), []);

  // Tiêu đề tab hiện số cảnh báo, thấy được cả khi đang ở tab khác
  useEffect(() => {
    document.title = pending.length > 0
      ? `(${pending.length}) Báo động · Smart Belt`
      : 'Bảng kiểm diện · Smart Belt';
  }, [pending.length]);

  const silence = useCallback((id) => {
    setRingingIds((ids) => ids.filter((x) => x !== id));
    setInspectId((x) => (x === id ? null : x));
  }, []);

  const unlockAndTest = useCallback(async () => {
    try {
      const ok = await sirenRef.current.beepOnce();
      setSoundReady(ok || sirenRef.current.isUnlocked());
      return ok;
    } catch {
      return false;
    }
  }, []);

  const resolve = useCallback(async (id, note) => {
    const updated = await resolveAlert(id, note);
    setPending((list) => list.filter((a) => a.id !== id));
    setRingingIds((ids) => ids.filter((x) => x !== id));
    setInspectId((x) => (x === id ? null : x));
    setVersion((v) => v + 1);
    return updated;
  }, []);

  const remove = useCallback(async (id) => {
    const res = await deleteAlert(id);
    if (knownIdsRef.current) knownIdsRef.current.delete(id);
    setPending((list) => list.filter((a) => a.id !== id));
    setRingingIds((ids) => ids.filter((x) => x !== id));
    setInspectId((x) => (x === id ? null : x));
    setVersion((v) => v + 1);
    return res;
  }, []);

  const clearHistory = useCallback(async (params) => {
    const res = await clearAlertHistory(params);
    setVersion((v) => v + 1);
    return res;
  }, []);

  // Popup: ưu tiên cảnh báo mới đang kêu, sau đó cảnh báo đang mở xem
  const popupAlert = useMemo(() => {
    const id = ringingIds[0] || inspectId;
    return id ? pending.find((a) => a.id === id) || null : null;
  }, [ringingIds, inspectId, pending]);

  const value = useMemo(() => ({
    pending,
    popupAlert,
    isRinging: popupAlert ? ringingIds.includes(popupAlert.id) : false,
    ringingCount: ringingIds.length,
    queuedCount: Math.max(0, ringingIds.length - 1),
    soundReady,
    version,
    inspect: setInspectId,
    silence,
    resolve,
    remove,
    clearHistory,
    unlockAndTest,
  }), [pending, popupAlert, ringingIds, soundReady, version, silence, resolve, remove, clearHistory, unlockAndTest]);

  return <AlertContext.Provider value={value}>{children}</AlertContext.Provider>;
}

export function useAlerts() {
  return useContext(AlertContext);
}
