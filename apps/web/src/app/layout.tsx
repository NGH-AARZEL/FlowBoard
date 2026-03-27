import Script from "next/script";
import { IBM_Plex_Sans, Space_Grotesk } from "next/font/google";
import type { Metadata } from "next";
import "./globals.css";
import { AuthBootstrap } from "@/components/auth-bootstrap";
import { ThemeBootstrap } from "@/components/theme-bootstrap";

const bodyFont = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-body"
});

const headingFont = Space_Grotesk({
  subsets: ["latin"],
  weight: ["500", "700"],
  variable: "--font-heading"
});

export const metadata: Metadata = {
  title: "FlowBoard",
  description: "Plateforme SaaS collaborative de gestion Kanban"
};

const themeBootScript = `
  (function () {
    try {
      var storedPreference = window.localStorage.getItem("flowboard-theme-preference");
      var resolvedTheme = storedPreference === "DARK" ? "dark" : "light";
      document.documentElement.dataset.theme = resolvedTheme;
      document.documentElement.style.colorScheme = resolvedTheme;
    } catch (error) {
      document.documentElement.dataset.theme = "light";
      document.documentElement.style.colorScheme = "light";
    }
  })();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <body className={`${bodyFont.variable} ${headingFont.variable}`}>
        <Script id="theme-boot" strategy="beforeInteractive">
          {themeBootScript}
        </Script>
        <AuthBootstrap />
        <ThemeBootstrap />
        {children}
      </body>
    </html>
  );
}
