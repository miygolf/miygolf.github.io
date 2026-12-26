/* Official JAKIM times are fetched once a year per zone (e-Solat) and kept. Without them, a calculation on the device stands in and is labelled as an estimate. */
import {pad,parse,iso,diff} from "./util.js";
/* code: [name, latitude, longitude] of the main town, used for the estimate and, until the user gives a location, for the qibla */
export const ZONES={SGR01:["Gombak, Petaling, Sepang, Hulu Langat, Hulu Selangor, Shah Alam",3.07,101.52],SGR02:["Kuala Selangor, Sabak Bernam",3.34,101.25],SGR03:["Klang, Kuala Langat",3.03,101.44],WLY01:["Kuala Lumpur, Putrajaya",3.139,101.687],WLY02:["Labuan",5.28,115.24],
JHR01:["Pulau Aur, Pulau Pemanggil",2.45,104.52],JHR02:["Johor Bahru, Kota Tinggi, Mersing, Kulai",1.49,103.74],JHR03:["Kluang, Pontian",2.03,103.32],JHR04:["Batu Pahat, Muar, Segamat, Gemas, Tangkak",1.85,102.93],
KDH01:["Kota Setar, Kubang Pasu, Pokok Sena",6.12,100.37],KDH02:["Kuala Muda, Yan, Pendang",5.65,100.49],KDH03:["Padang Terap, Sik",6.11,100.74],KDH04:["Baling",5.68,100.92],KDH05:["Bandar Baharu, Kulim",5.37,100.56],KDH06:["Langkawi",6.32,99.85],KDH07:["Puncak Gunung Jerai",5.79,100.43],
KTN01:["Kota Bharu, Bachok, Pasir Mas, Tanah Merah, Kuala Krai",6.13,102.24],KTN02:["Gua Musang, Jeli, Lojing",4.88,101.97],MLK01:["Melaka",2.19,102.25],
NGS01:["Tampin, Jempol",2.47,102.23],NGS02:["Jelebu, Kuala Pilah, Rembau",2.74,102.25],NGS03:["Port Dickson, Seremban",2.73,101.94],
PHG01:["Pulau Tioman",2.79,104.17],PHG02:["Kuantan, Pekan, Muadzam Shah",3.81,103.33],PHG03:["Jerantut, Temerloh, Maran, Bera, Jengka",3.45,102.42],PHG04:["Bentong, Lipis, Raub",3.52,101.91],PHG05:["Genting Sempah, Janda Baik, Bukit Tinggi",3.35,101.84],PHG06:["Cameron Highlands, Genting Highlands, Bukit Fraser",4.47,101.38],PHG07:["Rompin, Endau, Pontian",2.8,103.49],
PRK01:["Tapah, Slim River, Tanjung Malim",4.2,101.26],PRK02:["Ipoh, Kuala Kangsar, Batu Gajah, Kampar",4.6,101.08],PRK03:["Lenggong, Pengkalan Hulu, Grik",5.43,101.13],PRK04:["Temengor, Belum",5.55,101.35],PRK05:["Teluk Intan, Lumut, Sitiawan, Pangkor, Seri Iskandar",4.22,100.7],PRK06:["Taiping, Selama, Bagan Serai, Parit Buntar",4.85,100.74],PRK07:["Bukit Larut",4.86,100.79],PLS01:["Perlis",6.44,100.2],PNG01:["Pulau Pinang",5.41,100.33],
SBH01:["Sandakan (Timur), Sukau",5.84,118.12],SBH02:["Beluran, Telupid, Sandakan (Barat)",5.9,117.55],SBH03:["Lahad Datu, Semporna, Kunak",5.03,118.34],SBH04:["Tawau, Kalabakan",4.25,117.89],SBH05:["Kudat, Kota Marudu, Pitas",6.88,116.84],SBH06:["Gunung Kinabalu",6.08,116.56],SBH07:["Kota Kinabalu, Ranau, Tuaran, Penampang, Papar",5.98,116.07],SBH08:["Keningau, Tambunan, Pensiangan",5.34,116.16],SBH09:["Beaufort, Sipitang, Tenom",5.35,115.75],
SWK01:["Limbang, Lawas",4.75,115.0],SWK02:["Miri, Niah, Marudi",4.4,113.99],SWK03:["Bintulu, Belaga, Tatau",3.17,113.04],SWK04:["Sibu, Mukah, Kapit",2.29,111.83],SWK05:["Sarikei, Bintangor, Daro",2.12,111.52],SWK06:["Sri Aman, Betong, Saratok",1.24,111.46],SWK07:["Serian, Samarahan, Simunjan",1.46,110.5],SWK08:["Kuching, Bau, Lundu",1.55,110.35],SWK09:["Kampung Patarikan",4.75,115.35],
TRG01:["Kuala Terengganu, Marang, Kuala Nerus",5.33,103.14],TRG02:["Besut, Setiu",5.75,102.55],TRG03:["Hulu Terengganu",5.07,103.0],TRG04:["Dungun, Kemaman",4.75,103.42]};
export const STATES={SGR:"Selangor",WLY:"Wilayah Persekutuan",JHR:"Johor",KDH:"Kedah",KTN:"Kelantan",MLK:"Melaka",NGS:"Negeri Sembilan",PHG:"Pahang",PRK:"Perak",PLS:"Perlis",PNG:"Pulau Pinang",SBH:"Sabah",SWK:"Sarawak",TRG:"Terengganu"};
export const PR=[["fajr","Subuh","Fajr"],["syuruk","Syuruk","Sunrise"],["dhuhr","Zohor","Dhuhr"],["asr","Asar","Asr"],["maghrib","Maghrib","Maghrib"],["isha","Isyak","Isha"]];
const D=Math.PI/180,sin=x=>Math.sin(x*D),cos=x=>Math.cos(x*D),tan=x=>Math.tan(x*D),fix=(a,b)=>((a%b)+b)%b;
function sun(jd){const d=jd-2451545,g=fix(357.529+.98560028*d,360),q=fix(280.459+.98564736*d,360),L=fix(q+1.915*sin(g)+.02*sin(2*g),360),e=23.439-.00000036*d;const ra=fix(Math.atan2(cos(e)*sin(L),cos(L))/D/15,24);return {dec:Math.asin(sin(e)*sin(L))/D,eq:q/15-ra}}
/* Fajr and Isha at 18 degrees, Asr shadow 1 (Shafi'i), GMT+8. JAKIM's own times are for a whole zone, so a point calculation is up to 3 minutes off either way. The minutes added here put the end of Subuh never later, and Zohor, Asar, Maghrib and Isyak never earlier, than the official times of 2026 and 2027 for Selangor and Kuala Lumpur. Subuh itself can be 3 minutes off both ways, which the screen says. */
export function calc(date,lat,lng){const p=parse(date),jd=Date.UTC(p.getFullYear(),p.getMonth(),p.getDate())/864e5+2440587.5-lng/360;
  const noon=h=>{const s=sun(jd+h/24);return fix(12-s.eq,24)},ang=(a,h,dir)=>{const s=sun(jd+h/24),x=(-sin(a)-sin(s.dec)*sin(lat))/(cos(s.dec)*cos(lat));return noon(h)+dir*Math.acos(Math.max(-1,Math.min(1,x)))/D/15};
  const asr=h=>{const s=sun(jd+h/24),a=Math.atan(1/(1+tan(Math.abs(lat-s.dec))))/D;return ang(-a,h,1)};
  const f=(t,add)=>{let m=Math.ceil((t+8-lng/15)*60)+add;return pad(Math.floor(m/60)%24)+":"+pad(m%60)};
  return {fajr:f(ang(18,5,-1),0),syuruk:f(ang(.833,6,-1),-3),dhuhr:f(noon(12),3),asr:f(asr(15),3),maghrib:f(ang(.833,18,1),3),isha:f(ang(18,19,1),3),est:true}}
const KEY=(z,y)=>`miyPlanner.solat.${z}.${y}`,mem={};
/* stored as one compact line a day: hijri,fajr,syuruk,dhuhr,asr,maghrib,isha */
export function pack(json){const M={Jan:1,Feb:2,Mac:3,Mar:3,Apr:4,Mei:5,May:5,Jun:6,Jul:7,Ogos:8,Ogo:8,Aug:8,Sep:9,Okt:10,Oct:10,Nov:11,Dis:12,Dec:12},o={};
  for(const p of json.prayerTime||[]){const[d,m,y]=p.date.split("-");if(!M[m])continue;const t=k=>/^\d\d:\d\d/.test(p[k])?p[k].slice(0,5):"";o[`${y}-${pad(M[m])}-${pad(+d)}`]=[p.hijri,...PR.map(x=>t(x[0]))].join(",")}return o}
function yearData(z,y){const k=KEY(z,y);if(!(k in mem)){try{mem[k]=JSON.parse(localStorage.getItem(k)||"null")}catch(e){mem[k]=null}}return mem[k]}
export function times(date,zone){const z=ZONES[zone]?zone:"SGR01",d=yearData(z,date.slice(0,4)),row=d&&d[date];
  if(row){const a=row.split(",");if(a.slice(1).every(Boolean))return {hijri:a[0],fajr:a[1],syuruk:a[2],dhuhr:a[3],asr:a[4],maghrib:a[5],isha:a[6],est:false}}
  return {...calc(date,ZONES[z][1],ZONES[z][2]),hijri:hijriOf(date)}}
export const HM=["Muharram","Safar","Rabiulawal","Rabiulakhir","Jamadilawal","Jamadilakhir","Rejab","Syaaban","Ramadan","Syawal","Zulkaedah","Zulhijjah"];
export const hijriText=h=>{if(!h)return"";const[y,m,d]=h.split("-").map(Number);return `${d} ${HM[m-1]} ${y}H`};
function hijriOf(date){try{const p=Object.fromEntries(new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn",{day:"numeric",month:"numeric",year:"numeric"}).formatToParts(parse(date)).map(x=>[x.type,x.value]));return `${p.year}-${pad(p.month)}-${pad(p.day)}`}catch(e){return""}}
/* one request a year; the zone is the only thing sent */
export async function fetchYear(zone,y){const z=ZONES[zone]?zone:"SGR01";if(yearData(z,y))return true;
  const f=new URLSearchParams({datestart:`${y}-01-01`,dateend:`${y}-12-31`});
  const r=await fetch(`https://www.e-solat.gov.my/index.php?r=esolatApi/takwimsolat&period=duration&zone=${z}`,{method:"POST",body:f});if(!r.ok)throw new Error("e-Solat "+r.status);
  const o=pack(await r.json());if(Object.keys(o).length<360)throw new Error("e-Solat has no times for "+y+" yet");mem[KEY(z,y)]=o;try{localStorage.setItem(KEY(z,y),JSON.stringify(o))}catch(e){}return true}
export const hasYear=(z,y)=>!!yearData(z,y);
export function next(zone,date,now){const t=times(date,zone);for(const [k,n] of PR)if(k!=="syuruk"&&t[k]>now)return {k,name:n,at:t[k],mins:toM(t[k])-toM(now)};
  const d=parse(date);d.setDate(d.getDate()+1);const u=times(iso(d),zone);return {k:"fajr",name:"Subuh",at:u.fajr,mins:1440-toM(now)+toM(u.fajr),tomorrow:true}}
const toM=t=>+t.slice(0,2)*60+ +t.slice(3);
