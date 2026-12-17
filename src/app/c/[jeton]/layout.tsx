import type { CSSProperties, ReactNode } from "react";
import type { Metadata } from "next";

// Page de l'invité d'une carte du lieu (QR code au dos de la carte) : univers « nightlife » de la page souvenir et de
// « Mes photos ». Polices chargées par le navigateur, comme « Mes photos ».
const POLICES = "https://fonts.googleapis.com/css2?family=Figtree:wght@400;600;800&family=Unbounded:wght@700;900&display=swap";

export const metadata: Metadata = {
  title: "Ma carte photo · Selfizee",
  description: "Ton crédit, tes passages et l'aide de ta carte photo Selfizee.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <div style={{ "--f-display": "'Unbounded'", "--f-body": "'Figtree'" } as CSSProperties}>
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link rel="stylesheet" href={POLICES} precedence="default" />
      {children}
    </div>
  );
}
