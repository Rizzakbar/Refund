# Spesifikasi Keamanan Firestore (`security_spec.md`)

## 1. Invarian Data (Data Invariants)
1. **Isolasi PII Pelanggan**: Koleksi `/refundRequests/{requestId}` berisi PII (`NAMA_PLG`, `NO_TLP`, `ALAMAT`, `PERUMAHAN`, `KECAMATAN`) dan catatan internal (`KETERANGAN`, `KETERANGAN_CC`, `KETERANGAN_CASE`). Pelanggan publik dilarang keras membaca atau me-`list` koleksi ini.
2. **Indeks Pelacakan Mandiri Tanpa PII**: Koleksi `/refundLookups/{lookupId}` hanya menyimpan ringkasan tersamar (`NAMA_MASKED`, `CUSTOMER_TYPE`, `ACCT_ID`, `STATUS`, `PIC_SAAT_INI`, `stageTimestamps`, `fullPhoneHash`) dan hanya mengizinkan `get` tunggal oleh `lookupId` SHA-256 yang valid (`allow list: if false;`).
3. **Sinkronisasi Atomik (Atomicity Guarantee)**: Setiap pembuatan atau pembaruan pada `/refundRequests/{requestId}` wajib menulis `/refundLookups/{lookupId}` dalam `writeBatch` yang sama (`existsAfter` + `getAfter` memastikan `STATUS` dan `PIC_SAAT_INI` sinkron).
4. **Integritas Identitas & Anti-Eskalasi Peran**: Staf PIC tidak dapat membuat atau memodifikasi dokumen `/staffUsers/{uid}` atau `/admins/{uid}`; hanya Admin terverifikasi (`email_verified == true`) yang dapat mengelola peran staf.
5. **Integritas Temporal & Imutabilitas**: `createdAt` dan `updatedAt` wajib sama dengan `request.time`; `createdAt`, `createdByUid`, `ACCT_ID`, `CASE_ID`, `CUSTOMER_TYPE`, dan `lookupId` tidak dapat diubah setelah dibuat.
6. **Penguncian Status Terminal**: Dokumen berstatus `PAID` atau `REJ` terkunci dari pembaruan staf biasa (hanya Admin yang memiliki override).
7. **Validasi Ketat Payload & Ukuran String**: Semua string wajib memiliki batas `.size()`, ID dokumen wajib sesuai regex `^[a-zA-Z0-9_-]+$`, dan field liar ditolak oleh `keys().hasOnly(...)`.

## 2. The "Dirty Dozen" Payloads (12 Uji Penetrasi Negatif -> Wajib `PERMISSION_DENIED`)
1. **P1 — Shadow / Ghost Field Injection (Create)**: Mengirim payload CREATE `refundRequests` valid ditambah field liar `isApprovedOverride: true`.
2. **P2 — Email Spoofing (Unverified Admin Email)**: Token auth membawa email admin tetapi `email_verified: false`.
3. **P3 — PII Blanket Read / List Scraping**: Pengguna anonim atau non-staf melakukan `get` atau `list` pada `/refundRequests`.
4. **P4 — Public Lookup List Enumeration**: Pelanggan publik melakukan `list` pada `/refundLookups`.
5. **P5 — Identity Spoofing on Create**: Staf mengirim `createdByUid` milik user lain.
6. **P6 — State Shortcutting**: Staf `CS` atau `TECH` mencoba langsung mengubah `STATUS` menjadi `PAID` tanpa peran `FINANCE`.
7. **P7 — Terminal State Tampering**: Staf `FINANCE` mencoba mengubah dokumen yang sudah berstatus `PAID` kembali ke `APP`.
8. **P8 — Resource / ID Poisoning**: Membuat dokumen dengan ID panjang >128 karakter atau mengandung karakter ilegal (`../admin`).
9. **P9 — Value Poisoning on Update**: Staf `TECH` mengirim `KETERANGAN_CASE` berupa boolean atau string >500 karakter saat update ke `VER`.
10. **P10 — Client Timestamp Forgery**: Mengirim `createdAt` atau `updatedAt` palsu yang tidak sama dengan `request.time`.
11. **P11 — Orphaned / Unsynced Write**: Menulis `/refundRequests/{id}` tanpa menulis pasangan `/refundLookups/{lookupId}` dalam batch yang sama.
12. **P12 — Self-Assigned RBAC Escalation**: Pengguna biasa mencoba menulis dokumen `/staffUsers/$(uid)` atau `/admins/$(uid)` dengan `role: "ADMIN"`.
