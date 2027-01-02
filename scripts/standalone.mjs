/**
 * Builds the offline edition: ONE self-contained HTML file with the CSS, the
 * Latin font subsets, the official vector logos, every image, the hero film and
 * its description track embedded as data URIs. No network requests, no server.
 *
 * Designed for Android, iOS and WhatsApp's document viewer:
 *  - content, galleries (native scroll-snap), accordions (<details>) and the film
 *    (native autoplay/poster/controls) all work with JavaScript disabled, as in
 *    iOS Quick Look;
 *  - an optional inline script (ES2017, no dependencies) only adds polish: a
 *    quiet pause control, offscreen pausing, reduced-motion/save-data respect,
 *    and previous/next buttons for galleries on pointer devices.
 */
import { readFileSync, writeFileSync, mkdirSync, statSync, rmSync, copyFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

const MIME = { '.webp': 'image/webp', '.jpg': 'image/jpeg', '.avif': 'image/avif', '.png': 'image/png', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm', '.vtt': 'text/vtt', '.woff2': 'font/woff2' };
const dataUri = (file) => `data:${MIME[extname(file)] ?? 'application/octet-stream'};base64,${readFileSync(file).toString('base64')}`;

const KEEP_FONTS = [/geist-latin-wght-normal-/, /geist-mono-latin-wght-normal-/, /cormorant-garamond-latin-400-normal-/];

function inlineCss(css, clientDir) {
  return css.replace(/@font-face\s*\{[^}]*\}/g, (block) => {
    const m = /url\((?:["']?)\/assets\/([^)"']+\.woff2)(?:["']?)\)/.exec(block);
    if (!m || !KEEP_FONTS.some((re) => re.test(m[1]))) return ''; // drop non-Latin subsets and unused styles
    return block.replace(/src:[^;}]*/, `src:url(${dataUri(join(clientDir, 'assets', m[1]))}) format("woff2")`);
  });
}

const SCRIPT = `(function(){
  var d=document,w=window;
  var reduce=w.matchMedia&&w.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var c=navigator.connection,save=!!(c&&c.saveData);
  var v=d.querySelector('[data-sa-film]');
  // While the film is being watched with sound it is shown whole and stays still in its frame,
  // so its controls never slide out of view; the poster and the silent loop keep their framing.
  var layer=v&&(v.closest('[data-parallax-layer]')||v.parentNode),cc=[];
  if(v){
    v.addEventListener('play',function(){if(!v.muted)layer.setAttribute('data-watching','');});
    v.addEventListener('ended',function(){layer.removeAttribute('data-watching');});
  }
  // One film with sound at a time: starting (or unmuting) one pauses any other.
  var alone=function(e){
    var x=e.target;if(x.tagName!=='VIDEO'||x.paused||x.muted)return;
    Array.prototype.forEach.call(d.querySelectorAll('video'),function(o){if(o!==x&&!o.paused&&!o.muted)o.pause();});
  };
  d.addEventListener('play',alone,true);d.addEventListener('volumechange',alone,true);
  // Without script the film is a poster with native controls (tap to play, with sound).
  // With script, and when motion and data are welcome, it becomes a muted ambient loop with
  // Pause and "Watch the film" (restarts with sound and native controls), as on the site.
  if(v&&!reduce&&!save){
    var frame=v.closest('[data-parallax-frame]')||v.parentNode;
    v.removeAttribute('controls');v.muted=true;v.loop=true;
    var bar=d.createElement('div');bar.className='sa-film-bar';
    var wb=d.createElement('button');wb.type='button';wb.className='sa-film-btn';
    wb.appendChild(d.createTextNode('Watch the film '));
    var dur=d.createElement('span');dur.setAttribute('aria-hidden','true');dur.className='sa-film-dur';dur.textContent=v.getAttribute('data-duration')||'';wb.appendChild(dur);
    var sr=d.createElement('span');sr.className='sr-only';sr.textContent=', with sound';wb.appendChild(sr);
    var pb=d.createElement('button');pb.type='button';pb.className='sa-film-btn';
    var set=function(){var p=!v.paused;pb.textContent=p?'Pause':'Play';pb.setAttribute('aria-label',p?'Pause film':'Play film');};
    pb.addEventListener('click',function(){if(v.paused){v.play().catch(function(){});}else{v.pause();}});
    wb.addEventListener('click',function(){v.loop=false;v.muted=false;layer.setAttribute('data-watching','');cc.forEach(function(t){t.mode='showing';});v.currentTime=0;v.controls=true;bar.hidden=true;v.play().catch(function(){});v.focus();});
    // At the end the film leaves the full screen it was watched in, goes back to the silent loop, and the focus returns to
    // the button. The loop starts only once full screen has closed: started during it, Safari's engine can stay at 0:00.
    v.addEventListener('ended',function(){
      var had=d.activeElement===v;
      cc=Array.prototype.filter.call(v.textTracks,function(t){return t.mode==='showing';});cc.forEach(function(t){t.mode='disabled';});
      v.controls=false;v.muted=true;bar.hidden=false;
      var back=function(){v.loop=true;v.currentTime=0;v.play().catch(function(){});if(had)wb.focus({preventScroll:true});};
      if(d.fullscreenElement===v)d.exitFullscreen().then(back,back);
      else if(v.webkitDisplayingFullscreen&&v.webkitExitFullscreen){v.addEventListener('webkitendfullscreen',back,{once:true});v.webkitExitFullscreen();}
      else back();
    });
    v.addEventListener('play',set);v.addEventListener('pause',set);
    bar.appendChild(pb);bar.appendChild(wb);frame.appendChild(bar);
    var pr=v.play();if(pr&&pr.catch)pr.catch(function(){});
    set();
    if('IntersectionObserver' in w){new IntersectionObserver(function(es){es.forEach(function(e){if(!v.muted)return;if(!e.isIntersecting&&!v.paused){v.pause();v.setAttribute('data-resume','1');}else if(e.isIntersecting&&v.getAttribute('data-resume')){v.removeAttribute('data-resume');v.play().catch(function(){});}});},{threshold:0.1}).observe(v);}
  }
  Array.prototype.forEach.call(d.querySelectorAll('[data-sa-rail]'),function(rail){
    ['prev','next'].forEach(function(dir){
      var bt=d.createElement('button');bt.type='button';bt.className='sa-rail-btn sa-rail-'+dir;
      bt.setAttribute('aria-label',dir==='prev'?'Previous image':'Next image');bt.textContent=dir==='prev'?'\\u2190':'\\u2192';
      bt.addEventListener('click',function(){rail.scrollBy({left:(dir==='prev'?-1:1)*rail.clientWidth*0.8,behavior:reduce?'auto':'smooth'});});
      rail.parentNode.appendChild(bt);
    });
  });
  // A plain form writes each space as "+", which email apps show as typed. With script the same
  // email is opened with its spaces and line breaks intact; without it the form still works.
  var f=d.querySelector('form[action^="mailto:"]');
  if(f)f.addEventListener('submit',function(e){
    e.preventDefault();
    var q=function(n){return encodeURIComponent(f.elements[n].value.replace(/\\r\\n|\\r|\\n/g,'\\r\\n'));};
    w.location.href=f.getAttribute('action')+'?subject='+q('subject')+'&body='+q('body');
  });
  var h=d.querySelector('[data-sa-header]');
  if(h){var on=function(){h.setAttribute('data-scrolled',String(w.scrollY>8));};on();w.addEventListener('scroll',on,{passive:true});}
  // A closed chapter cannot be opened on paper: each is opened for the sheet and closed again after it.
  var shut=[];
  w.addEventListener('beforeprint',function(){shut=[].slice.call(d.querySelectorAll('details:not([open])'));shut.forEach(function(x){x.open=true;});});
  w.addEventListener('afterprint',function(){shut.forEach(function(x){x.open=false;});shut=[];});
})();`;

const EXTRA_CSS = `
@media (prefers-reduced-motion:no-preference){html:focus-within{scroll-behavior:smooth}}
.sa-film-bar{position:absolute;right:var(--wv-margin);bottom:16px;z-index:2;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}
@media (min-width:64rem){.sa-film-bar{bottom:32px}}
.sa-film-bar[hidden]{display:none}
.sa-film-btn{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 14px;font:500 .75rem/1 var(--font-sans);letter-spacing:.02em;color:var(--color-ivory);background:color-mix(in srgb,var(--color-onyx) 82%,transparent);border:1px solid color-mix(in srgb,var(--color-ivory) 30%,transparent);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.sa-film-dur{font-family:var(--font-mono);opacity:.78}
.sa-rail-btn{position:absolute;top:calc(50% - 40px);width:44px;height:44px;display:none;align-items:center;justify-content:center;font-size:18px;color:var(--color-ivory);background:color-mix(in srgb,var(--color-onyx) 85%,transparent);border:1px solid color-mix(in srgb,var(--color-ivory) 30%,transparent)}
.sa-rail-prev{left:8px}.sa-rail-next{right:8px}
@media (hover:hover) and (pointer:fine){.sa-rail-btn{display:inline-flex}}
.sa-film-btn:active,.sa-rail-btn:active{scale:.97}
[data-watching]>.sa-film{object-fit:contain}
.sa-film:fullscreen{object-fit:contain}
[data-parallax-layer=hero][data-watching]{animation:none;top:0}
/* Without script nothing can tell when the film is being watched: it always has a frame of its own shape, still and whole. */
@media (scripting:none){[data-parallax-frame]:has(>[data-parallax-layer=hero]){aspect-ratio:16/9}.sa-film{object-fit:contain}[data-parallax-layer=hero]{animation:none;top:0}}
/* The menu scrolls sideways, which would cut a focus frame drawn outside its links. */
nav[aria-label=Sections]{scroll-padding-inline:0 56px}
nav[aria-label=Sections] :focus-visible{outline-offset:-3px}
/* At a very large text size the longest words break instead of widening their column past the screen. */
main{overflow-wrap:anywhere}
@media print{.sa-film-bar,.sa-rail-btn{display:none}}
@media (max-width:35.99rem){nav[aria-label=Sections]{-webkit-mask-image:linear-gradient(to right,#000 calc(100% - 56px),transparent);mask-image:linear-gradient(to right,#000 calc(100% - 56px),transparent)}nav[aria-label=Sections] ul{width:max-content;padding-right:44px}}
@media (min-width:35rem) and (max-width:47.99rem){#next-steps [data-motif-lane]{height:18rem}#next-steps [data-motif-lane] svg{width:84%;left:30%}}
`;

/**
 * The offline file's own security policy. Everything it shows is embedded, so it may load
 * nothing from anywhere: only its one inline script (pinned by hash), inline styles and the
 * embedded images, films, captions and fonts. The request form may only open an email.
 */
export function offlineCsp() {
  const hash = createHash('sha256').update(SCRIPT).digest('base64');
  return [
    "default-src 'none'", `script-src 'sha256-${hash}'`, "style-src 'unsafe-inline'", 'img-src data:', 'media-src data:',
    'font-src data:', "connect-src 'none'", 'form-action mailto:', "base-uri 'none'", "object-src 'none'",
  ].join('; ');
}

export function writeStandalone({ clientDir, cssFile, html, head, outFile }) {
  const css = inlineCss(readFileSync(join(clientDir, cssFile), 'utf8'), clientDir) + EXTRA_CSS;
  // Its pictures are in the file already, so there is nothing to put off: a "lazy" one only comes up late in Safari's engine.
  const body = html.replaceAll(' loading="lazy"', '').replace(/(src|poster)="(\/(?:images|video|brand)\/[^"]+)"/g, (_, attr, path) => `${attr}="${dataUri(join(clientDir, path))}"`);
  const favicon = `data:image/svg+xml,${encodeURIComponent(readFileSync(join(clientDir, 'brand/favicon.svg'), 'utf8').trim())}`;
  const doc = `<!doctype html>
<html lang="en-GB" dir="ltr">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${offlineCsp()}" />
    <meta name="referrer" content="no-referrer" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#111114" />
    <meta name="color-scheme" content="dark" />
    <meta name="application-name" content="WeAmaze Visionary" />
    <meta name="apple-mobile-web-app-title" content="WeAmaze" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="format-detection" content="telephone=no, date=no, email=no, address=no" />
    <link rel="icon" type="image/svg+xml" href="${favicon}" />
    ${head}
    <style>${css}</style>
  </head>
  <body>
    ${body}
    <script>${SCRIPT}</script>
  </body>
</html>
`;
  mkdirSync(join(outFile, '..'), { recursive: true });
  writeFileSync(outFile, doc);
  const external = (loadsOf(doc).match(/(?:src|href|poster)="(?:https?:)?\/\/[^"]+"/g) ?? []).filter((m) => !m.includes('schema.org'));
  return { bytes: statSync(outFile).size, external };
}

/**
 * The page with its plain links set aside, leaving only what the browser fetches by itself
 * on opening it. A link (such as the studio's YouTube channel) is followed only when a person
 * taps it, so it is not a request the edition makes.
 */
const loadsOf = (html) => html.replace(/<a\b[^>]*>/g, '<a>');

/** Fonts for the shareable edition: served by Google Fonts, the one font host public sharing accepts. */
const ARTIFACT_FONTS = 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;1,400&family=Geist:wght@100..900&family=Geist+Mono:wght@100..900&display=swap';

/** Two to four plain sentences that tell Claude's search what the page is. Every viewer can read it. */
const ARTIFACT_SUMMARY = 'The WeAmaze Visionary studio website on one page: services, selected work with films, storyboards, a client website and credits, the way of working, insights and a contact form. Visitors watch six project films, including the six-minute animated satire If Bugs were Men, open each service and article, and write to the studio. It is dark and editorial, with gold line work and large serif headings. Also known as the studio portfolio, showreel or company profile.';

/**
 * Pictures and films of the Artifact edition arrive over the visitor's connection. Safari's
 * engine asks for a "lazy" picture only once it is on the screen, and seven films asking for
 * their first part at once leave a phone connection little room, so storyboards came up as
 * empty boxes. Pictures and the films' covers are asked for ahead of the visitor instead,
 * nearest first and two at a time, and again when one fails or gets no answer; one that is
 * on its way is never given up, however slow the line. A film is asked about its length only
 * once the visitor has stopped at it. Without this script the browser's own lazy loading of
 * the pictures still applies.
 */
const ARTIFACT_MEDIA_SCRIPT = `(function(){
  var d=document,w=window,c=navigator.connection,ahead=c&&c.saveData?1:4,due=0,rest=0;
  var all=function(q){return Array.prototype.slice.call(d.querySelectorAll(q));};
  var drop=function(list,x){var k=list.indexOf(x);if(k>-1)list.splice(k,1);};
  // left: still to be asked for (not before "after"). open: asked for, no outcome yet. done: there.
  // fails, quiet: times it failed, times it got no answer. copies: requests made beside the page.
  var open=[],done=[],left=all('img[loading="lazy"],video[data-poster]').map(function(el){
    var cover=el.getAttribute('data-poster');
    return {el:el,film:!!cover,src:cover||el.getAttribute('src'),copies:[],fails:0,quiet:0,marks:0,after:0,since:0,mark:false};
  });
  var films=all('video[preload="none"]');
  // How far an element is from the screen, in screens: below counts first, then to the side (the galleries), then above.
  // Hidden ones are left to the browser.
  var far=function(el){
    var r=el.getBoundingClientRect(),h=w.innerHeight,x=w.innerWidth;
    return r.width?Math.max(r.top-h,-3*r.bottom,0)/h+Math.max(r.left-x,-r.right,0)/x/2:Infinity;
  };
  // Its size is known before its end has arrived: it is on its way.
  var coming=function(p){return p.copies.concat(p.film?[]:p.el).some(function(i){return i.naturalWidth&&!i.complete;});};
  // Who has the line now: [on the screen for 20 seconds at most, elsewhere, on the screen]. One without an answer keeps
  // it for a while only.
  var busy=function(){
    var now=Date.now(),n=[0,0,0];
    open.forEach(function(p){
      var f=far(p.el),t=now-p.since,held=t<(coming(p)?60000:f?8000:20000);
      if(f)n[1]+=held;else{n[0]+=t<20000;n[2]+=held;}
    });
    return n;
  };
  var end=function(p){
    drop(left,p);drop(open,p);if(done.indexOf(p)<0)done.push(p);
    p.copies=p.copies.filter(function(i){i.onload=i.onerror=null;if(!i.complete)i.removeAttribute('src');return i.complete;});
    next();
  };
  var lost=function(p){
    var wait=[1,3,10,30][Math.min(p.fails++,3)]*1000;
    drop(open,p);drop(done,p);if(left.indexOf(p)<0)left.push(p);
    p.mark=false;p.after=Date.now()+wait;setTimeout(next,wait+20);next();
  };
  // A film's cover, also behind the film: Safari takes the cover away on play, before there is anything of the film to show.
  var cover=function(v,url){
    if(!v.saSeen)v.style.backgroundImage='url("'+url+'")';
    v.removeAttribute('poster');v.setAttribute('poster',url);
  };
  var beside=function(p,url){
    var i=new Image();p.copies.push(i);
    i.onload=function(){if(!i.naturalWidth)lost(p);else if(p.film){cover(p.el,url);end(p);}else p.el.setAttribute('src',url);};
    // The marked address may be refused: then the earlier requests, if nothing has come of them, are let go and one is
    // made anew. While they are open, the browser would only join them.
    i.onerror=function(){
      p.copies=p.copies.filter(function(x){if(!x.naturalWidth){x.onload=x.onerror=null;x.removeAttribute('src');}return x.naturalWidth;});
      if(!p.film&&!coming(p))p.el.removeAttribute('src');
      lost(p);
    };
    i.src=url;
  };
  var ask=function(p){
    var el=p.el,first=!p.since;
    drop(left,p);open.push(p);p.since=Date.now();
    if(first&&!p.film){
      el.onload=function(){if(el.naturalWidth)end(p);else lost(p);};
      el.onerror=function(){lost(p);};
      if(el.complete&&el.naturalWidth)return end(p);
      el.loading='eager';
    }
    // Safari's engine never asks twice for an address that is still unanswered, so that one is asked for under a marked
    // address, beside the page: whichever arrives first is shown.
    if(p.film||p.mark)return beside(p,p.mark?p.src+'?again='+(++p.marks):p.src);
    if(first&&!el.complete)return;
    // It failed. The same engine remembers a failed address until it is cleared.
    if(!coming(p)){el.removeAttribute('src');el.setAttribute('src',p.src);}
  };
  var next=function(){
    for(;;){
      var now=Date.now(),near=ahead,best=null,n=busy();
      left.forEach(function(p){if(p.after>now)return;var f=far(p.el);if(f<near){near=f;best=p;}});
      // What is on the screen does not wait for the rest; the rest waits for it.
      if(!best||(near?n[2]||n[1]>1:n[0]>1))return;
      ask(best);
    }
  };
  // Firefox reports half a picture as loaded, finds out later that it cannot show it, and tells nobody.
  var spoilt=function(){done.filter(function(p){return p.el.complete&&!p.el.naturalWidth;}).forEach(lost);};
  var settle=function(){
    var n=busy();
    if(n[1]+n[2]){rest=setTimeout(settle,1000);return;}
    films=films.filter(function(v){if(far(v))return true;if(v.preload==='none')v.preload='metadata';return false;});
  };
  var soon=function(){
    clearTimeout(rest);rest=setTimeout(settle,1000);
    if(!due)due=setTimeout(function(){due=0;spoilt();next();},60);
  };
  // No answer in this time, a minute at most: back in the queue. The request itself stays open and may still win.
  var unanswered=function(ms){
    var now=Date.now();
    open.slice().forEach(function(p){
      if(now-p.since<Math.min(ms*(coming(p)?3:1)*[1,2,3][Math.min(p.quiet,2)],60000))return;
      p.quiet++;p.mark=true;p.after=0;drop(open,p);left.push(p);
    });
  };
  // Back online, or back from another app: ask at once. What was on its way when the line went is not waited for.
  var again=function(e){
    if(d.visibilityState==='hidden')return;
    var online=e.type==='online';
    left.concat(open).forEach(function(p){p.after=p.fails=p.quiet=0;if(online&&coming(p))p.mark=true;});
    unanswered(online?0:8000);spoilt();next();
  };
  setInterval(function(){if(d.visibilityState!=='hidden'&&left.length+open.length){unanswered(20000);next();}},2000);
  // A film that has shown something needs nothing behind it any more, also not while it looks for another place.
  all('video').forEach(function(v){
    var seen=function(){v.saSeen=true;v.style.background='';};
    v.addEventListener('loadeddata',seen);if(v.readyState>1)seen();
  });
  w.addEventListener('scroll',soon,{passive:true});w.addEventListener('resize',soon);
  w.addEventListener('online',again);d.addEventListener('visibilitychange',again);
  soon();next();
})();`;

/** A thumbnail of a picture, a few hundred bytes, shown softly in its place until the picture itself is there. */
async function preview(file) {
  return `data:image/webp;base64,${(await sharp(file).resize({ width: 32 }).blur(1).webp({ quality: 40, effort: 6 }).toBuffer()).toString('base64')}`;
}

/**
 * Behaviour only the Artifact edition needs. Caption files cannot be published there, so the
 * same captions travel in the page and are added to each film's own controls. A page inside
 * claude.ai often may not open an email app, so the message can also be copied; nothing here
 * ever claims that a message was sent.
 */
const ARTIFACT_SCRIPT = `(function(){
  var d=document,data=d.getElementById('sa-captions'),all=data?JSON.parse(data.textContent):{};
  Array.prototype.forEach.call(d.querySelectorAll('video[src]'),function(v){
    var c=all[v.getAttribute('src').split('/').pop()];
    if(!c||!v.addTextTrack||!window.VTTCue)return;
    var t=v.addTextTrack('captions',c.label,'en');
    c.cues.forEach(function(q){t.addCue(new VTTCue(q[0],q[1],q[2]));});
    t.mode='disabled';
  });
  var f=d.querySelector('form[action^="mailto:"]');
  if(!f)return;
  f.elements.body.removeAttribute('maxlength'); // copying has no length limit, so nothing pasted is cut
  var to=f.getAttribute('action').slice(7),send=f.querySelector('button[type="submit"]');
  var note=d.createElement('p');note.setAttribute('role','status');note.className='t-small sa-note';
  var copy=d.createElement('button');copy.type='button';copy.className='sa-copy';copy.textContent='Copy message';
  send.insertAdjacentElement('afterend',copy);send.parentNode.insertAdjacentElement('afterend',note);
  copy.addEventListener('click',function(){
    var text='To: '+to+'\\nSubject: '+f.elements.subject.value+'\\n\\n'+f.elements.body.value;
    var no=function(){note.textContent='Copying is not allowed here. Select your text and paste it into an email to '+to+'.';};
    if(!navigator.clipboard||!navigator.clipboard.writeText)return no();
    navigator.clipboard.writeText(text).then(function(){note.textContent='Copied. Paste it into an email to '+to+'.';},no);
  });
  f.addEventListener('submit',function(){note.textContent='If no email opened, choose Copy message and paste it into an email to '+to+'.';});
})();`;

/**
 * Keeps what a visitor has typed when a new version is published while the page is open.
 * Given by the Artifacts publishing guide, to be used exactly as it is.
 */
const ARTIFACT_KEEP_TYPED = String.raw`<script type="module">const h=self.claude?.hot,$=i=>document.getElementById(i),v=e=>/checkbox|radio/.test(e.type)?e.checked:e.value,was={},t={},L=new Promise(r=>addEventListener('DOMContentLoaded',r)).then(()=>document.querySelectorAll('input,textarea,select').forEach(e=>{if(/^[cr]|-o/.test(e.type)||!/[^a-z](file|select-m.*|pass(wd|words?|code|phrase|port)?|pwd|[a-z]*(secret|token)|(api|private)[\W_]*keys?|cc(n.*)?|(credit|debit)?card(n.*)?|cv[vc]|security[\W_]*(code|num.*)|ssn|iban|pin(code)?|t?otp|(account|routing)[\W_]*n(um(ber)?|o)|one-time)[^a-z]/i.test(['',e.type,e.id,e.name,e.autocomplete,e.ariaLabel,e.placeholder,e.labels?.[0]?.textContent,''].join().replace(/[A-Z]+/g,c=>' '+c)))was[e.id]=v(e)}));let n=0;for(const x of['keydown','pointerdown'])addEventListener(x,e=>e.isTrusted&&(n=0),true);addEventListener('input',e=>{t[e.target.id]=1;h?.snapshot(()=>({_:Object.keys(t).filter(i=>i in was&&$(i)).map(i=>[i,was[i],v($(i))]),n:n+1}))},true);h?.ready(async d=>{await L;if((n=d.n|0)<9)d._?.forEach(([i,a,b])=>{const e=$(i),c=e&&v(e);if(e&&was[i]===a&&c!==b)if(b===!!b)e.click();else if(e.value=b,e.value!==b)e.value=c;else for(const x of['input','change'])e.dispatchEvent(new Event(x,{bubbles:true}))})})</script>`;

const ARTIFACT_CSS = `
.sa-copy{display:inline-flex;align-items:center;min-height:48px;padding:0 24px;font-weight:500;color:var(--color-ivory);border:1px solid color-mix(in srgb,var(--color-ivory) 45%,transparent)}
.sa-copy:active{scale:.985}
@media print{.sa-copy{display:none}}
.sa-note:empty{display:none}
`;

/** WebVTT to [start, end, text], in seconds. The site's caption files use no cue settings. */
export function readCues(vtt) {
  const time = (s) => s.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
  return vtt.replace(/\r/g, '').split(/\n{2,}/).flatMap((block) => {
    const m = /^(?:[^\n]*\n)?([\d:.]+) --> ([\d:.]+)[^\n]*\n([\s\S]+)$/.exec(block.trim());
    return m ? [[time(m[1]), time(m[2]), m[3].trim()]] : [];
  });
}

/**
 * The same edition laid out for Claude Artifacts: a light page with its media published as
 * files beside it instead of embedded, so the films can stream at higher quality. `swap` maps
 * a media path to a better encode for this output. Returns the files to publish.
 */
export async function writeArtifact({ clientDir, cssFile, html, outDir, swap = {} }) {
  // Public sharing accepts only image, video and audio files (JPEG, PNG, GIF, WebP, MP4,
  // WebM, MP3, WAV), so this edition embeds no fonts and no caption files: fonts load from
  // Google Fonts under the same family names, and captions are carried in the page itself.
  // Description tracks are left out: each film's shots are already described on the page.
  const css = readFileSync(join(clientDir, cssFile), 'utf8').replace(/@font-face\s*\{[^}]*\}/g, '') + EXTRA_CSS + ARTIFACT_CSS;
  const files = new Map();
  const captions = {};
  for (const [film] of html.matchAll(/<video\b[\s\S]*?<\/video>/g)) {
    const src = /<video\b[^>]*?\ssrc="([^"]+)"/.exec(film)?.[1];
    const track = /<track\b[^>]*kind="captions"[^>]*>/.exec(film)?.[0];
    const cues = track ? readCues(readFileSync(join(clientDir, /src="([^"]+)"/.exec(track)[1]), 'utf8')) : [];
    if (!src || !cues.length) throw new Error(`Artifact edition: a film has no captions: ${film.slice(0, 120)}`);
    captions[(swap[src] ?? src).split('/').pop()] = { label: /label="([^"]+)"/.exec(track)?.[1] ?? 'English', cues };
  }
  const OFFLINE = 'Offline edition · generated ';
  if (!html.includes(OFFLINE)) throw new Error('Artifact edition: the footer line it renames has changed');
  // The offline edition names the limit of its request field; here the field has none (ARTIFACT_SCRIPT).
  const LIMIT = ' Up to 4,000 characters.';
  if (!html.includes(LIMIT)) throw new Error('Artifact edition: the sentence about the request field it removes has changed');
  // Shown inside a frame, where most other sites refuse to open: links that leave get their own tab.
  let body = html.replace(OFFLINE, 'One-page edition · ').replace(LIMIT, '').replace(/<a href="https:/g, '<a target="_blank" href="https:').replace(/<track\b[^>]*>/g, '').replace(/(src|poster)="(\/(?:images|video|brand)\/[^"]+)"/g, (_, attr, path) => {
    const real = swap[path] ?? path;
    const name = real.split('/').pop();
    files.set(`media/${name}`, join(clientDir, real));
    return `${attr}="media/${name}"`;
  }).replace(/(<video\b[^>]*\spreload=)"metadata"/g, '$1"none"');
  // Each picture carries its own preview, so its place on the page is never an empty box (ARTIFACT_MEDIA_SCRIPT).
  for (const [tag, name] of [...body.matchAll(/<img\b[^>]*\ssrc="(media\/[^"]+)"[^>]*>/g)]) {
    const at = /style="object-position:([^";]+)"/.exec(tag)?.[1];
    if (!at) throw new Error(`Artifact edition: a picture has no position to place its preview by: ${tag.slice(0, 120)}`);
    const thumb = await preview(files.get(name));
    body = body.replace(tag, () => tag.replace(`style="object-position:${at}"`, `style="object-position:${at};background:url(${thumb}) ${at}/cover no-repeat"`));
  }
  // So does each film. Its cover waits its turn with the pictures; only the first film's is asked for at once.
  for (const [tag, name] of [...body.matchAll(/<video\b[^>]*?\sposter="(media\/[^"]+)"[^>]*>/g)]) {
    if (/\sstyle="/.test(tag)) throw new Error(`Artifact edition: a film has a style of its own, which its preview would replace: ${tag.slice(0, 120)}`);
    const thumb = await preview(files.get(name));
    const first = tag.includes(' data-sa-film');
    body = body.replace(tag, () => tag.replace(` poster="${name}"`, `${first ? ` poster="${name}"` : ''} data-poster="${name}" style="background:url(${thumb}) center/cover no-repeat"`));
  }
  // The host's reset is unlayered, so it outranks the site's layered CSS: restate the body basics.
  const fix = ':root{color-scheme:dark;--font-sans:"Geist","Geist Variable",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;--font-mono:"Geist Mono","Geist Mono Variable",ui-monospace,Menlo,monospace}body{background:var(--color-onyx);color:var(--color-ivory);font-family:var(--font-sans);font-size:1rem;line-height:1.55}';
  const fonts = `<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link rel="stylesheet" href="${ARTIFACT_FONTS}">`;
  const page = `<!DOCTYPE html>
<html lang="en-GB" dir="ltr">
<head>
<meta charset="utf-8">
<title>WeAmaze Visionary website</title>
<meta name="claude:search" content="${ARTIFACT_SUMMARY}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="format-detection" content="telephone=no, date=no, email=no, address=no">
${fonts}
<style>${css}</style>
<style>${fix}</style>
</head>
<body>
${body}
<script type="application/json" id="sa-captions">${JSON.stringify(captions).replace(/</g, '\\u003c')}</script>
<script>${ARTIFACT_MEDIA_SCRIPT}</script>
<script>${SCRIPT}</script>
<script>${ARTIFACT_SCRIPT}</script>
${ARTIFACT_KEEP_TYPED}
</body>
</html>
`;
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(join(outDir, 'media'), { recursive: true });
  writeFileSync(join(outDir, 'index.html'), page);
  let bytes = statSync(join(outDir, 'index.html')).size;
  for (const [rel, src] of files) { copyFileSync(src, join(outDir, rel)); bytes += statSync(src).size; }
  const external = (loadsOf(page).match(/(?:src|href|poster)="(?:https?:)?\/\/[^"]+"/g) ?? []).filter((m) => !m.includes('schema.org') && !/\/\/fonts\.(googleapis|gstatic)\.com/.test(m));
  const embedded = page.match(/data:(?!image\/(?:jpeg|png|gif|webp))[a-z]+\/[a-z0-9.+-]+/g) ?? [];
  if (embedded.length) throw new Error(`Artifact edition embeds files public sharing refuses: ${[...new Set(embedded)].join(', ')}`);
  return { pageBytes: statSync(join(outDir, 'index.html')).size, totalBytes: bytes, files: [...files.keys()], external };
}
