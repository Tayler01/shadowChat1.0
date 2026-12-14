// Same turned bronze clasp for the guard on the bridge and the fallen sentry.
// Millimetres, enamel side up. The recess carries the colours of the house.
export function sentryPin(enamel=[.176,.022,.013,1]){
  const points=[],indices=[],colors=[];
  const bronze=[.55,.239,.053,1],gold=[.9,.62,.23,1],ivory=[.96,.883,.695,1];
  const groove=[.172,.068,.008,1];
  function face(a,b,c,d,color){
    const n=points.length/3;
    for(const v of [a,b,c,d]){points.push(...v);colors.push(...color);}
    indices.push(n,n+1,n+2,n,n+2,n+3);
  }
  function circle(r,h,angle,cx=0,cz=0){
    return [cx+Math.cos(angle)*r,h,cz+Math.sin(angle)*r];
  }
  function ring(n,cx,cz,...profile){
    for(let j=0;j<n;j++){
      const p=(i,u)=>circle(profile[i][0],profile[i][1],(j+u)*Math.PI*2/n,cx,cz);
      for(let i=1;i<profile.length;i++)
        face(p(i-1,0),p(i-1,1),p(i,1),p(i,0),profile[i][2]);
    }
  }
  ring(56,0,0,[0,-.71],[2.1,-.71,groove],[2.32,-.73,gold],[2.71,-.58,bronze],
    [5.11,-.58,bronze],[5.41,-.73,gold],[5.72,-.69,groove],[7.5,-.67,bronze],
    [8,-.74,gold],[8.8,-.32,gold],[8.8,.36,bronze],
    [8.04,.87,gold],[7.64,.87,bronze],[7.5,.57,groove],[6.13,.57,bronze],
    [5.9,1.08,gold],[5.59,.93,gold],[5.28,.65,groove],[0,.84,enamel]);
  for(let i=0;i<20;i++){
    const [x,,z]=circle(6.86,0,i*Math.PI*.1);
    ring(6,x,z,[.46,.56],[.329,.933,gold],[0,1.1,ivory]);
  }
  // Opposing laurel branches cut into the enamel. Each leaf has a ridge
  // that breaks up the long reflection as the pin settles on the board.
  for(const side of [-1,1]){
    for(let j=0;j<9;j++){
      const a=1.07-.246*j;
      const pt=(d,r,h)=>[side*r*Math.cos(a+d),h,r*Math.sin(a+d)];
      face(pt(0,4.1,.91),pt(-.27,4.1,.91),pt(-.27,4.25,.95),pt(0,4.25,.95),gold);
      for(const dir of [-1,1]){
        const blade=4.15+.74*dir;
        face(pt(0,4.13,.93),pt(-.089,4.27,.94),pt(-.191,blade,.91),pt(-.084,4.18+.37*dir,1.08),gold);
        face(pt(0,4.13,.93),pt(-.084,4.18+.37*dir,1.08),pt(-.191,blade,.91),pt(-.036,4.1+.62*dir,.93),bronze);
      }
    }
  }
  ring(16,0,-2.16,[1.49,.81],[1.32,1.26,gold],[0,1.59,ivory]);
  for(const [x,a,b,u] of [[1.57,-.79,-.05,1.5],[.82,-.05,1.73,1.63],[1.63,1.73,2.31,2.17],[2.61,2.31,3.16,2.61]]){
    face([-x,1.21,a],[x,1.21,a],[u,1.21,b],[-u,1.21,b],ivory);
    face([-u,1.21,b],[u,1.21,b],[u,.78,b],[-u,.78,b],gold);
  }
  return {points,colors,indices};
}
