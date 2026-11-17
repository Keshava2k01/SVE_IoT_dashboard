/** Colors are CSS variables (src/index.css) so light/dark swap in one place. */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        page: v('page'),
        surface: v('surface'),
        raised: v('raised'),
        ink: v('ink'),
        ink2: v('ink2'),
        muted: v('muted'),
        line: v('line'),
        accent: v('accent'),
        'accent-soft': v('accent-soft'),
        good: v('good'),
        warn: v('warn'),
        bad: v('bad'),
      },
      fontFamily: {
        sans: ['system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgb(0 0 0 / 0.04), 0 1px 1px rgb(0 0 0 / 0.02)',
        pop: '0 12px 32px rgb(0 0 0 / 0.18)',
      },
    },
  },
  plugins: [],
};
