/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{vue,js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        hrt: {
          pink: '#f472b6',
          cyan: '#38bdf8',
          purple: '#a855f7',
          violet: '#8b5cf6',
          lavender: '#e0e7ff',
          e2: '#ec4899', // Estradiol theme color
          cpa: '#6366f1', // CPA theme color
        }
      }
    },
  },
  plugins: [],
}
