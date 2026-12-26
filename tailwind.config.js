import animate from "tailwindcss-animate"

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ["var(--font-body)"], display: ["var(--font-body)"], mono: ["var(--font-mono)"] },
      boxShadow: { md: "var(--elev-raised)", lg: "0 16px 60px -12px rgb(12 20 60 / .22)" },
      colors: Object.fromEntries([
        "border", "input", "ring", "background", "foreground", "primary", "primary-foreground",
        "secondary", "secondary-foreground", "destructive", "destructive-foreground", "muted", "muted-foreground",
        "accent", "accent-foreground", "popover", "popover-foreground", "card", "card-foreground", "positive", "warning",
      ].map((name) => [name, `hsl(var(--${name}))`])),
      borderRadius: { lg: "var(--radius)", md: "calc(var(--radius) - 2px)", sm: "calc(var(--radius) - 4px)" },
    },
  },
  plugins: [animate],
}
