// Hosted loader styling for the native WebView. Every selector is scoped to
// .streamlined-loading surfaces. "html:root .streamlined-loading" outranks the
// hosted startup.css rules regardless of stylesheet order, because this style
// can be injected before the page's own stylesheets are parsed.
// The fullscreen loader mirrors the native lockup: the unframed mark on a soft
// light field, the name, then the progress line and message as one centered
// group. The light field is two empty decorative pseudo-elements behind the
// mark (a still wide glow and a tight breathing one, no outline). The dot grid
// before the busy message is another empty pseudo-element: a 3x3 grid crossed
// by a front moving right (adapted from the Beautiful UI LoadingState "Dots"
// loader, MIT; see NativeLoadingAura.tsx). The fill only reflects reported
// work. Compact/inline loaders keep their hosted layout and only take colors.
// Once the page reports its startup work complete, the native launch cover is
// the only one that fades: the page's own startup lockup goes blank on the same
// background for the frames before the page removes it, so a second lockup
// with different landscape or large-text geometry never shows through. That
// applies to a page's first completion only, the one the launch cover can be
// over; a later recovery in the same page keeps its own lockup and fade. A
// failed startup releases the launch cover too, so a retry is such a recovery.
export const NATIVE_LOADING_CSS = `
html .streamlined-loading__fill { width:100%; margin-inline:0; transform-origin:left center; transform:scaleX(var(--shadowchat-loading-fill,0)); animation:none; background:#e3bf5e; }
html:is([data-comfort-motion='reduced'],[data-comfort-motion='none']) .streamlined-loading__fill { transition:none!important; }
html:root .streamlined-loading { background:#0d0f10; color:#f4eedf; }
html:root .streamlined-loading .streamlined-loading__track { height:3px; border-radius:2px; background:rgba(233,199,102,.16); }
html:root .streamlined-loading .streamlined-loading__message { color:#d8ccb0; font-weight:500; }
html:root .streamlined-loading .streamlined-loading__name { color:#f4eedf; letter-spacing:.0125em; }
html:root .streamlined-loading.streamlined-loading--fullscreen { --sc-mark:clamp(80px,31vmin,132px); --sc-wave:14px; padding:calc(24px + env(safe-area-inset-top,0px)) calc(24px + env(safe-area-inset-right,0px)) calc(56px + env(safe-area-inset-bottom,0px)) calc(24px + env(safe-area-inset-left,0px)); background:#0d0f10; }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__content { position:relative; top:auto; left:auto; transform:none; display:flex; flex-direction:column; align-items:center; gap:0; width:100%; max-width:22rem; margin:0; }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__mark { position:relative; z-index:1; width:var(--sc-mark); height:var(--sc-mark); margin:0; }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__name { position:relative; z-index:1; margin-top:28px; font-size:2rem; line-height:1.19; }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__track { width:100%; max-width:232px; margin-top:28px; }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__message { min-height:20px; margin-top:14px; }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__content::before,
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__content::after { content:''; position:absolute; z-index:0; left:50%; top:calc(var(--sc-mark) / 2); width:calc(var(--sc-mark) * .8); height:calc(var(--sc-mark) * .8); transform:translate(-50%,-50%); border-radius:50%; pointer-events:none; }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__content::before { box-shadow:0 0 calc(var(--sc-mark) * 1.1) calc(var(--sc-mark) * .25) rgba(233,199,102,.08); }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__content::after { box-shadow:0 0 calc(var(--sc-mark) * .35) calc(var(--sc-mark) * .04) rgba(233,199,102,.22); opacity:.6; animation:shadowchat-loading-halo 3.2s cubic-bezier(.37,0,.63,1) infinite alternate; }
@keyframes shadowchat-loading-halo { from { transform:translate(-50%,-50%) scale(1); opacity:.6; } to { transform:translate(-50%,-50%) scale(1.05); opacity:1; } }
html:root .streamlined-loading.streamlined-loading--fullscreen[aria-busy='true'] .streamlined-loading__message::before { content:''; display:inline-block; width:var(--sc-wave); height:var(--sc-wave); margin-right:10px; vertical-align:-2px; background:radial-gradient(circle at center,#e9c766 0,#e9c766 1.4px,transparent 1.9px) 0 0 / 33.333% 33.333%; -webkit-mask-image:linear-gradient(to right,rgba(0,0,0,.2) 0%,#000 25%,rgba(0,0,0,.2) 50%,rgba(0,0,0,.2) 100%); mask-image:linear-gradient(to right,rgba(0,0,0,.2) 0%,#000 25%,rgba(0,0,0,.2) 50%,rgba(0,0,0,.2) 100%); -webkit-mask-size:200% 100%; mask-size:200% 100%; -webkit-mask-repeat:repeat; mask-repeat:repeat; -webkit-mask-position:0 0; mask-position:0 0; animation:shadowchat-loading-wave 1.6s linear infinite; }
@keyframes shadowchat-loading-wave { from { -webkit-mask-position:0 0; mask-position:0 0; } to { -webkit-mask-position:calc(var(--sc-wave) * 2) 0; mask-position:calc(var(--sc-wave) * 2) 0; } }
html:root:is([data-comfort-motion='reduced'],[data-comfort-motion='none']) .streamlined-loading .streamlined-loading__content::after,
html:root:is([data-comfort-motion='reduced'],[data-comfort-motion='none']) .streamlined-loading .streamlined-loading__message::before { animation:none!important; }
html:root[data-shadowchat-loading-ripple='paused'] .streamlined-loading .streamlined-loading__content::after,
html:root[data-shadowchat-loading-ripple='paused'] .streamlined-loading .streamlined-loading__message::before { animation-play-state:paused!important; }
@media (prefers-reduced-motion: reduce) { html:root .streamlined-loading .streamlined-loading__content::after, html:root .streamlined-loading .streamlined-loading__message::before { animation:none!important; } }
@media (max-height: 500px) {
html:root .streamlined-loading.streamlined-loading--fullscreen { --sc-mark:72px; padding-bottom:calc(24px + env(safe-area-inset-bottom,0px)); }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__name { margin-top:14px; font-size:1.5rem; }
html:root .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__track { margin-top:16px; }
}
html:root[data-comfort-transparency='solid'] .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__content::before,
html:root[data-comfort-transparency='solid'] .streamlined-loading.streamlined-loading--fullscreen .streamlined-loading__content::after { display:none; }
html:root[data-comfort-contrast='high'] .streamlined-loading .streamlined-loading__message { color:#f0ede6; }
html:root[data-comfort-contrast='high'] .streamlined-loading .streamlined-loading__track { background:rgba(233,199,102,.34); }
html:root[data-shadowchat-startup='complete'] .streamlined-startup-cover .streamlined-loading__content { visibility:hidden; }
`;
// New hosted editions report real work. Legacy pages stay indeterminate; no
// timer pretends to know their module completion or remaining duration.
// The lifecycle listeners only pause the decorative halo and dot-grid
// pseudo-elements while the page is hidden (the attribute and guard keep their
// earlier "ripple" names); a per-window guard keeps repeated injection from
// adding duplicates.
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
    var state=event.detail,root=document.documentElement;
    if(!state || !root)return;
    if(typeof state.progress==='number' && isFinite(state.progress) && state.progress>=0 && state.progress<=1)
      root.style.setProperty('--shadowchat-loading-fill',String(state.progress));
    if(state.failed===true)window.__shadowchatStartupHandedOff=true;
    if(state.complete!==true)root.removeAttribute('data-shadowchat-startup');
    else if(!window.__shadowchatStartupHandedOff){window.__shadowchatStartupHandedOff=true;root.setAttribute('data-shadowchat-startup','complete');}
    });
  }
  if(document.documentElement)install();else{
    var observer=new MutationObserver(function(){if(document.documentElement){install();observer.disconnect();}});
    observer.observe(document,{childList:true,subtree:true});
  }
})(document);true;
`;
