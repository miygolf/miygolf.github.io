# 62 Grill Street Rewards — cara setup (Bahasa Melayu)

Sistem "tap, jadi member": pelanggan tap telefon pada sticker NFC → halaman daftar terbuka → siap jadi member. Tak perlu download app. Kumpul mata setiap kali makan, tebus menu percuma.

Alamat: **https://miygolf.github.io/62grillstreet/** (owner: tambah `?owner` di hujung)

## 1. Pasang pangkalan data (sekali sahaja)
1. Buka Supabase (projek yang sama; jadual 62 Grill Street berasingan dengan MIY Golf, awalan `g62_`) → **SQL Editor** → **New query**.
2. Tampal seluruh isi fail `62grillstreet/supabase.sql` → tekan **Run**. Selamat dijalankan banyak kali.
3. Jangan guna kunci *secret* di mana-mana. App hanya guna kunci *publishable* dan tak boleh baca jadual terus.

## 2. Sediakan owner
1. Buka `https://miygolf.github.io/62grillstreet/?owner`
2. Pilih **PIN owner** (4–8 digit) dan nama bisnes. Jangan kongsi dengan member.
3. Tab **Reward**: ubah reward (nama + mata). Tab **Tetapan**: kadar mata (asal 1 mata = RM1) dan bonus daftar (asal 20 mata).

## 3. Tulis tag NFC
- **Cara mudah (Android + Chrome):** `?owner` → Tetapan → **Tulis pautan ke tag NFC**, kemudian tap tag.
- **Atau** guna app percuma **NFC Tools** → Write → Add a record → URL → `https://miygolf.github.io/62grillstreet/` → Write.
- Guna sticker **NTAG213 / NTAG215**. Tampal di kaunter bayaran, atas meja atau pada struk/menu.
- Letak juga QR code untuk iPhone lama yang tak boleh baca NFC.

## 4. Guna setiap hari
- Reward asal: Free kopi (100 mata), Free hash brown (200), Free breakfast set (400). Ubah di tab Reward.
- **Member baru:** tap tag → isi nama, nombor telefon, PIN 4 digit → dapat bonus.
- **Lepas bayaran:** buka `?owner` → tab **Mata** → taip nombor telefon member → masukkan jumlah belanja (RM) → **Tambah mata**.
- **Tebus reward:** cari member → tekan **Tebus** pada reward.
- **Member lupa PIN / tukar telefon:** log masuk guna nombor telefon + PIN. Kalau lupa PIN, tak boleh reset sendiri lagi (minta saya tambah ciri reset).

## Keselamatan
- PIN member dan owner disimpan sebagai hash. 5 kali salah → dikunci 15 minit.
- Hanya owner (PIN) boleh tambah mata atau tebus reward.
- Mod demo: tambah `?demo` pada alamat (data palsu, di telefon sahaja). `?nodemo` untuk keluar.
