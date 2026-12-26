//! Thin WASM surface over `zthaw-preflate` (Rust lib name `preflate_rs`) for neozip-prune.
//!
//! Decode: raw DEFLATE → inflated plaintext + reconstruction (corrections) blob.
//! Encode: inflated + blob → original raw DEFLATE bytes.

use wasm_bindgen::prelude::*;
use preflate_rs::{
    preflate_whole_deflate_stream, recreate_whole_deflate_stream, PreflateConfig,
};

#[wasm_bindgen]
pub struct PreflateResult {
    inflated: Vec<u8>,
    recon: Vec<u8>,
}

#[wasm_bindgen]
impl PreflateResult {
    #[wasm_bindgen(getter)]
    pub fn inflated(&self) -> Vec<u8> {
        self.inflated.clone()
    }

    #[wasm_bindgen(getter, js_name = reconBlob)]
    pub fn recon_blob(&self) -> Vec<u8> {
        self.recon.clone()
    }
}

/// Analyze a raw DEFLATE bitstream. Returns inflated bytes plus a reconstruction blob.
#[wasm_bindgen(js_name = preflateDecode)]
pub fn preflate_decode(raw_deflate: &[u8]) -> Result<PreflateResult, JsValue> {
    let config = PreflateConfig::default();
    let (result, plain) = preflate_whole_deflate_stream(raw_deflate, &config)
        .map_err(|e| JsValue::from_str(&format!("preflate decode failed: {e}")))?;
    Ok(PreflateResult {
        inflated: plain.text().to_vec(),
        recon: result.corrections,
    })
}

/// Rebuild the original raw DEFLATE bitstream from inflated bytes and a reconstruction blob.
#[wasm_bindgen(js_name = preflateReencode)]
pub fn preflate_reencode(inflated: &[u8], recon_blob: &[u8]) -> Result<Vec<u8>, JsValue> {
    recreate_whole_deflate_stream(inflated, recon_blob)
        .map_err(|e| JsValue::from_str(&format!("preflate reencode failed: {e}")))
}
