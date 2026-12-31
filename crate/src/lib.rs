use wasm_bindgen::prelude::*;

#[wasm_bindgen(start)]
pub fn init_panic_hook() {
    console_error_panic_hook::set_once();
}

/// Smoke-test export verifying the Rust -> WASM pipeline is live.
#[wasm_bindgen]
pub fn ping() -> u32 {
    42
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_ping_returns_42() {
        assert_eq!(ping(), 42);
    }
}
