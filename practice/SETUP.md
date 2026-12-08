# MIY Golf Practice — cara guna

App: **https://miygolf.github.io/practice/**

## 1. Install kat phone coach
- **Android (Chrome):** buka link, tekan **Install** (atau menu ⋮ › *Install app*).
- **iPhone (Safari):** buka link, tekan butang Share ⬆︎ › **Add to Home Screen**.
- Buka app › **I'm the coach**.

## 2. Guna hari-hari
1. **+ Add student** — nama, level, handicap, no WhatsApp parent.
2. Lepas lesson: buka student › **+ Practice** › tekan **+ / −** untuk setiap drill (berapa bola masuk daripada 10). App kira *session score* /100.
3. Main course? **+ Round** — score, fairways, GIR, putts, up & down.
4. Lepas save, boleh terus **Send result on WhatsApp** ke parent.

Gred skor: 90+ Elite · 75+ Advanced · 60+ Solid · 40+ Developing · bawah 40 Building.
Drill sendiri boleh tambah dalam **Settings › Drills & scoring**.

## 3. Cloud sync (supaya parent dapat update live) — buat sekali je, ±5 minit
1. Buka **sheets.new** › buat Google Sheet baru, nama "MIY Practice Data".
2. Dalam Sheet: **Extensions › Apps Script**. Padam kod yang ada, paste semua kod dari
   [`backend/Code.gs`](backend/Code.gs) (dalam app ada butang *copy code*). Tekan Save.
3. **Deploy › New deployment** › pilih **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Tekan Deploy › Authorize (pilih akaun Google › Advanced › Go to project › Allow).
4. Copy **Web app URL** (hujung `/exec`) › paste dalam app: **Settings › Cloud sync › Connect**.

Semua data duduk dalam Google Sheet coach sendiri (tab `records`). Jangan ubah tab tu.

## 4. Share ke student / parent
Buka student › **Share** › **Send link on WhatsApp**.
- Parent buka link → nampak skor, graf & stats anak dia sahaja (bukan student lain).
- Parent/student boleh **log latihan sendiri** kat rumah → coach nampak tanda **NEW** kat nama student.
- Parent tak boleh ubah sesi yang coach isi.
- iPhone: kalau lepas *Add to Home Screen* app buka kosong, paste link tu sekali dalam kotak "Link from coach".
- Link bocor? **Share › Stop an old link working** — buat link baru, link lama mati.

## 5. Guna kat phone / tablet lain
**Settings › Use on another phone** › copy link › buka kat device lain. Link ni rahsia (akses penuh coach).

## Backup
**Settings › Backup › Export backup** simpan fail `.json`. Data pun ada dalam Google Sheet bila sync on.

## Update kod backend nanti
Apps Script › **Deploy › Manage deployments › ✎ Edit › Version: New version › Deploy** (URL kekal sama).
