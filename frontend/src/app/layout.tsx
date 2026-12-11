import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/lib/theme";
import TargetCursor from "@/components/TargetCursor";
import PixelSnowBackground from "@/components/PixelSnowBackground";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "FitSpecs — Know What Fits",
  description: "Source-backed laptop hardware compatibility intelligence.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        <ThemeProvider>
          {children}
          <PixelSnowBackground />
          <TargetCursor
            targetSelector="a, button, input, select, textarea, [role='button'], [data-cursor-target]"
            cursorColor="var(--color-brand-primary)"
            cursorColorOnTarget="var(--color-brand-primary-hover)"
            blendMode="normal"
            showLabel={false}
          />
        </ThemeProvider>
      </body>
    </html>
  );
}
