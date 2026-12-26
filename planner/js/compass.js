/* Direction of the Kaaba, and everything a phone needs to point there. No internet needed.
   Sources: NOAA/BGS World Magnetic Model 2025 (public domain, meant for 2025 to 2029) for the difference between magnetic and true north. */
const D=Math.PI/180,fix=(a,b=360)=>((a%b)+b)%b,atan2=(y,x)=>Math.atan2(y,x)/D,S=x=>Math.sin(x*D),C=x=>Math.cos(x*D);
export const KAABA=[21.4225,39.8262];
export const norm=a=>fix(a+180)-180; /* -180 to 180: how far to turn, minus is left */
export const qibla=(lat,lng)=>{const[a,b]=KAABA;return fix(atan2(S(b-lng),C(lat)*Math.tan(a*D)-S(lat)*C(b-lng)))};
export const km=(a,b,c=KAABA[0],d=KAABA[1])=>12742*Math.asin(Math.min(1,Math.sqrt(S((c-a)/2)**2+C(a)*C(c)*S((d-b)/2)**2)));
/* one line for each n,m: g h and their yearly change */
const W=`-29351.8 0 12 0,-1410.8 4545.4 9.7 -21.5,-2556.6 0 -11.6 0,2951.1 -3133.6 -5.2 -27.7,1649.3 -815.1 -8 -12.1,1361 0 -1.3 0,-2404.1 -56.6 -4.2 4,1243.8 237.5 0.4 -0.3,453.6 -549.5 -15.6 -4.1,895 0 -1.6 0,799.5 278.6 -2.4 -1.1,55.7 -133.9 -6 4.1,-281.1 212 5.6 1.6,12.1 -375.6 -7 -4.4,-233.2 0 0.6 0,368.9 45.4 1.4 -0.5,187.2 220.2 0 2.2,-138.7 -122.9 0.6 0.4,-142 43 2.2 1.7,20.9 106.1 0.9 1.9,64.4 0 -0.2 0,63.8 -18.4 -0.4 0.3,76.9 16.8 0.9 -1.6,-115.7 48.8 1.2 -0.4,-40.9 -59.8 -0.9 0.9,14.9 10.9 0.3 0.7,-60.7 72.7 0.9 0.9,79.5 0 -0 0,-77 -48.9 -0.1 0.6,-8.8 -14.4 -0.1 0.5,59.3 -1 0.5 -0.8,15.8 23.4 -0.1 0,2.5 -7.4 -0.8 -1,-11.1 -25.1 -0.8 0.6,14.2 -2.3 0.8 -0.2,23.2 0 -0.1 0,10.8 7.1 0.2 -0.2,-17.5 -12.6 0 0.5,2 11.4 0.5 -0.4,-21.7 -9.7 -0.1 0.4,16.9 12.7 0.3 -0.5,15 0.7 0.2 -0.6,-16.8 -5.2 -0 0.3,0.9 3.9 0.2 0.2,4.6 0 -0 0,7.8 -24.8 -0.1 -0.3,3 12.2 0.1 0.3,-0.2 8.3 0.3 -0.3,-2.5 -3.3 -0.3 0.3,-13.1 -5.2 0 0.2,2.4 7.2 0.3 -0.1,8.6 -0.6 -0.1 -0.2,-8.7 0.8 0.1 0.4,-12.9 10 -0.1 0.1,-1.3 0 0.1 0,-6.4 3.3 0 0,0.2 0 0.1 -0,2 2.4 0.1 -0.2,-1 5.3 -0 0.1,-0.6 -9.1 -0.3 -0.1,-0.9 0.4 0 0.1,1.5 -4.2 -0.1 0,0.9 -3.8 -0.1 -0.1,-2.7 0.9 -0 0.2,-3.9 -9.1 -0 -0,2.9 0 0 0,-1.5 0 -0 -0,-2.5 2.9 0 0.1,2.4 -0.6 0 -0,-0.6 0.2 0 0.1,-0.1 0.5 -0.1 -0,-0.6 -0.3 0 -0,-0.1 -1.2 -0 0.1,1.1 -1.7 -0.1 -0,-1 -2.9 -0.1 0,-0.2 -1.8 -0.1 0,2.6 -2.3 -0.1 0,-2 0 0 0,-0.2 -1.3 0 -0,0.3 0.7 -0 0,1.2 1 -0 -0.1,-1.3 -1.4 -0 0.1,0.6 -0 -0 -0,0.6 0.6 0.1 -0,0.5 -0.1 -0 -0,-0.1 0.8 0 0,-0.4 0.1 0 -0,-0.2 -1 -0.1 -0,-1.3 0.1 -0 0,-0.7 0.2 -0.1 -0.1`.split(",").map(x=>x.split(" ").map(Number));
/* magnetic declination in degrees, east positive */
export function declination(lat,lng,at=new Date()){const yr=Math.min(2031,Math.max(2024,at.getFullYear()+(at-new Date(at.getFullYear(),0,1))/31557600000)),t=yr-2025;lat=Math.max(-89.9,Math.min(89.9,lat));
  const A=6378.137,e2=.00669437999014,N=A/Math.sqrt(1-e2*S(lat)**2),x=N*C(lat),z=N*(1-e2)*S(lat),r=Math.hypot(x,z),gl=atan2(z,x),ct=S(gl),st=C(gl),P=[[1]],Q=[[0]];let X=0,Y=0,Z=0,i=0;
  for(let n=1;n<=12;n++){P[n]=[];Q[n]=[];for(let m=0;m<=n;m++){if(m===n){const k=n===1?1:Math.sqrt((2*n-1)/(2*n));P[n][n]=k*st*P[n-1][n-1];Q[n][n]=k*(st*Q[n-1][n-1]+ct*P[n-1][n-1])}
    else{const k=Math.sqrt(n*n-m*m),j=Math.sqrt((n-1)**2-m*m),p=(P[n-2]||[])[m]||0,q=(Q[n-2]||[])[m]||0;P[n][m]=((2*n-1)*ct*P[n-1][m]-j*p)/k;Q[n][m]=((2*n-1)*(ct*Q[n-1][m]-st*P[n-1][m])-j*q)/k}
    const [g0,h0,dg,dh]=W[i++],g=g0+t*dg,h=h0+t*dh,f=(6371.2/r)**(n+2),c=C(m*lng),s=S(m*lng);X+=f*(g*c+h*s)*Q[n][m];Y+=f*m*(g*s-h*c)*P[n][m]/st;Z-=f*(n+1)*(g*c+h*s)*P[n][m]}}
  const d=gl-lat;return atan2(Y,X*C(d)-Z*S(d))}
/* where the sun is: az from true north, el above the horizon (with refraction near it left out) */
export function sun(at,lat,lng){const d=at/864e5+2440587.5-2451545,g=357.529+.98560028*d,q=280.459+.98564736*d,L=q+1.915*S(g)+.02*S(2*g),e=23.439-.00000036*d,ra=atan2(C(e)*S(L),C(L)),dec=Math.asin(S(e)*S(L))/D,H=norm(280.46061837+360.98564736629*d+lng-ra);
  return {az:fix(atan2(-S(H),Math.tan(dec*D)*C(lat)-S(lat)*C(H))),el:Math.asin(S(lat)*S(dec)+C(lat)*C(dec)*C(H))/D}}
/* the two moments a year when the sun stands over the Kaaba: face it and you face the qibla. Within a day or two either side it is still within a degree */
export function overhead(from=new Date()){const out=[];for(const y of [from.getUTCFullYear(),from.getUTCFullYear()+1])for(const m of [4,6]){let best=[0,0];for(let d=m===4?25:12;d<=(m===4?31:19);d++){let a=Date.UTC(y,m,d,8,30),b=a+36e5*2;const el=t=>sun(new Date(t),...KAABA).el;while(b-a>2e4){const p=a+(b-a)/3,q=b-(b-a)/3;if(el(p)<el(q))a=p;else b=q}if(el(a)>best[0])best=[el(a),a]}if(best[1]>+from)out.push(new Date(Math.round(best[1]/6e4)*6e4))}return out}
/* the top of the phone, in degrees from the north that the sensor uses. Works flat, tilted and held upright: the top edge and the back of the phone point the same way */
export function headingOf(al,be,ga){const y=[-S(al)*C(be),C(al)*C(be)],z=[C(al)*S(ga)+S(al)*S(be)*C(ga),S(al)*S(ga)-C(al)*S(be)*C(ga)];return fix(atan2(y[0]-z[0],y[1]-z[1]))}
export const POINTS=["north","north-north-east","north-east","east-north-east","east","east-south-east","south-east","south-south-east","south","south-south-west","south-west","west-south-west","west","west-north-west","north-west","north-north-west"];
export const point=a=>POINTS[Math.round(fix(a)/22.5)%16];
/* ---- the sensor ---- */
/* Only headings measured from north are used. Android also sends a second kind that starts at a random direction; mixing the two makes the needle jump */
export const canAsk=()=>typeof window.DeviceOrientationEvent==="function"&&typeof DeviceOrientationEvent.requestPermission==="function";
const angle=()=>(screen.orientation&&screen.orientation.angle)||window.orientation||0;
export function reading(e,abs){let h=null,acc=null;
  if(typeof e.webkitCompassHeading==="number"){acc=typeof e.webkitCompassAccuracy==="number"?e.webkitCompassAccuracy:null;if(e.webkitCompassHeading<0||(acc!=null&&acc<0))return {bad:true};h=e.webkitCompassHeading}
  else if((abs||e.absolute===true)&&typeof e.alpha==="number")h=headingOf(e.alpha,e.beta||0,e.gamma||0);
  return h==null?null:{h:fix(h+angle()),acc}}
/* watch(cb): cb({h,acc}) at most once a frame, with h smoothed and in magnetic degrees; cb({none}) when nothing usable arrives; returns stop() */
export function watch(cb,wait=3000){let vx=0,vy=0,has=false,acc=null,raf=0,last=0,abs=false,bad=false,dead=false;
  const put=(r,t)=>{const k=has?1-Math.exp(-Math.min(500,t-last)/140):1;last=t;vx+=k*(S(r.h)-vx);vy+=k*(C(r.h)-vy);has=true;acc=r.acc;bad=false;if(!raf)raf=requestAnimationFrame(()=>{raf=0;if(!dead)cb({h:fix(atan2(vx,vy)),acc})})};
  const on=e=>{const isAbs=e.type==="deviceorientationabsolute";if(abs&&!isAbs)return;const r=reading(e,isAbs);if(!r)return;if(r.bad){if(!bad){bad=true;cb({bad:true})}return}if(isAbs)abs=true;put(r,e.timeStamp||performance.now())};
  addEventListener("deviceorientationabsolute",on);addEventListener("deviceorientation",on);
  const t=setTimeout(()=>{if(!has&&!bad)cb({none:true})},wait);
  return ()=>{dead=true;clearTimeout(t);cancelAnimationFrame(raf);removeEventListener("deviceorientationabsolute",on);removeEventListener("deviceorientation",on)}}
