// Both orientations are playable. Let the OS rotate naturally instead of
// locking all players to landscape when the Play tile is tapped.
let ownedFullscreen=false
let generation=0
export async function enterCircuitLandscape(){
  if(typeof window==='undefined'||window.innerWidth<=window.innerHeight||document.fullscreenElement)return
  const attempt=++generation
  try{
    await document.documentElement.requestFullscreen()
    ownedFullscreen=true
    if(attempt!==generation)leaveCircuitLandscape()
  }catch{/* Fullscreen is optional in a browser or installed PWA. */}
}
export function leaveCircuitLandscape(){
  generation++
  if(ownedFullscreen&&document.fullscreenElement===document.documentElement)void document.exitFullscreen().catch(()=>undefined)
  ownedFullscreen=false
}
