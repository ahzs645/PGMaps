fn main() {
    if std::env::var_os("CARGO_FEATURE_GDAL").is_some() {
        println!("cargo:rerun-if-env-changed=FAIB_GDAL_LIB_DIR");
        if let Ok(path) = std::env::var("FAIB_GDAL_LIB_DIR") {
            println!("cargo:rustc-link-search=native={path}")
        }
        println!("cargo:rustc-link-lib=gdal");
    }
}
