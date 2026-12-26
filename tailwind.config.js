import animate from "tailwindcss-animate"

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-body)"],
        display: ["var(--font-display)"],
        calligraphy: ["var(--font-calligraphy)"],
        mono: ["var(--font-mono)"],
      },
      boxShadow: {
        md: "var(--elev-raised)",
        lg: "0 24px 70px -18px rgb(24 28 22 / .28)",
      },
      colors: Object.fromEntries([
        "border", "input", "ring", "background", "foreground", "primary", "primary-foreground",
        "secondary", "secondary-foreground", "destructive", "destructive-foreground", "muted", "muted-foreground",
        "accent", "accent-foreground", "popover", "popover-foreground", "card", "card-foreground",
        "positive", "warning", "gold", "gold-foreground", "seal",
      ].map((name) => [name, `hsl(var(--${name}))`])),
      borderRadius: { lg: "var(--radius)", md: "calc(var(--radius) - 2px)", sm: "calc(var(--radius) - 4px)" },
    },
  },
  plugins: [animate],
}
