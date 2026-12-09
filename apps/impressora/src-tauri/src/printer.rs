use std::io::Write;
use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;

pub fn print(target: &str, bytes: &[u8]) -> Result<(), String> {
    if bytes.is_empty() {
        return Err("Nada para imprimir".into());
    }
    match target.strip_prefix("tcp://") {
        Some(addr) => print_tcp(addr, bytes),
        None => spooler::print(target, bytes),
    }
}

pub fn list() -> Vec<String> {
    spooler::list()
}

/// Impressora de rede (porta 9100, padrão das térmicas).
fn print_tcp(addr: &str, bytes: &[u8]) -> Result<(), String> {
    let with_port = if addr.contains(':') { addr.to_string() } else { format!("{addr}:9100") };
    let sock = with_port
        .to_socket_addrs()
        .map_err(|e| format!("Endereço inválido: {e}"))?
        .next()
        .ok_or("Endereço inválido")?;
    let mut stream = TcpStream::connect_timeout(&sock, Duration::from_secs(5))
        .map_err(|e| format!("Não conectou na impressora {with_port}: {e}"))?;
    stream.set_write_timeout(Some(Duration::from_secs(10))).ok();
    stream.write_all(bytes).map_err(|e| format!("Falha ao enviar: {e}"))?;
    stream.flush().map_err(|e| format!("Falha ao enviar: {e}"))
}

#[cfg(windows)]
mod spooler {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Graphics::Printing::{
        ClosePrinter, DOC_INFO_1W, EndDocPrinter, EndPagePrinter, EnumPrintersW, OpenPrinterW, PRINTER_ENUM_CONNECTIONS,
        PRINTER_ENUM_LOCAL, PRINTER_HANDLE, PRINTER_INFO_4W, StartDocPrinterW, StartPagePrinter, WritePrinter,
    };

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    unsafe fn from_wide(p: *const u16) -> String {
        if p.is_null() {
            return String::new();
        }
        let mut len = 0;
        while unsafe { *p.add(len) } != 0 {
            len += 1;
        }
        String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(p, len) })
    }

    pub fn list() -> Vec<String> {
        let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
        let (mut needed, mut returned) = (0u32, 0u32);
        unsafe {
            EnumPrintersW(flags, null(), 4, null_mut(), 0, &mut needed, &mut returned);
            if needed == 0 {
                return vec![];
            }
            let mut buf = vec![0u8; needed as usize];
            if EnumPrintersW(flags, null(), 4, buf.as_mut_ptr(), needed, &mut needed, &mut returned) == 0 {
                return vec![];
            }
            let infos = std::slice::from_raw_parts(buf.as_ptr() as *const PRINTER_INFO_4W, returned as usize);
            infos.iter().map(|i| from_wide(i.pPrinterName)).collect()
        }
    }

    pub fn print(name: &str, bytes: &[u8]) -> Result<(), String> {
        let name_w = wide(name);
        let doc_w = wide("Pedido");
        let raw_w = wide("RAW");
        let mut handle: PRINTER_HANDLE = PRINTER_HANDLE::default();
        unsafe {
            if OpenPrinterW(name_w.as_ptr(), &mut handle, null()) == 0 {
                return Err(format!("Impressora \"{name}\" não encontrada"));
            }
            let doc = DOC_INFO_1W { pDocName: doc_w.as_ptr() as *mut u16, pOutputFile: null_mut(), pDatatype: raw_w.as_ptr() as *mut u16 };
            let result = (|| {
                if StartDocPrinterW(handle, 1, &doc) == 0 {
                    return Err("A impressora recusou o trabalho".to_string());
                }
                StartPagePrinter(handle);
                let mut written = 0u32;
                let ok = WritePrinter(handle, bytes.as_ptr() as *const _, bytes.len() as u32, &mut written);
                EndPagePrinter(handle);
                EndDocPrinter(handle);
                if ok == 0 || written as usize != bytes.len() {
                    return Err("Falha ao enviar para a impressora".to_string());
                }
                Ok(())
            })();
            ClosePrinter(handle);
            result
        }
    }
}

#[cfg(not(windows))]
mod spooler {
    pub fn list() -> Vec<String> {
        vec![]
    }
    pub fn print(name: &str, _bytes: &[u8]) -> Result<(), String> {
        Err(format!("Impressora \"{name}\": neste sistema use uma impressora de rede (tcp://ip:9100)"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;
    use std::net::TcpListener;

    #[test]
    fn imprime_em_impressora_de_rede() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut got = vec![];
            s.read_to_end(&mut got).unwrap();
            got
        });
        print(&format!("tcp://127.0.0.1:{port}"), &[0x1b, 0x40, b'o', b'i']).unwrap();
        assert_eq!(server.join().unwrap(), vec![0x1b, 0x40, b'o', b'i']);
    }

    #[test]
    fn avisa_quando_nao_conecta() {
        let err = print("tcp://127.0.0.1:1", b"x").unwrap_err();
        assert!(err.contains("Não conectou"));
    }
}
