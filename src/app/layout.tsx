import type { Metadata } from "next";
import { Suspense } from "react";
import { Inter } from "next/font/google";
import { SiteHeader, SiteFooter } from "@/components/site-shell";
import "./globals.css";
import { SessionProvider } from "@/components/session-provider";
import { RouteScrollReset } from "@/components/ui/min-loading";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "vietnamese"],
  display: "swap",
});
export const metadata: Metadata = {
  title: "TripMate — Khám phá Việt Nam theo cách của bạn",
  description:
    "Tìm khách sạn, nhà hàng và điểm tham quan cho hành trình Việt Nam của bạn cùng TripMate.",
};
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="vi" className={inter.variable}>
      <head>
        <link
          rel="stylesheet"
          href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css"
          crossOrigin="anonymous"
          referrerPolicy="no-referrer"
        />
      </head>
      <body>
        <SessionProvider>
          <Suspense fallback={null}>
            <RouteScrollReset />
          </Suspense>
          <SiteHeader />
          {children}
          <SiteFooter />
        </SessionProvider>
      </body>
    </html>
  );
}
