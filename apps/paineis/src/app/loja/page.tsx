"use client";

import { OrdersTable } from "@/components/orders-table";

export default function Pedidos() {
  return (
    <>
      <h1 className="h1">Pedidos</h1>
      <p className="muted">Lista com alerta sonoro, kanban e impressão chegam na etapa 6.</p>
      <OrdersTable />
    </>
  );
}
