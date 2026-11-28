// Khởi chạy MQTT Broker (Aedes) trên cổng 1883 nếu chưa có Mosquitto/Docker chạy sẵn
const net = require('net');

const port = Number(process.env.MQTT_PORT) || 1883;

function isPortOpen(p) {
  return new Promise((resolve) => {
    const sock = net.connect({ host: '127.0.0.1', port: p });
    sock.once('connect', () => { sock.destroy(); resolve(true); });
    sock.once('error', () => resolve(false));
  });
}

async function start() {
  if (await isPortOpen(port)) {
    console.log(`✅ MQTT broker đã chạy sẵn trên cổng ${port}.`);
    setInterval(() => {}, 1 << 30);
    return;
  }

  const { Aedes } = await import('aedes');
  const aedes = await Aedes.createBroker();
  const server = net.createServer(aedes.handle);

  aedes.on('clientReady', (client) => {
    console.log(`🔌 MQTT client connected: ${client.id}`);
  });
  aedes.on('clientDisconnect', (client) => {
    console.log(`📴 MQTT client disconnected: ${client.id}`);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`✅ Cổng ${port} đã có MQTT broker khác sử dụng.`);
      setInterval(() => {}, 1 << 30);
      return;
    }
    console.error('❌ Lỗi MQTT broker:', err.message);
    process.exit(1);
  });

  server.listen(port, '0.0.0.0', () => {
    console.log(`📡 MQTT Broker (Aedes) đang chạy tại 0.0.0.0:${port}`);
  });

  const shutdown = () => {
    server.close(() => aedes.close(() => process.exit(0)));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('❌ Không khởi động được MQTT broker:', err);
  process.exit(1);
});
