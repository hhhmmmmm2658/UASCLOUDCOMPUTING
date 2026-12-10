# EduCloud Storage

Aplikasi web pengelolaan dokumen institusi pendidikan berbasis React, TypeScript, Vite, dan Supabase. Dokumen disimpan pada private Supabase Storage; metadata bucket, folder, dan file disimpan di PostgreSQL. Login administrator diperlukan untuk membaca maupun mengubah data.

## Fitur

- Dashboard dengan ringkasan bucket, folder, file, serta ukuran penyimpanan.
- Lima bucket wajib dan folder contoh dibuat oleh migration Supabase.
- CRUD bucket dan folder (buat, lihat, ubah nama/deskripsi, hapus); penghapusan menampilkan konfirmasi.
- Upload melalui pemilih file atau drag-and-drop: PDF, DOCX, XLSX, JPG, maksimal 25 MB per file.
- Pencarian nama file, informasi file, ubah nama file, unduh dengan signed URL, dan hapus file.
- Objek Storage ditata dalam folder virtual `nama-bucket/nama-folder`; file lama dipindahkan otomatis saat workspace dimuat, tanpa mengubah tampilan.
- Supabase Auth untuk admin; kebijakan RLS membatasi database dan object storage kepada pengguna yang terautentikasi.
- Desain responsif untuk desktop dan layar kecil.

## Menjalankan secara lokal

1. Gunakan Node.js 20.19+ atau 22.12+.
2. Buat project Supabase dan jalankan semua file `supabase/migrations/*.sql` di SQL Editor menurut urutan nama file.
3. Buat akun administrator melalui **Supabase Dashboard → Authentication → Users → Add user**. Nonaktifkan pendaftaran publik di Authentication settings.
4. Salin `.env.example` sebagai `.env.local`, lalu isi URL project dan publishable/anon key Supabase. Jangan pernah menggunakan `service_role` key di frontend.
5. Jalankan:

   ```sh
   npm install
   npm run dev
   ```

6. Buka URL lokal yang dicetak Vite dan masuk menggunakan akun admin.

Batas ukuran storage pada migration adalah 25 MiB per file. Nama bucket boleh memakai huruf besar, angka, spasi, dan simbol; nama tidak boleh kosong dan harus unik. Setiap bucket wajib dan folder contoh disiapkan otomatis, tetapi file praktik UAS harus diunggah sendiri (minimal tiga file per bucket).

## Deployment

Panduan langkah demi langkah GitHub, Supabase, dan Vercel tersedia di [DEPLOYMENT.md](./DEPLOYMENT.md).

## Catatan keamanan

Aplikasi ini ditujukan untuk demonstrasi/UAS. Semua akun yang dibuat sebagai pengguna Supabase terautentikasi dapat mengelola seluruh bucket; hanya buat akun admin yang diperlukan dan nonaktifkan sign-up publik. Jangan menyimpan data mahasiswa/dosen yang sensitif atau data produksi tanpa autentikasi/otorisasi per pengguna, audit, backup, dan kebijakan retensi yang sesuai.
