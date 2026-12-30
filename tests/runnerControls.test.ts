import { bindControls } from '../src/features/games/shadow-runner/moonfall/input'

function pad() {
  const canvas = document.createElement('canvas')
  Object.defineProperty(canvas,'clientWidth',{value:390})
  canvas.setPointerCapture=jest.fn()
  const moves:string[]=[]
  const controls=bindControls(canvas,()=>true,a=>moves.push(a),jest.fn())
  const finger=(kind:string,x:number,y:number,ms:number,id=1)=>{
    const e=new MouseEvent('pointer'+kind,{clientX:x,clientY:y,button:0,cancelable:true})
    Object.defineProperties(e,{pointerId:{value:id},timeStamp:{value:ms}})
    canvas.dispatchEvent(e)
  }
  return {finger,moves,controls}
}
describe('one-thumb runner controls',()=>{
  it('chains a corner gesture without a second tap or repeated lane shift',()=>{
    const {finger,moves,controls}=pad()
    finger('down',140,480,0)
    finger('move',195,480,50)
    expect(moves).toEqual(['right'])
    finger('move',240,482,95)
    finger('move',243,434,145)
    finger('up',244,410,177)
    expect(moves).toEqual(['right','jump'])
    controls.dispose()
  })
  it('keeps a diagonal dodge to one lane even when the phone sends more samples',()=>{
    for (const samples of [1,5,10,20,30,60,120]) {
      const {finger,moves,controls}=pad()
      finger('down',70,380,0)
      for(let i=1;i<=samples;i++) finger('move',70+i*120/samples,380+i*48/samples,160*i/samples)
      finger('up',190,428,168)
      expect(moves).toEqual(['right'])
      controls.dispose()
    }
  })

  it('rejects long rests and recognizes a short, fast directional flick',()=>{
    const {finger,moves,controls}=pad()
    finger('down',90,360,0)
    finger('up',93,364,780)
    finger('down',140,400,900)
    finger('up',139,413,946)
    expect(moves).toEqual(['slide'])
    controls.dispose()
  })
  it('keeps an independent second thumb and drops canceled and stale touches',()=>{
    const {finger,moves,controls}=pad()
    finger('down',90,360,0)
    finger('down',160,361,10,2)
    finger('up',159,364,87,2)
    finger('cancel',90,360,90)
    finger('up',140,360,130)
    finger('down',50,50,150)
    controls.reset()
    finger('up',50,50,250)
    controls.dispose()
    finger('down',155,390,355)
    finger('up',155,390,390)
    expect(moves).toEqual(['strike'])
  })
})
