const axios = require('axios');

const AI_URL = process.env.AI_URL || 'http://localhost:8000';
const AI_MOCK = process.env.AI_MOCK === 'true';

/**
 * Gọi AI FastAPI /predict hoặc mock bằng ngưỡng SVM
 * @param {number[][]} window - mảng 150 mẫu, mỗi mẫu [ax, ay, az, gx, gy, gz]
 * @returns {{ label: string, probability: number }}
 */
async function predict(window) {
  // Chế độ mock: không cần AI service chạy
  if (AI_MOCK) {
    return mockPredict(window);
  }

  try {
    const response = await axios.post(`${AI_URL}/predict`, { window }, { timeout: 5000 });
    const { label, probability } = response.data || {}; // { label: "FALL"|"ADL", probability: 0.94 }
    const p = Number(probability);
    if ((label !== 'FALL' && label !== 'ADL') || !Number.isFinite(p) || p < 0 || p > 1) {
      console.error('⚠ AI trả dữ liệu không hợp lệ, dùng mock:', JSON.stringify(response.data));
      return mockPredict(window);
    }
    return { label, probability: p };
  } catch (err) {
    console.error('⚠ AI Service không khả dụng, dùng mock:', err.message);
    return mockPredict(window);
  }
}

/**
 * Mock predict: trả FALL nếu SVM > 2.5g (như spec pipeline)
 */
function mockPredict(window) {
  let maxSvm = 0;
  for (const sample of window) {
    const [ax, ay, az] = sample;
    const svm = Math.sqrt(ax * ax + ay * ay + az * az);
    if (svm > maxSvm) maxSvm = svm;
  }

  // FALL khi vượt 2.5 g: xác suất luôn ≥ ngưỡng cảnh báo để mock thật sự báo ngã
  if (maxSvm > 2.5) {
    const threshold = parseFloat(process.env.FALL_THRESHOLD) || 0.8;
    return { label: 'FALL', probability: Math.min(Math.max(threshold, 0.8) + (maxSvm - 2.5) * 0.05, 0.99) };
  }
  return { label: 'ADL', probability: Math.max(0.5, 1 - (maxSvm / 2.5) * 0.45) };
}

/**
 * Kiểm tra AI service có sẵn sàng không
 */
async function healthCheck() {
  if (AI_MOCK) {
    return { status: 'ok', mock: true };
  }
  try {
    const response = await axios.get(`${AI_URL}/health`, { timeout: 3000 });
    return response.data;
  } catch (err) {
    return { status: 'unavailable', mock: false, error: err.message };
  }
}

module.exports = { predict, healthCheck };
