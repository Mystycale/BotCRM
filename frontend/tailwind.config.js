/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        wa: {
          DEFAULT: '#25D366',
          dark: '#128C7E',
          deep: '#075E54',
        },
      },
    },
  },
  plugins: [],
};
