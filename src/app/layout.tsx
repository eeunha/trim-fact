import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TrimFact — 팩트만 남긴 아침 브리핑",
  description: "자극적인 수식어를 걷어내고 객관적인 사실만 요약한 아침 뉴스 브리핑",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
