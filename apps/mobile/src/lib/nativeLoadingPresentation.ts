// Hosted loader styling for the native WebView. Every selector is scoped to
// .streamlined-loading surfaces. "html:root .streamlined-loading" outranks the
// hosted startup.css rules regardless of stylesheet order, because this style
// can be injected before the page's own stylesheets are parsed. The rings are
// empty decorative pseudo-elements (adapted from the Magic UI Ripple, MIT; see
// NativeLoadingAura.tsx), and the fill only reflects reported work.
export const NATIVE_LOADING_CSS = `
html .streamlined-loading__fill { width:100%; margin-inline:0; transform-origin:left center; transform:scaleX(var(--shadowchat-loading-fill,0)); animation:none; background:#e3bf5e; }
html:is([data-comfort-motion='reduced'],[data-comfort-motion='none']) .streamlined-loading__fill { transition:none!important; }
html:root .streamlined-loading { background:#0d0f10; color:#f4eedf; }
html:root .streamlined-loading .streamlined-loading__track { height:4px; border-radius:2px; background:rgba(233,199,102,.16); }
html:root .streamlined-loading .streamlined-loading__message { color:#d8ccb0; font-weight:500; }
html:root .streamlined-loading .streamlined-loading__name { color:#f4eedf; letter-spacing:.02em; }
html:root .streamlined-loading.streamlined-loading--fullscreen { --sc-ring:248px; --sc-hero-top:clamp(0px,calc(50dvh - 260px),280px); align-items:stretch; padding:max(24px,env(safe-area-inset-top)) max(24px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(24px,env(safe-area-inset-left)); background:radial-gradient(90% 55% at 50% 34%,#19160f 0%,#0d0f10 62%) #0d0f10; }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__content { position:relative; top:auto; left:auto; transform:none; display:flex; flex-direction:column; align-items:center; gap:0; width:100%; max-width:20rem; margin:0 auto; padding-top:var(--sc-hero-top); }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__mark { position:relative; z-index:1; margin:calc((var(--sc-ring) - 96px) / 2) 0 calc((var(--sc-ring) - 96px) / 2 + 4px); }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__name { position:relative; z-index:1; font-size:1.875rem; line-height:1.2; }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__name::after { content:''; display:block; width:28px; height:1px; margin:14px auto 0; background:rgba(233,199,102,.6); }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__message { order:2; width:100%; min-height:0; margin-top:auto; padding-top:32px; text-align:left; }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__track { order:3; width:100%; margin-top:12px; }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__content::before,
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__content::after { content:''; position:absolute; z-index:0; left:50%; top:calc(var(--sc-hero-top) + var(--sc-ring) / 2); width:calc(var(--sc-ring) * .64); height:calc(var(--sc-ring) * .64); transform:translate(-50%,-50%); border:1px solid rgba(233,199,102,.36); border-radius:50%; background:rgba(233,199,102,.05); pointer-events:none; animation:shadowchat-loading-ripple 2.6s cubic-bezier(.37,0,.63,1) infinite alternate; }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__content::after { width:var(--sc-ring); height:var(--sc-ring); border-color:rgba(233,199,102,.13); background:rgba(233,199,102,.015); animation-delay:.14s; }
@keyframes shadowchat-loading-ripple { from { transform:translate(-50%,-50%) scale(1); opacity:1; } to { transform:translate(-50%,-50%) scale(.94); opacity:.75; } }
html:root:is([data-comfort-motion='reduced'],[data-comfort-motion='none']) .streamlined-loading .streamlined-loading__content::before,
html:root:is([data-comfort-motion='reduced'],[data-comfort-motion='none']) .streamlined-loading .streamlined-loading__content::after { animation:none!important; }
html:root[data-shadowchat-loading-ripple='paused'] .streamlined-loading .streamlined-loading__content::before,
html:root[data-shadowchat-loading-ripple='paused'] .streamlined-loading .streamlined-loading__content::after { animation-play-state:paused!important; }
@media (prefers-reduced-motion: reduce) { html:root .streamlined-loading .streamlined-loading__content::before, html:root .streamlined-loading .streamlined-loading__content::after { animation:none!important; } }
@media (max-height: 500px) { html:root .streamlined-loading.streamlined-loading--fullscreen { --sc-ring:176px; --sc-hero-top:0px; } }
html:root[data-comfort-transparency='solid'] .streamlined-loading.streamlined-loading--fullscreen { background:#0d0f10; }
html:root[data-comfort-contrast='high'] .streamlined-loading .streamlined-loading__message { color:#f0ede6; }
html:root[data-comfort-contrast='high'] .streamlined-loading .streamlined-loading__track { background:rgba(233,199,102,.34); }
`;
// New hosted editions report real work. Legacy pages stay indeterminate; no
// timer pretends to know their module completion or remaining duration.
// The lifecycle listeners only pause the decorative ring pseudo-elements while
// the page is hidden; a per-window guard keeps repeated injection from adding
// duplicates.
export const NATIVE_LOADING_PRESENTATION_SCRIPT = `
(function(document){
  function syncRipple(){
    var root=document.documentElement;if(!root)return;
    if(document.visibilityState==='hidden')root.setAttribute('data-shadowchat-loading-ripple','paused');
    else root.removeAttribute('data-shadowchat-loading-ripple');
  }
  function install(){
    if(!document.documentElement || document.getElementById('shadowchat-native-loading-presentation'))return;
    var style=document.createElement('style');style.id='shadowchat-native-loading-presentation';
    style.textContent=${JSON.stringify(NATIVE_LOADING_CSS)};document.documentElement.appendChild(style);
    syncRipple();
  }
  if(!window.__shadowchatLoadingRippleLifecycle){
    window.__shadowchatLoadingRippleLifecycle=true;
    document.addEventListener('visibilitychange',syncRipple);
    window.addEventListener('pagehide',function(){if(document.documentElement)document.documentElement.setAttribute('data-shadowchat-loading-ripple','paused');});
    window.addEventListener('pageshow',syncRipple);
    window.addEventListener('shadowchat:startup-work',function(event){
    var state=event.detail;
    if(state && typeof state.progress==='number' && isFinite(state.progress) && state.progress>=0 && state.progress<=1 && document.documentElement)
      document.documentElement.style.setProperty('--shadowchat-loading-fill',String(state.progress));
    });
  }
  if(document.documentElement)install();else{
    var observer=new MutationObserver(function(){if(document.documentElement){install();observer.disconnect();}});
    observer.observe(document,{childList:true,subtree:true});
  }
})(document);true;
`;
