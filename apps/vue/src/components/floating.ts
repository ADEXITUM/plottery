// Top-layer popovers escape scrollable panels and native dialog bounds.
export function placePopover(anchor:HTMLElement,panel:HTMLElement,align:'center'|'start'='center'){
  const r=anchor.getBoundingClientRect(),pad=10,gap=7
  const below=innerHeight-r.bottom-gap-pad,above=r.top-gap-pad
  panel.style.maxHeight=Math.max(above,below)+'px'
  const {offsetWidth:w,offsetHeight:h}=panel
  const x=align==='center'?r.left+(r.width-w)/2:r.left
  panel.style.left=Math.max(pad,Math.min(innerWidth-w-pad,x))+'px'
  panel.style.top=(below>=h||below>=above?r.bottom+gap:r.top-h-gap)+'px'
}
