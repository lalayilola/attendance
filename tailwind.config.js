/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Preserved Municipality of Malimono primary brand palette
        primary: {
          50: '#f0f4ff',
          100: '#e0e9ff',
          200: '#c7d6fe',
          300: '#a4bdfc',
          400: '#7c9ff8',
          500: '#5b7ff4',
          600: '#4a5fe0',
          700: '#3e4bc7',
          800: '#363ea8',
          900: '#2f3589',
          950: '#1a1f4d',
        },
        // Semantic institutional tokens (mapped cleanly onto existing tones)
        surface: {
          canvas: '#f8fafc',   // App background (slate-50)
          card: '#ffffff',     // Primary card / panel
          muted: '#f1f5f9',    // Table header / subtle panel (slate-100)
          border: '#e2e8f0',   // Standard hairline border (slate-200)
        },
      },
      fontFamily: {
        sans: [
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          '"Helvetica Neue"',
          'Arial',
          'sans-serif',
        ],
      },
      fontSize: {
        'page-title': ['1.5rem', { lineHeight: '2rem', letterSpacing: '-0.02em' }],
        'section-title': ['1rem', { lineHeight: '1.5rem', letterSpacing: '-0.01em' }],
        'card-title': ['0.9375rem', { lineHeight: '1.375rem' }],
        'meta': ['0.75rem', { lineHeight: '1.125rem' }],
      },
      borderRadius: {
        'control': '0.375rem', // 6px — buttons, inputs, selects
        'panel': '0.5rem',     // 8px — cards, dialogs, dropdowns
      },
      boxShadow: {
        'panel': '0 1px 2px 0 rgba(15, 23, 42, 0.05)',
        'popover': '0 8px 24px -4px rgba(15, 23, 42, 0.12), 0 2px 6px -2px rgba(15, 23, 42, 0.06)',
        'modal': '0 16px 40px -8px rgba(15, 23, 42, 0.2), 0 4px 12px -4px rgba(15, 23, 42, 0.08)',
      },
      animation: {
        'fade-in': 'fadeIn 0.2s ease-out',
        'slide-up': 'slideUp 0.25s ease-out',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%': { transform: 'translateY(10px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
      },
    },
  },
  plugins: [],
}
