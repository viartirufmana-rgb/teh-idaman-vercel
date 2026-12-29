# Sistem Antrean Teh Idaman — Vercel Public

Versi publik dari sistem antrean Teh Idaman. Setelah ter-deploy ke Vercel, QR Masuk otomatis memakai alamat publik Vercel, jadi HP pelanggan bisa membuka halaman pemesanan dari jaringan apa pun.

## Yang dibutuhkan di Vercel

1. Project Vercel untuk folder ini.
2. Integrasi **Upstash Redis** dari Vercel Marketplace, dihubungkan ke project. Integrasi ini menyediakan environment variable `KV_REST_API_URL` dan `KV_REST_API_TOKEN` (atau `UPSTASH_REDIS_REST_URL` dan `UPSTASH_REDIS_REST_TOKEN`). Database ini menyimpan antrean supaya tiket pelanggan dan mode petugas melihat data yang sama.
3. Environment variable `ADMIN_PIN` untuk PIN petugas. Jangan memakai PIN bawaan untuk website publik.
4. Redeploy setelah integrasi dan environment variable ditambahkan.

Tanpa Redis, website tetap bisa tampil, tetapi data antrean di Vercel hanya tersimpan sementara di memori server dan bisa hilang atau tidak sama antar-request. Untuk pemakaian pelanggan, Redis wajib dihubungkan.

## Menjalankan lokal

```powershell
npm install
npm start
```

Lalu buka `http://localhost:3002`.

## Menu dan harga

- Tea Series: Original Tea Rp2.500; Lemon Tea, Tea Kampul, Leci Tea Rp5.000.
- Yakult Series Rp9.000: Yakult Mangga, Yakult Leci, Yakult Strawberry, Yakult Melon.
- Milky Series Rp10.000: Royal Choco Creamy, Choco Oreo, Caramel Creamy, Blackcurrant Creamy.
- Squash Series Rp8.000: Grape Squash, Leci Squash, Orange Squash, Strawberry Squash.

## Pemberitahuan pesanan selesai

Di halaman Tiket Saya ada tombol **Aktifkan Pemberitahuan**. Setelah pelanggan mengizinkan, HP akan menampilkan pemberitahuan browser, berbunyi, dan bergetar saat nomor dipanggil dan saat petugas menandai pesanan selesai. Halaman tiket harus tetap terbuka selama menunggu; pemberitahuan ini bukan WhatsApp dan tidak masuk kalau halaman ditutup.
