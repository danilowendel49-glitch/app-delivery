//! App da impressora: recebe os bytes da comanda (ESC/POS) e manda para a impressora térmica.
//! Duas formas de chegar na impressora:
//! - impressora instalada no Windows (USB): pelo spooler, em modo RAW;
//! - impressora de rede: "tcp://192.168.0.50:9100".

mod printer;

/// Impressoras instaladas no Windows (vazio em outros sistemas).
#[tauri::command]
fn list_printers() -> Vec<String> {
    printer::list()
}

/// Manda os bytes para a impressora escolhida.
#[tauri::command]
fn print_raw(target: String, bytes: Vec<u8>) -> Result<(), String> {
    printer::print(&target, &bytes)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![list_printers, print_raw])
        .run(tauri::generate_context!())
        .expect("erro ao abrir o app da impressora");
}
