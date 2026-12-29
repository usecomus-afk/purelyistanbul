import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Purely Hub Lab — IoT Test & Developer Console",
  description:
    "Comus IR Hub ve bağlı BTHome/Xiaomi sensörler için gelişmiş canlı test, olay geçmişi, IR laboratuvarı ve geliştirici yapılandırma PWA'sı.",
  manifest: "/manifest-hub-lab.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Hub Lab",
  },
  icons: {
    icon: "/icon.png",
    apple: "/apple-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0B0C0F",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function HubLabLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div
      data-hub-lab
      className="min-h-dvh w-full max-w-[100vw] overflow-x-hidden bg-[#0B0C0F] text-[#F2EFE8] antialiased"
    >
      {children}
    </div>
  );
}
