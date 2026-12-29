# Nengahin

**Agen AI Penyelidik Sengketa Retur & Komplain E-Commerce**

Nengahin adalah aplikasi web (PWA) yang membantu tim pusat resolusi marketplace menyelesaikan sengketa komplain pembeli dan penjual secara objektif, transparan, dan dapat dipertanggungjawabkan. Agen AI menelusuri bukti lintas titik — mulai dari *listing*, pengepakan, pengiriman, penerimaan, hingga retur — lalu menyusun berkas kasus terstruktur sementara keputusan akhir tetap berada di tangan moderator manusia (*human-in-the-loop*).

> Dikembangkan oleh **Tim Nambo Line** (Universitas Indonesia) untuk **Tech League 2026 — Cabang Software Development** (*"Agentic Era: Human-AI Collaboration in the Digital Economy"*).

---

## Key Features

- **Penyelidikan Kasus Otomatis (*Custom Agent Loop*):** Agen memecah komplain menjadi sub-tugas dinamis (`parse_complaint`, `query_order_db`, `get_listing_snapshot`, `get_packing_evidence`, `track_shipment_api`, `check_return_policy_rag`, `compare_evidence`) dan menyusun ulang rencana (*adaptive replanning*) saat menemukan kontradiksi data.
- **Permintaan Bukti Spesifik:** Jika bukti belum memadai, agen memanggil `request_evidence()` dengan permintaan terarah sesuai jenis sengketa (mis. foto seluruh isi paket dan label resi).
- **Berkas Kasus Transparan (*Explainable Case File*):** Menyajikan kronologi, perbandingan bukti lintas titik, dugaan titik masalah, tingkat keyakinan, dan rekomendasi. Jika bukti tidak cukup, agen jujur menampilkan status **"Belum Bisa Dipastikan"**.
- **Dua Gerbang Kendali Manusia (*Human-in-the-Loop*):**
  - **Gerbang 1:** Pembeli dan penjual meninjau fakta yang sama, lalu mengonfirmasi atau membantah.
  - **Gerbang 2:** Semua aksi yang menyangkut uang (refund sandbox, klaim kurir) terkunci di dasbor moderator dan hanya berjalan setelah persetujuan. Moderator wajib menulis alasan jika menyimpang dari rekomendasi agen.
- **Pencatatan Log Audit Menyeluruh:** Setiap langkah agen, pemanggilan *tool*, dan keputusan manusia tersimpan di log audit (`append-only`).
- **Guardrails & Lingkungan Simulasi:** *Rate limiter*, batas iterasi & *timeout* agen, *idempotency key* di Gerbang 2, kontrol akses berbasis peran (RBAC), serta validasi berkas bukti. Seluruh layanan marketplace, kurir, dan pembayaran berjalan di lingkungan simulasi (*sandbox*) dengan data sintetis.

---

## Tech Stack

*(Akan diperbarui beserta versi final saat implementasi selesai)*

| Lapisan | Teknologi |
| --- | --- |
| Frontend (PWA) | Next.js & TypeScript *(in progress)* |
| Backend / API | Next.js Route Handlers / TypeScript *(in progress)* |
| Basis Data & Storage | PostgreSQL + Object Storage *(in progress)* |
| Agen AI (LLM & Vision) | Gemini API (`gemini-3.5-flash-lite` dengan fallback `gemini-3.1-flash-lite`) — *custom agent loop* |
| Hosting / Deployment | Vercel *(planned)* |

---

## System Prerequisites

- Node.js `>= 20.x` (disarankan LTS / `24.x`)
- `npm` atau package manager kompatibel
- PostgreSQL instance (lokal atau *managed*)
- API key Google AI Studio (Gemini API)

---

## Environment Variables

Salin file `.env.example` menjadi `.env.local` (jangan pernah commit file `.env` atau `.env.local` ke repositori):

```bash
cp .env.example .env.local
```

| Variabel | Deskripsi |
| --- | --- |
| `DATABASE_URL` | Connection string Supabase PostgreSQL (Transaction Pooler port `6543` untuk runtime aplikasi) |
| `DIRECT_URL` | Connection string Supabase PostgreSQL (Session Pooler port `5432` untuk `drizzle-kit push`/migrasi) |
| `SUPABASE_URL` | URL project Supabase (khusus server-side, jangan gunakan prefix `NEXT_PUBLIC_`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key Supabase untuk akses Storage (khusus server-side, jangan gunakan prefix `NEXT_PUBLIC_`) |
| `SUPABASE_STORAGE_BUCKET` | Nama bucket Supabase Storage untuk berkas bukti (default: `evidence`) |
| `LLM_API_KEY` | API key Gemini (khusus server-side, jangan gunakan prefix `NEXT_PUBLIC_`) |
| `LLM_MODEL` | Model LLM utama (default: `gemini-3.5-flash-lite`) |
| `LLM_FALLBACK_MODEL` | Model cadangan saat terjadi *rate limit* (`429`) (default: `gemini-3.1-flash-lite`) |
| `AGENT_MAX_STEPS` | Batas maksimum iterasi *custom agent loop* (default: `8`) |
| `RATE_LIMIT_PER_HOUR` | Batas permintaan investigasi agen per jam per IP (default: `20`) |

---

## Getting Started

> *Repository ini baru diinisialisasi. Langkah instalasi dan migrasi database akan dilengkapi seiring pengembangan aplikasi.*

```bash
# 1. Clone repositori
git clone https://github.com/NamboLine/nengahin.git
cd nengahin

# 2. Siapkan environment variables
cp .env.example .env.local
# Edit .env.local dan isi kredensial Anda

# 3. Instalasi dependensi & jalankan aplikasi (akan diperbarui)
# npm install
# npm run dev
```

---

## Usage Example

Tiga skenario utama yang disiapkan untuk demonstrasi dan pengujian mandiri (*smoke test*):

1. **Barang hilang di pengiriman:** Pembeli melaporkan hanya menerima sebagian barang, sementara penjual memiliki bukti pengepakan lengkap; agen mendeteksi selisih berat di titik transit kurir dan merekomendasikan klaim kurir + refund pembeli.
2. **Salah kirim oleh penjual:** Bukti pesanan/*listing* tidak cocok dengan foto barang yang diterima pembeli; agen menandai ketidaksesuaian pada tahap pengepakan penjual dan menyiapkan opsi penyelesaian untuk moderator.
3. **Bukti tidak cukup:** Bukti foto tidak jelas atau belum lengkap; agen menahan kesimpulan, memanggil `request_evidence()` dengan instruksi spesifik, dan menandai berkas sebagai **"Belum Bisa Dipastikan"**.

---

## Demo Credentials

Seluruh akun demo menggunakan data sintetis (atau dapat langsung diakses lewat fitur **1-Click Demo Role Switcher** `POST /api/auth/demo`):

| Peran | Nama | Email | Password |
| --- | --- | --- | --- |
| Moderator (Pusat Resolusi) | Moderator Demo | `moderator@nengahin.demo` | `demo1234` |
| Pembeli | Pembeli Demo | `buyer@nengahin.demo` | `demo1234` |
| Penjual (Toko Demo Nengahin) | Penjual Demo | `seller@nengahin.demo` | `demo1234` |

---

## License & Acknowledgments

- **Lisensi:** Dirilis di bawah [GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE).
- **Tim Nambo Line (Universitas Indonesia):**
  - Maulana Farrel Arvindra
  - Ahsan Rifqi Prasetyo
  - Amelinda Fedora Faragusti
  - Deodatus Kevin Sihaloho
- Seluruh data transaksi, pengiriman, dan pembayaran dalam proyek ini adalah **data sintetis** dalam lingkungan simulasi (*sandbox*) tanpa menggunakan data pribadi nyata.
- Foto bukti pada skenario demo adalah **gambar sintetis buatan AI**, bukan foto transaksi nyata.
- Dibangun untuk **Tech League 2026** oleh Google Developer Group on Campus IPB University.
