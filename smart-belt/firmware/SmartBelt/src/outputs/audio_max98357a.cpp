#include "audio_max98357a.h"
#include "../config/config.h"
#include "../core/shared_state.h"
#include <driver/i2s.h>
#include <math.h>

namespace {
  bool g_audioReady = false;
}

bool audioSetup() {
  i2s_config_t config = {};
  config.mode                 = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_TX);
  config.sample_rate          = AUDIO_SAMPLE_RATE;
  config.bits_per_sample      = I2S_BITS_PER_SAMPLE_16BIT;
  config.channel_format       = I2S_CHANNEL_FMT_RIGHT_LEFT;
  config.communication_format = I2S_COMM_FORMAT_I2S;
  config.intr_alloc_flags     = 0;
  config.dma_buf_count        = 8;
  config.dma_buf_len          = AUDIO_BUFFER_FRAMES;
  config.use_apll             = false;
  config.tx_desc_auto_clear   = true;
  config.fixed_mclk           = 0;

  esp_err_t err = i2s_driver_install(I2S_PORT, &config, 0, nullptr);
  if (err != ESP_OK) {
    Serial.printf("❌ I2S driver install lỗi: %d\n", (int)err);
    return false;
  }

  i2s_pin_config_t pins = {};
  pins.bck_io_num     = PIN_I2S_BCLK;
  pins.ws_io_num      = PIN_I2S_LRC;
  pins.data_out_num   = PIN_I2S_DOUT;
  pins.data_in_num    = I2S_PIN_NO_CHANGE;
  pins.mck_io_num     = I2S_PIN_NO_CHANGE;

  err = i2s_set_pin(I2S_PORT, &pins);
  if (err != ESP_OK) {
    Serial.printf("❌ I2S set pin lỗi: %d\n", (int)err);
    i2s_driver_uninstall(I2S_PORT);
    return false;
  }

  i2s_zero_dma_buffer(I2S_PORT);
  g_audioReady = true;
  Serial.printf("✅ MAX98357A I2S OK | BCLK=%d LRC=%d DIN=%d | %d Hz\n",
                PIN_I2S_BCLK, PIN_I2S_LRC, PIN_I2S_DOUT, AUDIO_SAMPLE_RATE);
  return true;
}

void audioTask(void*) {
  static int16_t buffer[AUDIO_BUFFER_FRAMES * 2];
  float phase = 0.0f;
  bool dmaZeroed = true;

  for (;;) {
    OutputMode mode;
    uint32_t elapsed = 0;
    getOutputState(mode, elapsed);
    float frequency = 0.0f;

    if (mode == OUT_ALARM) {
      // Quét dải 1300 <-> 2300 Hz (dải cộng hưởng lớn của loa nhỏ) với chu kỳ 1.2 s
      uint32_t cycle = elapsed % 1200;
      if (cycle < 600) {
        frequency = 1300.0f + 1000.0f * ((float)cycle / 600.0f);
      } else {
        frequency = 2300.0f - 1000.0f * ((float)(cycle - 600) / 600.0f);
      }
    } else if (mode == OUT_RESOLVED) {
      if (elapsed < 150 || (elapsed >= 300 && elapsed < 450)) {
        frequency = 1500.0f;
      }
    }

    if (frequency <= 0.0f) {
      phase = 0.0f;
      if (g_audioReady && !dmaZeroed) {
        i2s_zero_dma_buffer(I2S_PORT);
        dmaZeroed = true;
      }
      vTaskDelay(pdMS_TO_TICKS(mode == OUT_IDLE ? 50 : 15));
      continue;
    }

    dmaZeroed = false;
    for (int i = 0; i < AUDIO_BUFFER_FRAMES; i++) {
      float s = sinf(phase);
      if (mode == OUT_ALARM) {
        // Sóng sin nén đỉnh (soft-clipped) giúp tăng công suất RMS và độ vang kiểu còi hú
        s *= 2.5f;
        if (s > 1.0f) s = 1.0f;
        else if (s < -1.0f) s = -1.0f;
      }
      int16_t sample = (int16_t)(s * AUDIO_AMPLITUDE);
      phase += 2.0f * PI * frequency / AUDIO_SAMPLE_RATE;
      if (phase >= 2.0f * PI) phase -= 2.0f * PI;
      buffer[i * 2]     = sample;
      buffer[i * 2 + 1] = sample;
    }

    if (g_audioReady) {
      size_t bytesWritten = 0;
      esp_err_t err = i2s_write(I2S_PORT, buffer, sizeof(buffer), &bytesWritten, portMAX_DELAY);
      if (err != ESP_OK) vTaskDelay(pdMS_TO_TICKS(10));
    } else {
      vTaskDelay(pdMS_TO_TICKS(20));
    }
  }
}
