import type { Metadata } from "next";
import { Inter, Noto_Sans_Arabic } from "next/font/google";
import "./globals.css";

/**
 * Two fonts, because one will not do.
 *
 * Inter has no Arabic coverage, so Arabic text would fall back to whatever
 * the OS supplies — which on many Windows machines is a font that does not
 * shape Arabic well. Noto Sans Arabic is loaded explicitly and exposed as a
 * CSS variable so the invoice sheet can use it for Arabic runs.
 */
const latin = Inter({
  subsets: ["latin"],
  variable: "--font-latin",
  display: "swap",
});

const arabic = Noto_Sans_Arabic({
  subsets: ["arabic"],
  variable: "--font-arabic",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Qayd — UAE tax invoices that reconcile",
  description:
    "Qayd — UAE tax invoices that reconcile. Generates Article 59 compliant UAE tax invoices and PINT AE (UBL 2.1) e-invoicing XML.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" dir="ltr">
      <body className={`${latin.variable} ${arabic.variable} font-sans`}>
        {children}
      </body>
    </html>
  );
}
