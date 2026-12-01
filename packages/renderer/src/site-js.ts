// Unico JavaScript del sitio publicado (T-037).
//
// POR QUE ES UN FICHERO Y NO CUATRO LINEAS SUELTAS: la pagina se publicaba con
// `script-src 'none'` y no habia ni un byte de JS. Para abrir una foto a pantalla
// completa o contar una cifra no hace falta un framework: hace falta un fichero
// pequeno, sin dependencias y auditable de una sentada. Todo lo que hay aqui es
// mejora progresiva: sin este fichero la pagina funciona entera (las cifras ya
// estan escritas en el HTML y las fotos se ven en la galeria).
//
// Reglas que no se rompen:
//   - Sin `eval` ni `new Function`: el texto que se ejecuta es este y solo este.
//   - Sin red y sin terceros: no se pide nada a ningun dominio.
//   - Ningun dato del dueno se interpola aqui: los textos se leen del DOM
//     (`textContent`, `alt`, `src`), asi que ni una comilla ni un `<` de un
//     titular pueden romper el script ni abrir una inyeccion. El unico HTML que
//     se escribe es una plantilla fija, con las etiquetas de un boton y una
//     imagen, nunca texto de nadie.
//   - Se sirve desde el propio sitio (`/site.js`) y el HTML lo carga con
//     `<script defer>`; solo la pagina que lo lleva pasa a `script-src 'self'`.
//
// TAMANO: menos de 3,5 KB sin minificar (3432 bytes). La prueba
// `site-js.test.mjs` lo fija para que nadie lo infle sin darse cuenta.
export const SITE_JS = String.raw`// site.js - unico JS del sitio: contadores de cifras y visor de la galeria.
// Sin dependencias, eval ni red: sin el, la pagina funciona igual.
(function () {
var D=document, L=D.documentElement.classList;
// Cifras: de 0 al valor al entrar en pantalla; con menos movimiento, nada.
var cs=D.querySelectorAll(".metrics__item dd");
var cnt=function(el){
var t=el.textContent||"", m=/(\d+(?:[.,]\d+)?)/.exec(t), t0=0;
if(!m)return;
var n=m[1], c=n.indexOf(",")>-1, fin=parseFloat(n.replace(",","."));
var d=(n.split(c?",":".")[1]||"").length;
if(fin<=0)return;
var paso=function(a){
t0=t0||a; var p=Math.min(1,(a-t0)/1200);
el.textContent=t.replace(n,(fin*p).toFixed(d).replace(".",c?",":"."));
if(p<1)requestAnimationFrame(paso);else el.textContent=t;
};
requestAnimationFrame(paso);
};
if(!matchMedia("(prefers-reduced-motion: reduce)").matches&&cs.length&&IntersectionObserver){
var io=new IntersectionObserver(function(es){
for(var i=0;i<es.length;i++)if(es[i].isIntersecting){io.unobserve(es[i].target);cnt(es[i].target);}
},{threshold:.5});
for(var i=0;i<cs.length;i++)io.observe(cs[i]);
}
// Video de fondo: con menos movimiento se PAUSA. "animation:none" no para un
// <video autoplay>; el CSS solo lo esconde cuando hay imagen de respaldo, y sin
// ella el que lo para es esto. Sin la preferencia no se toca nada.
if(matchMedia("(prefers-reduced-motion: reduce)").matches){
var vs=D.querySelectorAll(".image video");
for(var v=0;v<vs.length;v++)vs[v].pause();
}
// Galeria: visor con Escape, flechas, foco atrapado y foco devuelto al cerrar.
var fs=D.querySelectorAll(".gallery img"), capa, img, pos=0, foco, teclas;
if(!fs.length)return;
var pinta=function(){ img.src=fs[pos].currentSrc||fs[pos].src; img.alt=fs[pos].alt||""; };
var ir=function(d){ pos=(pos+d+fs.length)%fs.length; pinta(); };
var cierra=function(){
if(!capa)return;
L.remove("vista-abierta"); capa.remove(); capa=null;
D.removeEventListener("keydown",teclas); foco.focus();
};
teclas=function(e){
if(e.key==="Escape")return cierra();
if(e.key==="ArrowLeft")return ir(-1);
if(e.key==="ArrowRight")return ir(1);
// Foco atrapado: Tab no sale del dialogo.
if(e.key!=="Tab"||!capa)return;
var b=capa.querySelectorAll("button"), p=b[0], u=b[b.length-1];
if(e.shiftKey&&D.activeElement===p){e.preventDefault();u.focus();}
if(!e.shiftKey&&D.activeElement===u){e.preventDefault();p.focus();}
};
var abre=function(f){
if(capa)return;
foco=f; pos=[].indexOf.call(fs,f);
capa=D.createElement("div"); capa.className="vista";
capa.setAttribute("role","dialog"); capa.setAttribute("aria-modal","true"); capa.setAttribute("aria-label","Foto ampliada");
capa.innerHTML='<button class="vista__cerrar">Cerrar</button><img alt="">'+
(fs.length>1?'<button class="vista__prev" aria-label="Foto anterior">‹</button><button class="vista__next" aria-label="Foto siguiente">›</button>':"");
img=capa.getElementsByTagName("img")[0];
var bs=capa.querySelectorAll("button");
bs[0].onclick=cierra;
if(fs.length>1){bs[1].onclick=function(){ir(-1);};bs[2].onclick=function(){ir(1);};}
pinta();
D.body.appendChild(capa);
L.add("vista-abierta"); D.addEventListener("keydown",teclas);
// Fondo bloqueado; foco dentro.
bs[0].focus();
};
for(var j=0;j<fs.length;j++){
fs[j].setAttribute("role","button"); fs[j].tabIndex=0;
fs[j].onclick=function(e){abre(e.currentTarget);};
fs[j].onkeydown=function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();abre(e.currentTarget);}};
}
})();
`;

/**
 * ¿Esta pagina necesita `site.js`?
 *
 * Tres cosas lo usan: el visor de la galeria, los contadores de las cifras y la
 * pausa del video de fondo de la foto suelta. La tercera no es cosmetica: el CSS
 * no puede parar un `<video autoplay>`, y un video sin imagen de respaldo se
 * queda a la vista con «reducir movimiento», asi que sin este fichero no habria
 * forma de pararlo. Una pagina sin ninguna de las tres no lleva `<script>`, y
 * entonces su CSP sigue en `script-src 'none'`.
 *
 * La seccion `image` solo cuenta cuando TRAE VIDEO: una foto suelta no necesita
 * JavaScript para nada (T-043a fase 2). Antes bastaba el tipo de seccion, asi
 * que cualquier pagina con una foto abria la CSP a `'self'` sin tener nada que
 * ejecutar. Se mira el id ya recortado, igual que el renderer: un `video` vacio
 * no pinta `<video>` y tampoco pide el fichero.
 */
export function needsSiteScript(page: { sections: ReadonlyArray<{ type: string; props?: unknown }> }): boolean {
  return page.sections.some((s) => {
    if (s.type === "gallery" || s.type === "metrics") return true;
    if (s.type !== "image") return false;
    const video = (s.props as Record<string, unknown> | undefined)?.["video"];
    return typeof video === "string" && video.trim() !== "";
  });
}
