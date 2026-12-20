"use client";

import { AreaGate } from "@/components/area-gate";
import { NetworkPage } from "@/components/rede/network-page";

export default function Page() {
  return (
    <AreaGate title="Painel da rede" roles={["rede_admin"]}>
      {() => <NetworkPage />}
    </AreaGate>
  );
}
