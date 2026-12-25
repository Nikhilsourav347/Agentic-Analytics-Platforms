/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        blue: { 600: '#5145cf', 700: '#4337ad' },
        dark: {
          bg: '#060911',
          card: '#0d1322',
          border: '#1e293b',
        }
      },
      fontFamily: {
        sans: ['system-ui', 'Segoe UI', 'sans-serif'],
        mono: ['Cascadia Mono', 'Consolas', 'monospace'],
      }
    },
  },
  plugins: [],
}
