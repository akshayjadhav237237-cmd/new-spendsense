/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    fontSize: {
      xs: ['calc(12px * var(--ss-text-scale, 1))', { lineHeight: 'calc(16px * var(--ss-text-scale, 1))' }],
      sm: ['calc(13px * var(--ss-text-scale, 1))', { lineHeight: 'calc(18px * var(--ss-text-scale, 1))' }],
      base: ['calc(16px * var(--ss-text-scale, 1))', { lineHeight: 'calc(24px * var(--ss-text-scale, 1))' }],
      lg: ['calc(22px * var(--ss-text-scale, 1))', { lineHeight: 'calc(28px * var(--ss-text-scale, 1))' }],
      xl: ['calc(22px * var(--ss-text-scale, 1))', { lineHeight: 'calc(28px * var(--ss-text-scale, 1))' }],
      '2xl': ['calc(32px * var(--ss-text-scale, 1))', { lineHeight: 'calc(38px * var(--ss-text-scale, 1))' }],
      '3xl': ['calc(32px * var(--ss-text-scale, 1))', { lineHeight: 'calc(38px * var(--ss-text-scale, 1))' }],
    },
    extend: {
      fontFamily: {
        sans: ['Geist', 'Inter', '-apple-system', 'BlinkMacSystemFont', '"SF Pro Text"', '"SF Pro Display"', '"Segoe UI"', 'Roboto', 'sans-serif'],
      },
      colors: {
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        // --accent is an oklch/hex colour (set by src/theme/engine.ts), not an HSL triplet
        accent: {
          DEFAULT: 'color-mix(in oklab, var(--accent) calc(<alpha-value> * 100%), transparent)',
          foreground: 'color-mix(in oklab, var(--accent-foreground) calc(<alpha-value> * 100%), transparent)',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        // Money colours follow the theme tokens
        income: { DEFAULT: 'color-mix(in oklab, var(--semantic-success) calc(<alpha-value> * 100%), transparent)', light: 'var(--semantic-success-subtle)', dark: 'color-mix(in oklab, var(--semantic-success) calc(<alpha-value> * 100%), transparent)' },
        expense: { DEFAULT: 'color-mix(in oklab, var(--semantic-expense) calc(<alpha-value> * 100%), transparent)', light: 'var(--semantic-expense-subtle)', dark: 'color-mix(in oklab, var(--semantic-expense) calc(<alpha-value> * 100%), transparent)' },
        lend: { DEFAULT: 'color-mix(in oklab, var(--accent) calc(<alpha-value> * 100%), transparent)', light: 'var(--accent-subtle)', dark: 'color-mix(in oklab, var(--accent) calc(<alpha-value> * 100%), transparent)' },
        borrow: { DEFAULT: 'color-mix(in oklab, var(--semantic-warning) calc(<alpha-value> * 100%), transparent)', light: 'var(--semantic-warning-subtle)', dark: 'color-mix(in oklab, var(--semantic-warning) calc(<alpha-value> * 100%), transparent)' },
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      spacing: {
        'safe-top': 'env(safe-area-inset-top, 0px)',
        'safe-bottom': 'env(safe-area-inset-bottom, 0px)',
        'safe-left': 'env(safe-area-inset-left, 0px)',
        'safe-right': 'env(safe-area-inset-right, 0px)',
      },
    },
  },
  plugins: [],
}
