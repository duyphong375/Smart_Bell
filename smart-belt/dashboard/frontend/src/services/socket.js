import { io } from 'socket.io-client';
import { API_URL } from './api';

/**
 * Kết nối Socket.IO tới backend để nhận vị trí, cảm biến & cảnh báo realtime
 */
export function connectSocket() {
  return io(API_URL, {
    reconnectionDelay: 2000,
    reconnectionDelayMax: 10000,
  });
}
