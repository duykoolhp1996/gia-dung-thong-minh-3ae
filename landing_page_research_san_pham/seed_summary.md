# Seed Summary — Product Selection & Research Management (`products_seed.js`)

## 1. Tổng quan nguồn dữ liệu
- **Global variable**: `window.PRODUCT_RESEARCH_SEED = { meta, defaults, qaCriteria, products }`
- **Tổng số SKU**: **35 SKUs** (từ 2 nhà cung cấp):
  - **Shenzhen Baolifeng Opto-Elec Co.,Ltd**: **32 SKU variants** (27 models)
    - Bộ 1: 14 models / 14 SKUs
    - Bộ 2: 13 models / 18 SKUs (các model có 2 biến thể: `BLF-PB443` 22.5W/35W, `BLF-PB444` 22.5W/35W, `BLF-PB922` 10k/20k, `BLF-PB037` 5k/10k, `BLF-PB553` 10k/20k)
  - **REMAX**: **3 SKUs** (`REMAX FC-13`, `REMAX FC-15`, `REMAX FP-110`)
- **Tiêu chí QA nguồn hàng (`qaCriteria`)**: **8 tiêu chí (A–H)** trích từ `landing_page_sac_du_phong/sheet_data.json`.

## 2. Phân bổ theo phân khúc & dải giá (USD)
| Phân khúc (`segment`) | Số SKU | Dải giá 3000 pcs | Dải giá 100 pcs |
| --- | ---: | --- | --- |
| `5V/2.1A` | 5 | `$4.40 – $7.55` | `$4.85 – $7.95` |
| `22.5W + PD20W` | 17 | `$5.20 – $11.45` *(FP-110 chưa có giá)* | `$5.65 – $12.20` *(FP-110 chưa có giá)* |
| `35W` | 2 | `$9.55 – $13.60` | `$10.15 – $14.20` |
| `MagSafe 15W` | 10 | `$8.90 – $13.30` | `$9.50 – $14.20` |
| `Ngoài trời / Đèn` | 1 | `$14.00` | `$14.90` |
| **Tổng cộng** | **35** | **`$4.40 – $14.00`** | **`$4.85 – $14.90`** |

## 3. Lưu ý & Cảnh báo dữ liệu (`warning`)
1. **Trùng mã `BLF-PB035`** (2 SKU trong seed):
   - `blf-pb035-ac-10000` (Bộ 1): Bản cắm tường AC đa chuẩn EU/UK/AU/KR/TH/IN/BR — `$14.20 / $13.90 / $13.60 / $13.30`.
   - `blf-pb035-alu-10000` (Bộ 2): Bản vỏ hợp kim nhôm từ tính 15W, 3C — `$9.80 / $9.60 / $9.40 / $9.20`.
2. **`BLF-PB029`**: Cột thông số ghi `CE/ROHS/FCC` (ảnh sản phẩm có logo `CCC`), nên `certs` giữ `["CE","ROHS","FCC"]` và gắn `warning` yêu cầu kiểm tra chứng thư 3C thật.
3. **REMAX `FC-13` & `FC-15`**: Báo giá nguồn chỉ ghi 1 mức giá xưởng (`$7.23 / ¥47.00` và `$11.08 / ¥72.00`), không chia bậc MOQ → gán đều cho cả 4 bậc MOQ `100/500/1000/3000` và giữ nguyên ghi chú tiền tệ gốc ở `originalPriceNote` + mã vạch ở `notes`.
4. **REMAX `FP-110`**: Chưa có giá xưởng trong ảnh → `pricesUsd` đặt `null` ở cả 4 bậc và gắn `warning`.

## 4. Schema của mỗi phần tử trong `products`
```js
{
  id: string,                // Unique slug (e.g. "blf-pb015-10000")
  model: string,             // Model code (e.g. "BLF-PB015", "REMAX FC-13")
  variantLabel: string,      // Compact capacity + power label
  supplier: string,          // "Shenzhen Baolifeng" | "REMAX"
  catalogBatch: string,      // "Bộ 1" | "Bộ 2" | "REMAX"
  segment: string,           // "5V/2.1A" | "22.5W + PD20W" | "35W" | "MagSafe 15W" | "Ngoài trời / Đèn" | "Khác"
  capacityMah: number,       // 5000 | 10000 | 20000
  powerW: string,            // e.g. "5V/2.1A", "22.5W + PD20W", "35W"
  colors: string[],          // Color options
  pricesUsd: { "100": number|null, "500": number|null, "1000": number|null, "3000": number|null },
  originalPriceNote: string, // Original currency/MOQ note
  certs: string[],           // e.g. ["CE", "ROHS", "FCC", "CCC"]
  hasNtc: boolean|null,      // true (explicitly stated) | null (unverified in quote)
  features: string,          // Key specs & features
  warning: string,           // Non-empty for flagged SKUs
  defaultStatus: string,     // "Mới"
  notes: string              // Barcodes, sourcing reminders
}
```
