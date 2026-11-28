/**
 * Socket.IO setup
 * Gửi sự kiện realtime cho web: device:update, device:sensor, device:discovered, alert:new, alert:update
 */
function init(server) {
  const { Server } = require('socket.io');
  const realtimeService = require('../services/realtime.service');
  const { toDeviceUpdate } = require('../services/alert.service');

  const io = new Server(server, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
  });

  io.on('connection', (socket) => {
    console.log(`🔌 Web client connected: ${socket.id}`);

    // Gửi tất cả trạng thái hiện tại cho client mới
    const allStates = realtimeService.getAllStates();
    for (const [code, ds] of Object.entries(allStates)) {
      socket.emit('device:update', toDeviceUpdate(code, ds));
    }
    socket.emit('device:sensor:init', realtimeService.getAllSensorSnapshots());
    socket.emit('device:discovered', realtimeService.getUnknownDevices());

    socket.on('disconnect', () => {
      console.log(`🔌 Web client disconnected: ${socket.id}`);
    });
  });

  return io;
}

module.exports = { init };
