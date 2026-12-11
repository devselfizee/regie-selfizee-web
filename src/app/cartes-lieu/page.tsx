"use client";

import { PageGuard } from "@/lib/perms";
import { Cartes } from "@/components/CartesLieu";

export default function PageCartesLieu() {
  return (
    <PageGuard perm="pages.cartes_lieu.view">
      <Cartes />
    </PageGuard>
  );
}
