import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Grand House · ระบบเบิกสินค้ากลาง",
  description: "ระบบเบิกสินค้า ส่งสินค้า และต้นทุนรวมทุกสาขา",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th">
      <body className="antialiased">{children}</body>
    </html>
  );
}
