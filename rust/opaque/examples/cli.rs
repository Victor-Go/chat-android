//! For the interop test: one `op<TAB>args-json` per line on stdin, one answer per line on stdout.

use std::io::{BufRead, Write};

fn main() {
    let mut out = std::io::stdout();
    for line in std::io::stdin().lock().lines() {
        let line = line.expect("stdin");
        let (op, args) = line.split_once('\t').expect("op<TAB>args");
        writeln!(out, "{}", chat_opaque::call(op, args)).expect("stdout");
        out.flush().expect("stdout");
    }
}
