export function paintSignature(canvas,strokes){
  const ctx=canvas.getContext('2d');
  const {width,height}=canvas;
  ctx.clearRect(0,0,width,height);
  ctx.strokeStyle='#172842';
  ctx.lineWidth=4;
  ctx.lineJoin='round';
  ctx.lineCap='round';
  for(const stroke of strokes){
    ctx.beginPath();
    for(const [x,y] of stroke)ctx.lineTo(x*width/1000,y*height/1000);
    ctx.stroke();
  }
}

export function signaturePad(canvas,clear){
  const strokes=[];
  let active=null;
  let pointer=null;
  let points=0;
  function addPoint(event){
    const rect=canvas.getBoundingClientRect();
    const scale=(value,size)=>Math.max(0,Math.min(1000,Math.round(value*1000/size)));
    const point=[scale(event.clientX-rect.left,rect.width),scale(event.clientY-rect.top,rect.height)];
    const last=active.at(-1);
    if(last&&Math.hypot(point[0]-last[0],point[1]-last[1])<3)return;
    if(points>=1200)return;
    active.push(point);
    points++;
    paintSignature(canvas,strokes);
  }
  canvas.addEventListener('pointerdown',event=>{
    if(active||event.button!==0||points>=1199||strokes.length>=100)return;
    pointer=event.pointerId;
    active=[];
    strokes.push(active);
    canvas.setPointerCapture(pointer);
    addPoint(event);
  });
  canvas.addEventListener('pointermove',event=>{
    if(active&&pointer===event.pointerId)addPoint(event);
  });
  function finish(event){
    if(!active||pointer!==event.pointerId)return;
    if(event.type==='pointerup')addPoint(event);
    if(active.length<2)points-=strokes.pop().length;
    active=null;
    pointer=null;
  }
  canvas.addEventListener('pointerup',finish);
  canvas.addEventListener('pointercancel',finish);
  canvas.addEventListener('lostpointercapture',finish);
  clear.addEventListener('click',()=>{
    strokes.length=0;
    points=0;
    active=null;
    pointer=null;
    paintSignature(canvas,strokes);
  });
  return ()=>{
    const completed=strokes.filter(stroke=>stroke.length>=2);
    if(!completed.some(stroke=>stroke.some(([x,y])=>Math.hypot(x-stroke[0][0],y-stroke[0][1])>=15))){
      throw new Error('Teken je handtekening in het vak.');
    }
    return completed;
  };
}
