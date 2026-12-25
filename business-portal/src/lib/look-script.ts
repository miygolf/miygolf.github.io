// The colours before the first paint, and the names under which the choice is kept on the device.
export const LOOK = "look", MODE = "look-mode", LOOK_EVENT = "look-change";
const TOP = { earth: ["#173d29", "#143423"], navy: ["#14284b", "#14284b"] }; // --brand in globals.css
/**
 * Runs in <head> before the first paint, so there is no flash of the wrong colours. The page itself stays the same for
 * everyone (the offline drafts page is a stored file), which is why this is not a cookie.
 */
export const LOOK_SCRIPT = `(function(){var T=${JSON.stringify(TOP)},d=document,h=d.documentElement,q=matchMedia("(prefers-color-scheme: dark)");function a(){var l,m;try{l=localStorage.getItem("${LOOK}");m=localStorage.getItem("${MODE}")}catch(e){}var n=l==="navy",k=m==="dark"||(m==="auto"&&q.matches);if(n)h.setAttribute("data-look","navy");else h.removeAttribute("data-look");if(k)h.setAttribute("data-dark","");else h.removeAttribute("data-dark");var c=d.querySelector('meta[name="theme-color"]');if(c)c.setAttribute("content",T[n?"navy":"earth"][k?1:0])}a();d.addEventListener("DOMContentLoaded",a);addEventListener("${LOOK_EVENT}",a);addEventListener("storage",a);if(q.addEventListener)q.addEventListener("change",a)})()`;
