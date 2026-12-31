#!/usr/bin/env python3
"""
Optimize Sketchfab GLB files for Android/WebGL by resizing embedded textures
to <= max_dim (default 512px) and re-encoding as JPEG (keeping PNG only when
alpha is actually used), then repacking a valid glTF 2.0 GLB.
"""
import io
import json
import os
import struct
import sys
from PIL import Image


def pad4(data: bytes, pad_byte: bytes = b"\x00") -> bytes:
    rem = len(data) % 4
    return data if rem == 0 else data + pad_byte * (4 - rem)


def optimize_glb(in_path: str, out_path: str, max_dim: int = 512, quality: int = 80) -> tuple[float, float]:
    orig_mb = os.path.getsize(in_path) / (1024 * 1024)
    with open(in_path, "rb") as f:
        raw = f.read()

    magic, version, _ = struct.unpack("<4sII", raw[:12])
    if magic != b"glTF" or version != 2:
        raise ValueError(f"Not a glTF 2.0 GLB: {in_path}")

    json_len, _ = struct.unpack("<I4s", raw[12:20])
    gltf = json.loads(raw[20 : 20 + json_len].decode("utf-8"))

    bin_offset = 20 + json_len
    if bin_offset < len(raw):
        bin_len, _ = struct.unpack("<I4s", raw[bin_offset : bin_offset + 8])
        bin_data = raw[bin_offset + 8 : bin_offset + 8 + bin_len]
    else:
        bin_data = b""

    images = gltf.get("images", [])
    buffer_views = gltf.get("bufferViews", [])
    image_bv_indices = {img["bufferView"] for img in images if "bufferView" in img}

    new_bin = bytearray()
    for idx, bv in enumerate(buffer_views):
        if idx in image_bv_indices:
            continue
        start = bv.get("byteOffset", 0)
        chunk = bin_data[start : start + bv["byteLength"]]
        while len(new_bin) % 4 != 0:
            new_bin.append(0)
        bv["byteOffset"] = len(new_bin)
        new_bin.extend(chunk)

    for img in images:
        if "bufferView" not in img:
            continue
        bv = buffer_views[img["bufferView"]]
        start = bv.get("byteOffset", 0)
        img_bytes = bin_data[start : start + bv["byteLength"]]

        try:
            pil_img = Image.open(io.BytesIO(img_bytes))
            has_alpha = pil_img.mode in ("RGBA", "LA") or (
                pil_img.mode == "P" and "transparency" in pil_img.info
            )
            if has_alpha:
                pil_img = pil_img.convert("RGBA")
                if pil_img.getchannel("A").getextrema()[0] >= 250:
                    has_alpha = False
                    pil_img = pil_img.convert("RGB")
            else:
                pil_img = pil_img.convert("RGB")

            if max(pil_img.size) > max_dim:
                pil_img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)

            buf = io.BytesIO()
            if has_alpha:
                pil_img.save(buf, format="PNG", optimize=True)
                img["mimeType"] = "image/png"
            else:
                pil_img.save(buf, format="JPEG", quality=quality, optimize=True)
                img["mimeType"] = "image/jpeg"
            out_bytes = buf.getvalue()
            if len(out_bytes) >= len(img_bytes):
                out_bytes = img_bytes
        except Exception:
            out_bytes = img_bytes

        while len(new_bin) % 4 != 0:
            new_bin.append(0)
        bv["byteOffset"] = len(new_bin)
        bv["byteLength"] = len(out_bytes)
        new_bin.extend(out_bytes)

    new_bin_padded = pad4(bytes(new_bin), b"\x00")
    if gltf.get("buffers"):
        gltf["buffers"][0]["byteLength"] = len(new_bin_padded)

    new_json = pad4(json.dumps(gltf, separators=(",", ":")).encode("utf-8"), b" ")
    total_out = 12 + 8 + len(new_json) + 8 + len(new_bin_padded)

    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, total_out))
        f.write(struct.pack("<I4s", len(new_json), b"JSON"))
        f.write(new_json)
        f.write(struct.pack("<I4s", len(new_bin_padded), b"BIN\x00"))
        f.write(new_bin_padded)

    return orig_mb, os.path.getsize(out_path) / (1024 * 1024)


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print("Usage: optimize_glb.py <in.glb> <out.glb> [max_dim=512]")
        sys.exit(1)
    dim = int(sys.argv[3]) if len(sys.argv) > 3 else 512
    o, n = optimize_glb(sys.argv[1], sys.argv[2], max_dim=dim)
    print(f"Optimized {os.path.basename(sys.argv[1])}: {o:.2f} MB -> {n:.2f} MB ({(1 - n/o)*100:.1f}% smaller)")
