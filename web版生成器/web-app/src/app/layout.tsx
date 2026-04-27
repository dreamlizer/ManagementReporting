import type { Metadata } from "next";
import { ViewTransitions } from "./_lib/view-transitions";
import "./globals.css";

export const metadata: Metadata = {
  title: "\u76db\u62d3\u7ba1\u7406\u62a5\u8868\u751f\u6210\u5668",
  description:
    "\u4e0a\u4f20\u4e09\u4e2a\u539f\u59cb Excel \u6587\u4ef6\uff0c\u751f\u6210\u90e8\u95e8\u660e\u7ec6\u51b3\u7b97\u6587\u4ef6\u3002"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <ViewTransitions>{children}</ViewTransitions>
      </body>
    </html>
  );
}
