import type { Config } from "tailwindcss";

export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        // Noto Sans Arabic covers Arabic shaping properly; loaded in layout.tsx.
        sans: [
          "var(--font-latin)",
          "var(--font-arabic)",
          "system-ui",
          "sans-serif",
        ],
        arabic: ["var(--font-arabic)", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
} satisfies Config;
