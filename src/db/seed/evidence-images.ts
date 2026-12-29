import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import type { SupabaseClient } from "@supabase/supabase-js";

export type RgbColor = readonly [number, number, number];

// Tabel CRC32 standar ISO 3309 untuk chunk PNG (kompatibel Node 20–24+)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

// Font bitmap 5x7 bersih untuk huruf kapital, angka, dan simbol label
const GLYPHS_5X7: Record<string, readonly string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11100", "10010", "10001", "10001", "10001", "10010", "11100"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  ":": ["00000", "00100", "00100", "00000", "00100", "00100", "00000"],
  "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
  "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
  ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  "|": ["00100", "00100", "00100", "00100", "00100", "00100", "00100"],
};

class RgbCanvas {
  public readonly width: number;
  public readonly height: number;
  private readonly pixels: Uint8Array;

  constructor(width: number, height: number, bg: RgbColor) {
    this.width = width;
    this.height = height;
    this.pixels = new Uint8Array(width * height * 3);
    this.fillRect(0, 0, width, height, bg);
  }

  setPixel(x: number, y: number, color: RgbColor): void {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) {
      return;
    }
    const idx = (y * this.width + x) * 3;
    this.pixels[idx] = color[0];
    this.pixels[idx + 1] = color[1];
    this.pixels[idx + 2] = color[2];
  }

  fillRect(
    x: number,
    y: number,
    w: number,
    h: number,
    color: RgbColor
  ): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.floor(x + w));
    const y1 = Math.min(this.height, Math.floor(y + h));

    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const idx = (py * this.width + px) * 3;
        this.pixels[idx] = color[0];
        this.pixels[idx + 1] = color[1];
        this.pixels[idx + 2] = color[2];
      }
    }
  }

  strokeRect(
    x: number,
    y: number,
    w: number,
    h: number,
    thickness: number,
    color: RgbColor
  ): void {
    this.fillRect(x, y, w, thickness, color);
    this.fillRect(x, y + h - thickness, w, thickness, color);
    this.fillRect(x, y, thickness, h, color);
    this.fillRect(x + w - thickness, y, thickness, h, color);
  }

  drawText(
    text: string,
    x: number,
    y: number,
    scale: number,
    color: RgbColor
  ): void {
    const upper = text.toUpperCase();
    let cursorX = x;

    for (const ch of upper) {
      const glyph = GLYPHS_5X7[ch] ?? GLYPHS_5X7[" "];
      for (let row = 0; row < 7; row++) {
        const line = glyph[row];
        for (let col = 0; col < 5; col++) {
          if (line[col] === "1") {
            this.fillRect(
              cursorX + col * scale,
              y + row * scale,
              scale,
              scale,
              color
            );
          }
        }
      }
      cursorX += 6 * scale;
    }
  }

  drawBarcode(x: number, y: number, w: number, h: number, seed: number): void {
    let s = seed >>> 0;
    let cx = x;
    while (cx < x + w - 4) {
      s = (s * 1664525 + 1013904223) >>> 0;
      const barW = 2 + (s % 4);
      const gapW = 2 + ((s >>> 4) % 3);
      this.fillRect(cx, y, barW, h, [20, 20, 20]);
      cx += barW + gapW;
    }
  }

  toPngBuffer(): Buffer {
    const rowStride = this.width * 3 + 1;
    const raw = Buffer.alloc(rowStride * this.height);

    for (let y = 0; y < this.height; y++) {
      const rawOffset = y * rowStride;
      raw[rawOffset] = 0; // Filter type 0 (None)
      const srcStart = y * this.width * 3;
      raw.set(
        this.pixels.subarray(srcStart, srcStart + this.width * 3),
        rawOffset + 1
      );
    }

    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.width, 0);
    ihdr.writeUInt32BE(this.height, 4);
    ihdr[8] = 8; // bit depth 8
    ihdr[9] = 2; // color type 2 (Truecolor RGB)
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    const compressed = deflateSync(raw, { level: 6 });
    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

    return Buffer.concat([
      signature,
      makePngChunk("IHDR", ihdr),
      makePngChunk("IDAT", compressed),
      makePngChunk("IEND", Buffer.alloc(0)),
    ]);
  }
}

export interface GeneratedEvidenceAsset {
  key: string;
  storagePath: string;
  mimeType: "image/png";
  buffer: Buffer;
  sizeBytes: number;
  sha256: string;
}

function finalizeAsset(
  key: string,
  storagePath: string,
  canvas: RgbCanvas
): GeneratedEvidenceAsset {
  const buffer = canvas.toPngBuffer();
  return {
    key,
    storagePath,
    mimeType: "image/png",
    buffer,
    sizeBytes: buffer.length,
    sha256: createHash("sha256").update(buffer).digest("hex"),
  };
}

export function buildDemoEvidenceAssets(): Record<
  string,
  GeneratedEvidenceAsset
> {
  const W = 640;
  const H = 420;
  const assets: Record<string, GeneratedEvidenceAsset> = {};

  // 1. ORD-001 Seller Packing Weight Photo (600g scale with TWS + Powerbank)
  {
    const c = new RgbCanvas(W, H, [238, 236, 230]);
    // Meja & kardus terbuka sebelum ditutup
    c.fillRect(90, 45, 460, 210, [196, 154, 108]);
    c.strokeRect(90, 45, 460, 210, 4, [135, 98, 60]);
    // Kotak 1: TWS
    c.fillRect(115, 70, 195, 160, [36, 40, 48]);
    c.drawText("EARBUDS", 142, 110, 3, [255, 255, 255]);
    c.drawText("WIRELESS PRO", 125, 145, 2, [200, 220, 255]);
    c.drawText("250 GRAM", 150, 180, 2, [140, 240, 170]);
    // Kotak 2: Powerbank
    c.fillRect(330, 70, 195, 160, [245, 247, 250]);
    c.strokeRect(330, 70, 195, 160, 3, [90, 100, 120]);
    c.drawText("POWERBANK", 352, 110, 3, [25, 35, 50]);
    c.drawText("10000 MAH", 365, 145, 2, [50, 70, 95]);
    c.drawText("350 GRAM", 375, 180, 2, [30, 130, 75]);
    // Badan timbangan digital
    c.fillRect(130, 255, 380, 130, [55, 62, 72]);
    c.fillRect(195, 280, 250, 65, [22, 58, 36]);
    c.strokeRect(195, 280, 250, 65, 3, [120, 140, 150]);
    c.drawText("0600 G", 232, 296, 5, [90, 255, 130]);
    c.drawText("DIGITAL SCALE - ORD-001", 185, 358, 2, [220, 225, 235]);

    assets["EV-001-PACK-1"] = finalizeAsset(
      "EV-001-PACK-1",
      "evidence/ord-001/packing-weight-600g.png",
      c
    );
  }

  // 2. ORD-001 Buyer Unboxing Photo (Only Earbuds present, right side empty!)
  {
    const c = new RgbCanvas(W, H, [232, 228, 220]);
    c.fillRect(80, 60, 480, 290, [190, 148, 102]);
    c.strokeRect(80, 60, 480, 290, 5, [128, 90, 52]);
    // Slot kiri berisi Earbuds
    c.fillRect(110, 95, 200, 220, [34, 38, 46]);
    c.drawText("EARBUDS", 142, 165, 3, [255, 255, 255]);
    c.drawText("WIRELESS PRO", 125, 205, 2, [210, 225, 250]);
    c.drawText("QTY: 1 PCS", 145, 240, 2, [150, 240, 180]);
    // Slot kanan KOSONG (hanya alas kardus / bubble wrap kosong)
    c.fillRect(335, 95, 195, 220, [172, 132, 88]);
    c.strokeRect(335, 95, 195, 220, 2, [140, 102, 62]);
    c.drawText("(EMPTY SPACE)", 355, 195, 2, [115, 80, 46]);

    assets["EV-001-BUYER-1"] = finalizeAsset(
      "EV-001-BUYER-1",
      "evidence/ord-001/buyer-unboxing-missing-pb.png",
      c
    );
  }

  // 3. ORD-001 Buyer Shipping Label JNE001DEMO + Re-taped side seal
  {
    const c = new RgbCanvas(W, H, [194, 152, 104]);
    // Lakban samping tampak tumpang tindih / ditempel ulang
    c.fillRect(0, 40, 640, 36, [218, 198, 145]);
    c.fillRect(20, 58, 600, 28, [235, 222, 175]);
    c.drawText("TAPE OVERLAP / RE-SEALED", 170, 65, 2, [120, 95, 45]);
    // Stiker resi putih
    c.fillRect(110, 110, 420, 265, [252, 252, 252]);
    c.strokeRect(110, 110, 420, 265, 3, [35, 35, 35]);
    c.drawText("JNE EXPRESS", 140, 132, 4, [20, 55, 145]);
    c.drawText("RESI: JNE001DEMO", 140, 185, 3, [20, 20, 20]);
    c.drawText("ORDER: ORD-001", 140, 222, 3, [45, 45, 45]);
    c.drawBarcode(140, 265, 350, 75, 1001);

    assets["EV-001-BUYER-2"] = finalizeAsset(
      "EV-001-BUYER-2",
      "evidence/ord-001/buyer-label-jne.png",
      c
    );
  }

  // 4. ORD-002 Seller Sealed Shoe Box (isi sepatu tidak tampak)
  {
    const c = new RgbCanvas(W, H, [236, 235, 232]);
    c.fillRect(100, 70, 440, 280, [186, 142, 96]);
    c.strokeRect(100, 70, 440, 280, 4, [125, 88, 50]);
    // Lakban segel utuh melintang
    c.fillRect(100, 195, 440, 34, [226, 210, 168]);
    // Stiker resi kecil di atas dus tertutup
    c.fillRect(210, 105, 220, 75, [250, 250, 250]);
    c.strokeRect(210, 105, 220, 75, 2, [40, 40, 40]);
    c.drawText("SCP002DEMO", 232, 122, 3, [25, 25, 25]);
    c.drawText("ORD-002 | 600G", 236, 152, 2, [60, 60, 60]);
    c.drawText("SEALED SHOE BOX", 230, 265, 3, [95, 65, 35]);

    assets["EV-002-PACK-1"] = finalizeAsset(
      "EV-002-PACK-1",
      "evidence/ord-002/packing-box-sealed.png",
      c
    );
  }

  // 5. ORD-002 Buyer Received Wrong Shoe (RED Sneaker + Size EU 40 Tag!)
  {
    const c = new RgbCanvas(W, H, [240, 240, 244]);
    c.fillRect(60, 45, 520, 330, [205, 165, 120]);
    c.strokeRect(60, 45, 520, 330, 4, [140, 102, 64]);
    // Siluet sepatu warna MERAH menyala
    c.fillRect(95, 180, 250, 95, [215, 28, 36]);
    c.fillRect(110, 125, 130, 65, [225, 35, 42]);
    c.fillRect(90, 275, 265, 30, [248, 248, 248]);
    c.drawText("RED SNEAKER", 122, 215, 3, [255, 255, 255]);
    // Kartu close-up tag ukuran di lidah sepatu
    c.fillRect(375, 85, 180, 245, [252, 252, 252]);
    c.strokeRect(375, 85, 180, 245, 3, [30, 30, 30]);
    c.drawText("TONGUE TAG", 405, 110, 2, [80, 80, 80]);
    c.drawText("COLOR:", 405, 150, 2, [40, 40, 40]);
    c.drawText("MERAH", 405, 175, 3, [210, 25, 35]);
    c.drawText("SIZE:", 405, 225, 2, [40, 40, 40]);
    c.drawText("EU 40", 405, 252, 4, [20, 20, 20]);

    assets["EV-002-BUYER-1"] = finalizeAsset(
      "EV-002-BUYER-1",
      "evidence/ord-002/buyer-wrong-shoe-red-40.png",
      c
    );
  }

  // 6. ORD-002 Buyer Shipping Label SCP002DEMO (Intact box)
  {
    const c = new RgbCanvas(W, H, [188, 146, 98]);
    c.fillRect(110, 80, 420, 265, [252, 252, 252]);
    c.strokeRect(110, 80, 420, 265, 3, [30, 30, 30]);
    c.drawText("SICEPAT EKSPRES", 138, 105, 3, [195, 25, 35]);
    c.drawText("RESI: SCP002DEMO", 138, 155, 3, [20, 20, 20]);
    c.drawText("ORDER: ORD-002 | 600G", 138, 195, 2, [55, 55, 55]);
    c.drawBarcode(138, 235, 350, 75, 2002);

    assets["EV-002-BUYER-2"] = finalizeAsset(
      "EV-002-BUYER-2",
      "evidence/ord-002/buyer-label-sicepat.png",
      c
    );
  }

  // 7. ORD-003 Buyer Blurry/Dark Photo (gelap gulita & noise tidak terbaca, tanpa resi)
  {
    const c = new RgbCanvas(W, H, [18, 17, 20]);
    let s = 3003;
    for (let y = 0; y < H; y += 4) {
      for (let x = 0; x < W; x += 4) {
        s = (s * 1664525 + 1013904223) >>> 0;
        const dx = x - W / 2;
        const dy = y - H / 2;
        const distSq = dx * dx + dy * dy;
        const blob = distSq < 18_000 ? 12 : 0;
        const base = 12 + (s % 16) + blob;
        c.fillRect(x, y, 4, 4, [base + 3, base, base - 2]);
      }
    }

    assets["EV-003-BUYER-1"] = finalizeAsset(
      "EV-003-BUYER-1",
      "evidence/ord-003/buyer-blurry-dark.png",
      c
    );
  }

  // 8. ORD-004 Seller Packing Photo (750g Mechanical Keyboard — untuk demo komplain baru)
  {
    const c = new RgbCanvas(W, H, [235, 238, 242]);
    c.fillRect(100, 55, 440, 185, [192, 150, 104]);
    c.strokeRect(100, 55, 440, 185, 4, [130, 92, 54]);
    c.fillRect(135, 85, 370, 125, [248, 249, 252]);
    c.strokeRect(135, 85, 370, 125, 3, [60, 70, 85]);
    c.drawText("KEYBOARD WIRELESS K68", 160, 118, 2, [25, 30, 40]);
    c.drawText("WHITE - BROWN SWITCH", 165, 152, 2, [70, 85, 110]);
    c.fillRect(140, 245, 360, 125, [50, 58, 68]);
    c.fillRect(205, 270, 230, 62, [22, 58, 36]);
    c.drawText("0750 G", 232, 286, 5, [90, 255, 130]);
    c.drawText("ORD-004 | ANT004DEMO", 200, 344, 2, [220, 225, 235]);

    assets["EV-004-PACK-1"] = finalizeAsset(
      "EV-004-PACK-1",
      "evidence/ord-004/packing-keyboard-750g.png",
      c
    );
  }

  return assets;
}

export async function uploadDemoEvidenceAssets(
  supabaseAdmin: SupabaseClient,
  bucketName: string,
  assets: Record<string, GeneratedEvidenceAsset>
): Promise<void> {
  const entries = Object.values(assets);
  for (const asset of entries) {
    const { error } = await supabaseAdmin.storage
      .from(bucketName)
      .upload(asset.storagePath, asset.buffer, {
        contentType: asset.mimeType,
        upsert: true,
      });

    if (error) {
      throw new Error(
        `Gagal mengunggah aset bukti ${asset.storagePath} ke Supabase Storage: ${error.message}`
      );
    }
  }

  console.log(
    `\nBerhasil generate & upload ${entries.length} gambar PNG bukti asli ke bucket Supabase Storage "${bucketName}".`
  );
}
