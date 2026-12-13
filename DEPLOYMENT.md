# Panduan Deploy EduCloud Storage

Panduan ini menerbitkan frontend ke **Vercel**, menyimpan database dan dokumen di **Supabase**, serta menggunakan **GitHub** sebagai repositori kode. Deploy ke GitHub saja tidak menjalankan aplikasi; Vercel membangun dan melayani situs, sedangkan Supabase menyediakan backend.

## 1. Persiapan

- Akun GitHub, Supabase, dan Vercel.
- Node.js 20.19+ atau 22.12+ untuk pengujian lokal.
- Project ini sudah selesai di-build dengan `npm run build`.
- Gunakan hanya data contoh untuk tugas/demo; jangan unggah dokumen institusi yang sensitif.

## 2. Siapkan backend Supabase

1. Buka [Supabase](https://supabase.com/dashboard), buat project baru, pilih organisasi, nama project, region, dan password database. Simpan password database dengan aman.
2. Tunggu provisioning project selesai.
3. Di project, buka **SQL Editor → New query**. Jalankan file migration dari folder `supabase/migrations/` sesuai urutan nama:
   - Project baru: jalankan `202612110001_initial_schema.sql`, lalu `202612110002_permissions_and_bucket_names.sql`.
   - Project yang sudah menjalankan migration pertama: jalankan hanya `202612110002_permissions_and_bucket_names.sql`.

   File migration kedua memberikan izin tabel kepada role `authenticated` (tetap dibatasi RLS) dan menghapus batas format nama bucket lama.
4. Periksa **Table Editor**. Tabel `buckets`, `folders`, dan `files` harus tersedia. Tabel `buckets` harus memuat lima bucket wajib; tabel `folders` harus berisi folder contoh; Storage harus memuat bucket privat `educloud-files`.
5. Buka **Authentication → Providers → Email** dan pastikan provider email aktif.
6. Pada pengaturan **Authentication / Sign In**, aktifkan pendaftaran akun (Allow new users to sign up) agar pengunjung dapat mendaftar melalui halaman aplikasi. Aktifkan konfirmasi email jika ingin mewajibkan verifikasi sebelum masuk. Setiap akun yang berhasil masuk memiliki hak admin penuh untuk semua bucket dan file; untuk aplikasi produksi, jangan membuka pendaftaran publik sebelum menerapkan pembatasan akses per pengguna.
7. Dari **Project Settings → API** (atau **Data API**), salin **Project URL** dan **publishable key** (pada project lama dapat tertulis `anon`/`public` key). Nilai ini dipakai di aplikasi browser. Jangan salin atau menaruh `service_role`/secret key ke frontend atau GitHub.
8. (Opsional, untuk autentikasi email produksi) Atur Site URL dan redirect URLs ke domain Vercel di **Authentication → URL Configuration** setelah domain Vercel tersedia.

Migration menerapkan Row Level Security pada tabel dan objek Storage; operasi hanya dapat dilakukan oleh pengguna terautentikasi. Bucket objek bersifat privat dan unduhan menggunakan signed URL yang berlaku 60 detik. Dalam demonstrasi ini, semua akun yang mendaftar dan berhasil masuk memiliki hak admin penuh.

## 3. Simpan source code di GitHub

1. Buat repository baru di GitHub, misalnya `educloud-storage`. Untuk project tugas, repository dapat dibuat private atau public sesuai kebutuhan.
2. Dari terminal pada folder project:

   ```sh
   git init
   git add .
   git commit -m "Build EduCloud Storage"
   git branch -M main
   git remote add origin https://github.com/USERNAME/educloud-storage.git
   git push -u origin main
   ```

   Ganti `USERNAME` dengan nama akun/organisasi GitHub Anda. Jika folder sudah merupakan repository, cukup tambahkan remote yang sesuai dan push branch.
3. Pastikan `.env.local` tidak ikut terunggah. File tersebut sudah masuk `.gitignore`; hanya `.env.example` tanpa kredensial project yang ada di repository.
4. Jangan pernah menambahkan Supabase `service_role`/secret key atau password database ke file frontend, commit, issue, maupun log publik. Jika secret terlanjur terunggah, segera rotasi di dashboard layanan.

## 4. Deploy ke Vercel

1. Masuk ke [Vercel](https://vercel.com), pilih **Add New → Project**, lalu **Import Git Repository**.
2. Beri Vercel akses ke repository GitHub `educloud-storage`.
3. Biarkan framework terdeteksi sebagai **Vite**. Build command: `npm run build`; output directory: `dist`; install command: `npm install`.
4. Sebelum deploy, buka **Environment Variables** dan tambahkan:

   | Name | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | Project URL dari Supabase |
   | `VITE_SUPABASE_ANON_KEY` | Publishable key (atau anon/public key) dari Supabase |

   Tambahkan untuk **Production**, **Preview**, dan **Development** jika setiap environment akan dipakai. Nilai `VITE_*` masuk ke frontend yang dapat dilihat pengunjung; hanya publishable/anon key yang boleh digunakan, dengan RLS aktif.

5. Pilih **Deploy**. Tunggu proses build sukses, kemudian buka domain `*.vercel.app` yang diberikan.
6. Jika menambahkan atau mengganti environment variables sesudah deploy, lakukan **Redeploy** agar build frontend mengambil nilai terbaru.
7. Setiap push ke branch yang dikonfigurasi (umumnya `main`) akan memicu production deployment; pull request biasanya membuat Preview deployment.

Konfigurasi `vercel.json` mengarahkan route aplikasi kembali ke `index.html`, sehingga refresh di route frontend tidak menghasilkan 404.

## 5. Hubungkan domain Vercel ke Supabase Auth

1. Di Vercel, salin URL deployment final.
2. Di Supabase, buka **Authentication → URL Configuration**.
3. Atur **Site URL** ke domain production, misalnya `https://educloud-storage.vercel.app`.
4. Tambahkan domain tersebut ke **Redirect URLs**. Tambahkan domain Preview hanya jika alur auth preview memang akan diuji; jangan gunakan wildcard luas untuk production.
5. Simpan pengaturan. Untuk domain kustom, tambahkan domain di Vercel, selesaikan verifikasi DNS, lalu perbarui Site URL dan Redirect URLs di Supabase.

## 6. Verifikasi deployment

Gunakan akun admin dan file uji, bukan dokumen asli:

1. Buka URL publik di browser private/incognito: halaman login tampil dan data tidak dapat diakses sebelum login.
2. Masuk dengan akun admin. Pastikan dashboard menampilkan lima bucket wajib dan folder contoh.
3. Buat folder pada salah satu bucket, unggah PDF/DOCX/XLSX/JPG kecil lewat tombol dan drag-and-drop; pastikan file muncul pada folder tujuan.
4. Coba unggah format tidak didukung dan file di atas 25 MB; aplikasi harus menolaknya dengan pesan yang jelas.
5. Cari nama file, pastikan lokasi bucket/folder benar, unduh file, lalu buka file hasil unduhan.
6. Hapus satu file dan satu folder/bucket contoh hanya jika isinya aman untuk dihapus; konfirmasi harus muncul. Hindari menghapus bucket wajib selama demonstrasi.
7. Buat sedikitnya tiga file contoh di setiap bucket untuk memenuhi AT-06. Pastikan jumlah dan pencarian benar setelah refresh.
8. Uji URL dari perangkat/browser lain dan pastikan tidak bergantung pada localhost.
9. Di Supabase Storage, pastikan objek tersimpan di `educloud-files` yang privat, dengan folder virtual bernama bucket dan folder aplikasi. File lama dipindahkan ke struktur tersebut ketika workspace dimuat setelah rilis ini. URL unduhan bersifat sementara.

## 7. Pengembangan dan deployment ulang

Perubahan source → commit/push ke GitHub → Vercel menjalankan build dan deploy. Perubahan skema database perlu dijalankan secara terpisah di **Supabase SQL Editor** (atau melalui Supabase CLI/migration workflow yang dikelola). Jangan jalankan ulang migration awal untuk menghapus atau mereset data: migration mempertahankan bucket/folder yang ada dan membuat seed yang belum tersedia.

Untuk pemeriksaan lokal:

```sh
npm install
npm run build
npm run dev
```

## Batasan keamanan dan operasional

- Seluruh pengguna Supabase yang dapat login diberi hak admin atas semua bucket. Pendaftaran publik harus dinonaktifkan; jangan buat akun untuk pengguna umum.
- Tidak ada kuota total aplikasi atau paging untuk daftar besar. Batas 25 MiB berlaku per file dan dikonfigurasi pada Supabase Storage.
- Upload metadata dan objek storage melibatkan dua layanan. Jika operasi jaringan terputus di tengah proses, periksa tabel `files` dan objek `educloud-files` di Supabase sebelum mencoba ulang.
- Untuk penggunaan institusi sungguhan, tambahkan otorisasi berbasis peran/organisasi, backup, audit, aturan retensi, batas kuota, serta prosedur pemulihan sebelum menyimpan data sensitif.
