"use client";

import { SHEET_TEMPLATE, formatBRL, parseProductSheet, plural, saleUnitSuffix, type SheetResult } from "@app/shared";
import { useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { Drawer } from "./product-editor";

/**
 * Importar produtos por planilha: a loja baixa o modelo, preenche no Excel e envia o arquivo (CSV)
 * ou copia as linhas e cola aqui. Nada é gravado antes da conferência.
 */
export function SheetImport({ storeId, onClose, onSaved }: { storeId: string; onClose: () => void; onSaved: (message: string) => void }) {
  const db = getSupabase();
  const [text, setText] = useState("");
  const [result, setResult] = useState<SheetResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function downloadTemplate() {
    // O sinal no começo faz o Excel abrir os acentos certos
    const url = URL.createObjectURL(new Blob(["\uFEFF", SHEET_TEMPLATE], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "modelo-de-produtos.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function pickFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 1024 * 1024) return setError("O arquivo passa de 1 MB. Divida a planilha em partes.");
    if (/\.xlsx?$/i.test(file.name)) return setError('No Excel, use "Salvar como" e escolha CSV. Ou copie as linhas da planilha e cole no campo abaixo.');
    setError(null);
    const content = await file.text();
    setText(content);
    setResult(parseProductSheet(content));
  }

  async function save() {
    if (!result || result.rows.length === 0) return;
    setBusy(true);
    setError(null);
    const { data, error: e } = await db.rpc("store_import_sheet", { store_id: storeId, rows: result.rows });
    setBusy(false);
    if (e) return setError(e.message.startsWith("Linha") || e.message.length < 120 ? e.message : "Não foi possível salvar a planilha. Confira a internet e tente de novo.");
    const r = (data ?? {}) as { created?: number; updated?: number };
    onSaved(`Planilha salva: ${plural(r.created ?? 0, "produto novo", "produtos novos")} e ${plural(r.updated ?? 0, "atualizado", "atualizados")}.`);
  }

  return (
    <Drawer onClose={busy ? () => {} : onClose} wide>
      <div className="row">
        <h2 className="h1" style={{ fontSize: 22 }}>Importar planilha</h2>
        <button className="btn sm" onClick={onClose} disabled={busy}>Fechar</button>
      </div>
      <p className="muted" style={{ margin: 0 }}>
        Baixe o modelo, preencha no Excel ou no Google Planilhas e envie. Produto que já existe (mesmo nome ou mesmo código de barras) só é atualizado.
        Coluna vazia não apaga o que você já tinha.
      </p>
      <div className="row-left" style={{ flexWrap: "wrap" }}>
        <button className="btn" onClick={downloadTemplate}>Baixar o modelo</button>
        <label className="btn" style={{ display: "inline-flex", alignItems: "center" }}>
          Enviar arquivo CSV
          <input type="file" accept=".csv,text/csv,text/plain" hidden data-testid="sheet-file" onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      </div>
      <label className="field">Ou copie as linhas da planilha (com o cabeçalho) e cole aqui
        <textarea rows={6} value={text} aria-label="Linhas da planilha" placeholder={"nome\tpreco\tcategoria\nX-Salada\t18,00\tLanches"}
                  onChange={(e) => { setText(e.target.value); setResult(null); }} />
      </label>
      {!result ? <div className="row"><span /><button className="btn primary" disabled={!text.trim()} onClick={() => setResult(parseProductSheet(text))}>Conferir</button></div> : null}

      {result && result.errors.length > 0 ? (
        <div className="tip" data-testid="sheet-errors">
          <strong>{result.rows.length > 0 ? "Estas linhas ficaram de fora" : "Não deu para ler a planilha"}</strong>
          {result.errors.slice(0, 12).map((e) => <span key={e} style={{ display: "block" }}>{e}</span>)}
          {result.errors.length > 12 ? <span style={{ display: "block" }}>E mais {result.errors.length - 12}.</span> : null}
        </div>
      ) : null}
      {result && result.rows.length > 0 ? (
        <>
          <div style={{ overflowX: "auto" }}>
            <table className="sheet-table" data-testid="sheet-preview">
              <thead><tr><th>Produto</th><th>Preço</th><th>Categoria</th><th>Estoque</th><th>Código de barras</th></tr></thead>
              <tbody>
                {result.rows.slice(0, 100).map((r, i) => (
                  <tr key={i}>
                    <td><strong>{r.name}</strong>{r.description ? <div className="muted">{r.description}</div> : null}</td>
                    <td>{formatBRL(r.price_cents)}{saleUnitSuffix(r.unit || "unidade")}</td>
                    <td>{r.category || "—"}</td><td>{r.stock || "—"}</td><td>{r.barcode || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.rows.length > 100 ? <p className="muted small-up" style={{ margin: 0 }}>Mostrando os 100 primeiros de {result.rows.length}.</p> : null}
        </>
      ) : null}
      {error && <p className="error">{error}</p>}
      {result && result.rows.length > 0 ? (
        <div className="row">
          <button className="btn" onClick={() => setResult(null)} disabled={busy}>Voltar</button>
          <button className="btn primary" onClick={save} disabled={busy} data-testid="sheet-save">{busy ? "Salvando…" : `Salvar ${plural(result.rows.length, "produto", "produtos")}`}</button>
        </div>
      ) : null}
    </Drawer>
  );
}
