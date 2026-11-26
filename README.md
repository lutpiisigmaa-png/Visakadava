# Kawakib Haramain — Visa Operations v0.5

## Cara membuka
1. Ekstrak ZIP.
2. Letakkan seluruh file dalam satu folder.
3. Buka `index.html` dengan Preview / Live Server.

## Struktur file
```text
kawakib-visa-ops-v0.5/
├── index.html
├── styles.css
├── config.js
├── data.js
├── scanner.js
├── app.js
└── README.md
```

## Perubahan v0.5
- Pembaca mengklasifikasikan paspor, tiket penerbangan, booking hotel, dokumen campuran, atau dokumen yang belum dikenali.
- Pembacaan tiket mencoba mengenali rute, tanggal, jam, nomor penerbangan, dan arah.
- Rute menuju bandara Saudi (misalnya JED/MED) ditandai sebagai kedatangan; rute dari bandara Saudi ditandai sebagai kepulangan.
- Jika arah belum pasti, admin bisa memilih arah sebelum data disimpan.
- Satu tiket dapat membuat beberapa draft klien bila beberapa nama penumpang ditemukan.
- Hasil paspor dan tiket digabung berdasarkan nomor paspor atau nama yang cocok.
- Dokumen hotel dibaca menjadi data hotel, agreement, check-in/out, dan daftar tamu bila tersedia.
- Data hotel dengan nama tamu yang cocok ditautkan ke klien dan muncul pada format Daleel setelah klien dimasukkan ke part.
- Generator menampilkan tiga format sekaligus: Part internal, Tala (Arab), dan Daleel (Inggris).

## Batasan penting
- Pembaca saat ini menggunakan OCR di browser dan aturan ekstraksi, bukan model AI generatif/cloud. Kualitas hasil bergantung pada kualitas foto/PDF dan susunan teks dokumen.
- Semua hasil perlu diperiksa admin sebelum digunakan.
- Sistem dapat mencatat dan mengelola data booking/konfirmasi hotel, tetapi belum mengirim pemesanan nyata ke hotel/supplier. Pemesanan otomatis membutuhkan integrasi ke platform atau API supplier yang digunakan.
- Data tersimpan lokal di browser perangkat. Belum ada sinkronisasi antarperangkat atau database online.
- OCR memerlukan internet untuk memuat PDF.js dan Tesseract.js.
- File asli tidak disimpan permanen; yang disimpan adalah data hasil ekstraksi dan metadata dokumen.
