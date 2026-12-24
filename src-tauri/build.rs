fn main() {
    // Icons are built into the app, but Cargo doesn't notice when they change
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
