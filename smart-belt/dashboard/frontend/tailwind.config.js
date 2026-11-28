import animate from 'tailwindcss-animate';

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: { DEFAULT: 'hsl(var(--primary))', foreground: 'hsl(var(--primary-foreground))' },
        secondary: { DEFAULT: 'hsl(var(--secondary))', foreground: 'hsl(var(--secondary-foreground))' },
        destructive: { DEFAULT: 'hsl(var(--destructive))', foreground: 'hsl(var(--destructive-foreground))' },
        muted: { DEFAULT: 'hsl(var(--muted))', foreground: 'hsl(var(--muted-foreground))' },
        accent: { DEFAULT: 'hsl(var(--accent))', foreground: 'hsl(var(--accent-foreground))' },
        popover: { DEFAULT: 'hsl(var(--popover))', foreground: 'hsl(var(--popover-foreground))' },
        card: { DEFAULT: 'hsl(var(--card))', foreground: 'hsl(var(--card-foreground))' },
        // Luật màu trạng thái: chỉ dùng cho trạng thái đai / cảnh báo, không dùng trang trí
        safe: { DEFAULT: 'hsl(var(--safe))', foreground: 'hsl(var(--safe-foreground))' },
        caution: { DEFAULT: 'hsl(var(--caution))', foreground: 'hsl(var(--caution-foreground))' },
        alarm: { DEFAULT: 'hsl(var(--alarm))', foreground: 'hsl(var(--alarm-foreground))' },
        offline: { DEFAULT: 'hsl(var(--offline))' },
      },
      fontFamily: {
        sans: ['"Archivo Variable"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono Variable"', 'ui-monospace', 'monospace'],
      },
      fontSize: {
        xs: ['0.75rem', { lineHeight: '1.1rem' }],
        sm: ['0.8125rem', { lineHeight: '1.25rem' }],
        base: ['0.875rem', { lineHeight: '1.4rem' }],
        lg: ['1rem', { lineHeight: '1.5rem' }],
        xl: ['1.25rem', { lineHeight: '1.6rem' }],
        '2xl': ['1.5rem', { lineHeight: '1.8rem' }],
        '3xl': ['1.875rem', { lineHeight: '2.1rem' }],
        '4xl': ['2.5rem', { lineHeight: '2.6rem' }],
      },
      // Quy tắc góc bo (giữ nguyên toàn app): panel 12px, nút / ô nhập 8px, nhãn trạng thái 4px
      borderRadius: {
        lg: '12px',
        md: '8px',
        sm: '4px',
      },
      boxShadow: {
        // Bóng ngả theo màu mực nền, không dùng đen thuần
        panel: '0 1px 2px hsl(var(--shadow) / 0.06)',
        float: '0 1px 2px hsl(var(--shadow) / 0.08), 0 12px 32px -12px hsl(var(--shadow) / 0.28)',
      },
      keyframes: {
        'tile-in': { from: { opacity: '0.4', transform: 'scale(0.97)' }, to: { opacity: '1', transform: 'none' } },
        ping: { from: { opacity: '0.9', transform: 'scale(0.9)' }, to: { opacity: '0', transform: 'scale(1.4)' } },
      },
      animation: {
        'tile-in': 'tile-in 320ms cubic-bezier(0.16, 1, 0.3, 1) both',
      },
    },
  },
  plugins: [animate],
};
