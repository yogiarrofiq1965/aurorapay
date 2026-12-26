import type { Metadata } from "next";
import { Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-plus-jakarta",
  weight: ["400", "500", "600", "700", "800"],
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "AuroraPay — Payment Gateway Simpel untuk Indonesia",
  description:
    "Payment gateway modern tanpa ribet KYC. QRIS merchant kustom, mode passthrough, settlement WIB otomatis, dan pencairan real-time.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      suppressHydrationWarning
      className={`${plusJakarta.variable} ${jetbrainsMono.variable}`}
    >
      <body className="aurora-bg antialiased selection:bg-cyan-500/20 selection:text-cyan-700 dark:selection:text-cyan-200">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
