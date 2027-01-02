# Nengahin

**Agen AI Penyelidik Sengketa Retur & Komplain E-Commerce**

Nengahin adalah aplikasi web (PWA) yang membantu tim pusat resolusi marketplace menyelesaikan sengketa komplain pembeli dan penjual secara objektif, transparan, dan dapat dipertanggungjawabkan. Agen AI menelusuri bukti lintas titik — mulai dari *listing*, pengepakan, pengiriman, penerimaan, hingga retur — lalu menyusun berkas kasus terstruktur sementara keputusan akhir tetap berada di tangan moderator manusia (*human-in-the-loop*).

> **Aplikasi live:** https://nengahin.vercel.app
>
> Dikembangkan oleh **Tim Nambo Line** (Universitas Indonesia) untuk **Tech League 2026 — Cabang Software Development** (*"Agentic Era: Human-AI Collaboration in the Digital Economy"*).

---

## Key Features

- **Penyelidikan Kasus Otomatis (*Custom Agent Loop*):** Agen memakai *function calling* Gemini untuk memilih alat di setiap langkah (`parse_complaint`, `query_order_db`, `get_listing_snapshot`, `get_packing_evidence`, `track_shipment_api`, `check_return_policy_rag`, `compare_evidence`) dan menyusun ulang rencana (*adaptive replanning*) saat menemukan kontradiksi data.
- **Permintaan Bukti Spesifik:** Jika bukti belum memadai, agen memanggil `request_evidence()` dengan permintaan terarah sesuai jenis sengketa (mis. foto seluruh isi paket dan label resi).
- **Berkas Kasus Transparan (*Explainable Case File*):** Menyajikan kronologi, perbandingan bukti lintas titik, dugaan titik masalah, tingkat keyakinan, dan rekomendasi. Jika bukti tidak cukup, agen jujur menampilkan status **"Belum Bisa Dipastikan"**.
- **Dua Gerbang Kendali Manusia (*Human-in-the-Loop*):**
  - **Gerbang 1:** Pembeli dan penjual meninjau fakta yang sama, lalu mengonfirmasi atau membantah.
  - **Gerbang 2:** Semua aksi yang menyangkut uang (refund sandbox, klaim kurir) terkunci di dasbor moderator dan hanya berjalan setelah persetujuan. Moderator wajib menulis alasan jika menyimpang dari rekomendasi agen.
- **Pencatatan Log Audit Menyeluruh:** Setiap langkah agen, pemanggilan *tool*, dan keputusan manusia tersimpan di log audit (`append-only`).
- **Guardrails & Lingkungan Simulasi:** *Rate limiter*, batas iterasi & *timeout* agen, *idempotency key* di Gerbang 2, kontrol akses berbasis peran (RBAC), serta validasi berkas bukti. Seluruh layanan marketplace, kurir, dan pembayaran berjalan di lingkungan simulasi (*sandbox*) dengan data sintetis.

---

## Tech Stack

| Lapisan | Teknologi |
| --- | --- |
| Frontend (PWA) | Next.js 16.5.3 (App Router), React 19.3.1, TypeScript 5.9.3, Tailwind CSS 4.3.3 |
| Backend / API | Next.js Route Handlers, validasi Zod 4.6.7, sesi JWT dengan `jose` 6.3.1 |
| Basis Data & Storage | Supabase PostgreSQL + `pgvector`, Drizzle ORM 0.45.4, Supabase Storage (bucket privat) |
| Agen AI (LLM & Vision) | Gemini API lewat `@google/genai` 3.12.0: `gemini-3.5-flash-lite` dengan fallback `gemini-3.1-flash-lite`, *native function calling* dengan *custom agent loop* |
| RAG Kebijakan | `gemini-embedding-001` (768 dimensi) + pencarian *cosine* `pgvector`, dengan fallback kata kunci |
| Hosting & CI | Vercel, GitHub Actions |

---

## System Prerequisites

- Node.js `>= 22.13` (versi 22 LTS dipakai di CI)
- `npm`
- Project Supabase (PostgreSQL dengan ekstensi `vector`, dan Storage)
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
| `EMBEDDING_MODEL` | Model embedding untuk RAG kebijakan (default: `gemini-embedding-001`) |
| `AGENT_MAX_STEPS` | Batas maksimum iterasi *custom agent loop* (default: `8`) |
| `RATE_LIMIT_PER_HOUR` | Batas permintaan investigasi agen per jam per IP (default: `20`) |
| `AUTH_SECRET` | Kunci penanda tangan sesi JWT, minimal 32 karakter acak |
| `ALLOW_DEMO_LOGIN` | Isi `false` untuk mematikan login demo satu klik (default: aktif) |

---

## Getting Started

**1. Clone dan pasang dependensi**

```bash
git clone https://github.com/NamboLine/nengahin.git
cd nengahin
npm ci
```

**2. Siapkan Supabase**

- Aktifkan ekstensi `vector` lewat SQL Editor:

  ```sql
  create extension if not exists vector;
  ```

- Buat bucket Storage **privat** bernama `evidence`.

**3. Siapkan environment variables**

```bash
cp .env.example .env.local
```

Isi `.env.local` sesuai tabel di atas. `AUTH_SECRET` bisa dibuat dengan:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

**4. Buat tabel dan isi data demo**

```bash
npx drizzle-kit push
npm run db:seed
npm run db:embed-policies
```

`db:seed` bisa dijalankan berulang kali. Perintah ini **menghapus** kasus, keputusan, dan bukti tambahan pada pesanan demo `ORD-001` sampai `ORD-005`, lalu mengembalikannya ke kondisi awal.

**5. Jalankan aplikasi**

```bash
npm run dev
```

Buka http://localhost:3000/login, lalu pilih salah satu akun demo.

**6. Uji agen (opsional)**

```bash
npx tsx scripts/test-agent.ts        # data tiruan di memori
npx tsx scripts/test-agent.ts --db   # data demo dan foto dari Supabase
```

Kedua perintah memanggil Gemini API, jadi `LLM_API_KEY` wajib terisi.

### Otomasi GitHub Actions

| Workflow | Fungsi |
| --- | --- |
| `ci.yml` | Type check, lint, dan build di setiap pull request dan push ke `main` |
| `keep-alive.yml` | Ping `/api/health` setiap 2 hari |
| `reset-demo-data.yml` | Mengembalikan data demo setiap hari pukul 03.17 WIB. Butuh secret `DIRECT_URL`, `SUPABASE_URL`, dan `SUPABASE_SERVICE_ROLE_KEY` di repositori |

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
