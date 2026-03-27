import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: "#101828",
        sky: "#2E90FA",
        mint: "#22CCAA",
        sand: "#F8F7F4",
        coral: "#F97066"
      },
      boxShadow: {
        board: "0 20px 40px -20px rgba(17, 24, 39, 0.3)",
        card: "0 8px 24px -14px rgba(15, 23, 42, 0.5)"
      },
      animation: {
        rise: "rise 260ms ease-out"
      },
      keyframes: {
        rise: {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" }
        }
      }
    }
  },
  plugins: []
};

export default config;
