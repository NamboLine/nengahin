## Ringkasan Perubahan
<!-- Jelaskan singkat apa yang diubah dan kenapa -->

## Jenis Perubahan
- [ ] Fitur baru (`feat`)
- [ ] Perbaikan bug (`fix`)
- [ ] Skema DB / Seed (`db`)
- [ ] Refactor / Dokumentasi / CI (`chore` / `docs`)

## Checklist Sebelum Merge
- [ ] `npx next typegen && npx tsc --noEmit` lulus tanpa error
- [ ] `npm run lint` dan `npm run build` lulus tanpa error
- [ ] Tidak ada secret / `.env.local` yang ikut ter-commit
- [ ] Jika ada perubahan skema DB: sudah `drizzle-kit push` & sinkron dengan ERD
- [ ] Jika ada env var baru: sudah ditambahkan placeholder-nya ke `.env.example`
