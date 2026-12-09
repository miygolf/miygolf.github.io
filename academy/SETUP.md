# MIY Golf Academy — panduan setup

App untuk akademi yang ada ramai coach (contoh: RIISE Golf Academy).
Ini app **berasingan** daripada MIY Golf Practice (`/practice/`). Data, link dan Google Sheet dia lain. App lama tak terusik.

- **Head coach** (anda): nampak semua coach dan semua student.
- **Coach**: nampak student dia sendiri sahaja.
- **Parent / student**: nampak anak dia sahaja, dan boleh log latihan di rumah.

Link app: https://miygolf.github.io/academy/

## Buka / tutup app (ON / OFF)

Sekarang app ini **ON** (terbuka untuk coach dan parent). Bila **OFF**, sesiapa yang buka link nampak "Not open right now".

- Bila OFF, head coach masih boleh guna di phone sendiri: buka **https://miygolf.github.io/academy/?owner** sekali. Phone itu akan diingat.
- Untuk **ON**: di GitHub, buka fail `academy/index.html` › ✎ Edit › tukar `window.ACADEMY_OPEN = false;` jadi `true` › Commit. Atau minta Claude "on academy".
- Untuk **OFF** semula: tukar balik jadi `false`.
- Data tidak hilang bila OFF. Ia cuma sembunyi app.

## 1. Head coach: buat akademi (sekali sahaja)

1. Buka **https://miygolf.github.io/academy/?setup** di phone anda (kalau app OFF, guna `?owner&setup`).
2. Isi nama akademi (contoh: RIISE Golf Academy) dan nama anda. Tekan **I'm the head coach**.
3. Tekan **Install** (Android) atau Share › **Add to Home Screen** (iPhone).

## 2. Hidupkan cloud sync (sekali sahaja, ~5 minit)

Perlu sebelum boleh tambah coach atau share dengan parent.

1. Dalam app: ⚙ Settings › Cloud sync. Ikut 4 langkah di situ.
2. Guna akaun Google akademi. Buka script.google.com › **New project**.
3. Padam kod yang ada. Tekan **(copy code)** dalam app, paste, tekan Save.
   **Penting:** guna kod akademi ini, bukan kod app Practice yang lama.
4. **Deploy › New deployment › Web app**. Execute as: **Me**. Who has access: **Anyone**. Deploy › Authorize › Allow.
5. Copy **Web app URL** (hujung `/exec`), paste dalam app, tekan **Connect**.

Sheet "MIY Academy Data" akan dibuat dalam Google Drive akaun itu.

Tip phone: kalau script.google.com susah, hidupkan **Desktop site** (Chrome ⋮), atau buat langkah ini di laptop.
Kalau keluar "Request access", buka dalam tetingkap Incognito dengan satu akaun Google sahaja.

## 3. Tambah coach

1. Skrin utama › **+ Add coach**. Isi nama dan nombor WhatsApp coach.
2. Tekan **Add coach & make invite link** › **Send by WhatsApp**.
3. Coach buka link itu di phone dia, kemudian install app. Siap — dia nampak student dia sahaja.

Link hilang atau tersalah hantar? Buka coach itu › **Invite link** › "Link lost…" › **Make a new link**. Link lama terus tak boleh guna.

## 4. Student

- Coach tambah student sendiri (**+ Add student**). Student itu jadi milik coach tersebut.
- Head coach boleh tambah student untuk mana-mana coach: buka coach itu › **+ Add student**.
- **Pindah student**: buka student › **Coach: … Move ›** › pilih coach baru. Semua sejarah ikut student. Link parent masih boleh guna.

## 5. Buang coach

Buka coach › **Remove coach**. Link dia terus berhenti. Student dia kekal dalam akademi dan keluar di "Needs attention". Pindahkan mereka ke coach lain.

## 6. Parent

Coach buka student › **Share** › **Send link on WhatsApp**. Parent buka link itu dan nampak anak dia sahaja.

## 7. Drill akademi

Semua coach guna senarai drill yang sama, supaya markah boleh dibanding. Hanya head coach boleh tambah atau buang drill (⚙ Settings).

## Tukar logo

⚙ Settings › **Academy logo**: pilih **RIISE**, **MIY Golf**, atau **Upload a logo** (gambar sendiri, PNG/JPG, lebih cantik kalau segi empat sama).
Semua coach dan parent nampak logo baru selepas sync. Hanya head coach boleh tukar.
Ikon app di home screen phone mungkin kekal logo RIISE.

## 8. Guna di phone lain

- Head coach: ⚙ Settings › **Use on another phone**. Link ini bagi akses penuh, jangan share.
- Coach: ⚙ Settings › **Use on another phone** (link invite dia sendiri).

## 9. Update kod backend nanti

Paste kod baru di script.google.com › Save › **Deploy › Manage deployments** › ✎ Edit › Version: **New version** › Deploy. URL kekal sama.
