/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'Consolas', 'monospace'],
      },
      colors: { ink: { 950: '#0B0D11', 900: '#12151C', 850: '#161A22', 800: '#1B2029', 700: '#252B36', 600: '#323946' } },
    },
  },
  plugins: [],
};
