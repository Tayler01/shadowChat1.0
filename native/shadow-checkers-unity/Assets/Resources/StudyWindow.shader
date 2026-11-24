Shader "ShadowChat/StudyWindow"
{
    Properties {
        _Branch ("Exterior branch silhouette", Float) = 0
        _Rain ("Rain on the outer glass", Range(0,1.5)) = 1
    }
    SubShader {
        Tags { "RenderType"="Opaque" }
        Pass {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 3.0
            #include "UnityCG.cginc"
            struct Input { float4 vertex:POSITION; float2 uv:TEXCOORD0; };
            half _Branch, _Rain;
            float _StudyTime;
            float4 _StudyRoomFlicker[6];
            struct Varying { float4 position:SV_POSITION; float2 uv:TEXCOORD0; float3 world:TEXCOORD1; };
            Varying vert(Input v) {
                Varying o; o.position=UnityObjectToClipPos(v.vertex); o.uv=v.uv; o.world=mul(unity_ObjectToWorld,v.vertex).xyz; return o;
            }
            float rainSeed(float n) { return frac(sin(n*127.1+3.7)*43758.5453); }
            float2 rainSeed2(float2 p) {
                return frac(sin(float2(dot(p,float2(127.1,311.7)),dot(p,float2(269.5,183.3))))*43758.5453);
            }
            // One bead per lane creeps down the outside of the glass in
            // stick-slip surges. Its meander depends on height only, so the
            // thin film it leaves lies exactly on the path it travelled.
            // a: position on the pane in scene units (2.6 x 9.3), px: the
            // size of one screen pixel on the pane. lens.xy accumulates the
            // outward bead slope, lens.z the bead mask and lens.w the trail.
            void rainRunners(float2 a,float px,float lanes,float radius,float period,float salt,inout float4 lens,inout float swept) {
                float lane=floor(a.x/2.6*lanes);
                float3 s=float3(rainSeed(lane+salt),rainSeed(lane*1.7+salt+11.3),rainSeed(lane*2.3+salt+29.1));
                float running=step(.42,rainSeed(lane*3.1+salt+5.9));
                float path=(lane+.34+.32*s.x+.11*sin(a.y*(1.9+s.y)+s.z*40)+.04*sin(a.y*(6.3+2*s.x)+s.y*17))/lanes*2.6;
                float dx=a.x-path;
                float cycle=frac(_StudyTime/(period*(.75+.5*s.y))+s.z);
                float pauses=3+floor(s.x*3);
                float stage=cycle*pauses,x=frac(stage);
                // Hold while water gathers, then run and settle again.
                float surge=smoothstep(.32,1,x);
                float progress=(floor(stage)+lerp(x,surge,.88))/pauses;
                float rel=a.y-9.3*(1.12-1.5*progress);
                float r=radius*(.75+.5*s.z);
                float re=max(r,px*.8);
                // Slightly heavier below, drawn out above: a hanging bead.
                float2 slope=float2(dx,rel*(rel>0?.72:1.08))/re;
                float bead=(1-smoothstep(1-max(.25,px/re),1,length(slope)))*saturate(r/re)*running;
                lens.xy+=slope*bead;lens.z=max(lens.z,bead);
                // The film is longest mid-run and drains toward the bead at rest.
                float reachUp=(1.1+2.1*s.y)*(.42+.58*sin(3.14159*surge));
                float along=saturate(rel/reachUp);
                float width=r*.42*(1-along)*(1-along);
                float we=max(width,px*.5);
                float film=(1-smoothstep(.4,1,abs(dx)/we))*saturate(width/we);
                // Toward its tail the film breaks into separate held beads.
                float frequency=23+9*s.x;
                float broken=.5+.5*sin(a.y*frequency+s.z*50+1.7*sin(a.y*7.1+s.y*9));
                broken=lerp(smoothstep(.35,.8,broken),.45,saturate(px*frequency*.5-.3));
                float trail=film*step(0,rel)*(1-along)*lerp(1,broken,smoothstep(.15,.7,along))*running;
                lens.w=max(lens.w,trail);
                // Standing beads in the bead's path are gathered up and only
                // re-form well after it has passed.
                float reach=1-smoothstep(r*1.3,r*2.6+px,abs(dx));
                swept=max(swept,running*reach*step(-r,rel)*(1-smoothstep(.2,1,rel/(reachUp*2.4+.6))));
            }
            // Small beads standing on the pane between the running drops.
            void rainBeads(float2 a,float px,float swept,inout float4 lens) {
                float2 grid=a/.17,cell=floor(grid);
                float2 place=rainSeed2(cell),kind=rainSeed2(cell+57.3);
                float r=.013+.023*kind.x*kind.x;
                float re=max(r,px*.8);
                float2 slope=(frac(grid)-(.3+.4*place))*float2(.17,.15)/re;
                float visible=saturate(r/re);
                float bead=(1-smoothstep(1-max(.25,px/re),1,length(slope)))*visible*visible*step(.5,kind.y)*(1-swept)*.75;
                lens.xy+=slope*bead;lens.z=max(lens.z,bead);
            }
            float skyHash(float2 p) { return frac(sin(dot(p,float2(127.1,311.7)))*43758.5453); }
            float skyNoise(float2 p) {
                float2 cell=floor(p),f=frac(p);f=f*f*(3-2*f);
                return lerp(lerp(skyHash(cell),skyHash(cell+float2(1,0)),f.x),
                    lerp(skyHash(cell+float2(0,1)),skyHash(cell+1),f.x),f.y);
            }
            // Rain falling through the air beyond the glass: slanted, short
            // streaks in their own layer. q: position in that layer in scene
            // units, px: one screen pixel on the pane. A streak is about .02
            // wide; where that is under a pixel the layer settles to its
            // mean, a faint even veil, so it cannot crawl or sparkle from
            // the seated camera and only resolves as the eye comes closer.
            float farRain(float2 q,float px) {
                q.x+=q.y*.16;
                float lane=floor(q.x/.09);
                float seed=rainSeed(lane+201.3);
                float fall=frac(q.y/(1.9+seed)+_StudyTime*(1.1+.6*seed)+seed*7.3);
                float streak=smoothstep(0,.05,fall)*(1-smoothstep(.05,.22,fall));
                float across=abs(frac(q.x/.09)-.5);
                float drop=streak*(1-smoothstep(.06,.16,across))*step(.45,rainSeed(lane*1.9+77.1));
                return lerp(.02,drop,saturate(.03/max(px,.0001)-1));
            }
            half4 frag(Varying i):SV_Target {
                // Clip exterior geometry at the actual opening, including from
                // oblique tour views. This keeps branches behind the wall casing.
                float3 ray=i.world-_WorldSpaceCameraPos;
                float travel=(14.15-_WorldSpaceCameraPos.z)/(abs(ray.z)>.0001?ray.z:.0001);
                float2 opening=(_WorldSpaceCameraPos+ray*travel).xy-float2(3.9,4.15);
                clip(float2(1.30,4.65)-abs(opening));
                float2 uv=float2(opening.x/2.6+.5,opening.y/9.3+.5);
                // Rain lies in the plane of the opening, in front of both the
                // sky and the branches, so it stays locked to the panes while
                // the exterior shifts behind it. Position and pause state come
                // from the shared room clock; nothing is drawn in another pass.
                float2 pane=uv*float2(2.6,9.3);
                float px=max(fwidth(pane.x),fwidth(pane.y));
                float4 lens=0;float swept=0;
                if(_Rain>.001) {
                    rainRunners(pane,px,6,.050,11,0,lens,swept);
                    rainRunners(pane,px,10,.034,15,31.7,lens,swept);
                    rainRunners(pane,px,15,.022,21,71.3,lens,swept);
                    rainBeads(pane,px,swept,lens);
                }
                // The night beyond is layered by distance. Each layer is
                // looked up where the eye's ray meets it, so the moon, cloud,
                // far wood and falling rain slide behind the leadwork at
                // different rates as the camera moves, while the rain on the
                // glass stays locked to its pane. The lean is measured from
                // the seated view, which therefore keeps its composition.
                float sill=max(14.15-_WorldSpaceCameraPos.z,1);
                float2 seated=float2(.078,-.051);
                float2 lean=clamp(ray.xy/max(ray.z,.05),-1.5,1.5)-seated;
                float2 middle=(float2(3.9,4.15)-_WorldSpaceCameraPos.xy)/sill-seated;
                // Where the moon (2.5 units back in layer space) shows on the
                // pane. The shallow depth keeps it inside the opening through
                // roughly forty degrees of orbit either way.
                float2 moonAt=(float2(.573,2.153)-middle*2.5)/(1+2.5/sill);
                // Moonlight gathers into a small bright point on the far side
                // of each bead and leaves a dark edge on the near side.
                float2 toMoon=moonAt-opening;
                float moonNear=exp(-dot(toMoon,toMoon)*.05);
                float2 moonward=toMoon*rsqrt(max(dot(toMoon,toMoon),.0001));
                float2 focus=lens.xy+moonward*.5;
                float glint=lens.z*exp(-dot(focus,focus)*lerp(3,9,saturate(.02/max(px,.0001)-.3)));
                float rim=lens.z*smoothstep(.55,1,length(lens.xy))*saturate(dot(lens.xy,moonward)+.6);
                float3 catchlight=float3(.30,.36,.42)*glint*(.4+.6*moonNear)*_Rain;
                float film=lens.w*(.6+.8*moonNear)*_Rain;
                // The room's firelight returns faintly from the inner face of
                // the glass, more at a glancing view. It belongs to the pane,
                // not the night, and keeps the two apart.
                float glancing=1-saturate(ray.z*rsqrt(max(dot(ray,ray),.0001)));
                float3 roomReturn=float3(.010,.0055,.0025)*(.35+2.2*glancing*glancing)*(1+_StudyRoomFlicker[0].w);
                if(_Branch>.5) {
                    // Near boughs are the darkest thing outside. Those further
                    // back take a little of the night's haze, and the moon's
                    // glare thins whatever crosses in front of it.
                    float3 bark=lerp(float3(.006,.011,.018),float3(.017,.026,.039),saturate((i.world.z-14.25)*2));
                    bark+=float3(.030,.043,.058)*exp(-dot(toMoon,toMoon)*.30)*.4;
                    bark+=float3(.060,.075,.090)*farRain(opening+lean*1.2,px)*_Rain*.5;
                    return half4(bark*(1-.35*rim)+catchlight+film*float3(.016,.021,.026)+roomReturn,1);
                }
                // Each bead holds a small inverted view of the night behind it.
                float2 pure=uv;
                uv-=lens.xy*lens.z*float2(.20,.07);
                // Small optical distortions and soot accumulate near the leadwork.
                float wave=sin(uv.x*19+sin(uv.y*37))*sin(uv.y*53+uv.x*9);
                // Hand-blown glass is never flat: broad, slow ripples bend the
                // view by a few hundredths of a unit, so the exterior swims
                // slightly behind the pane when the camera moves.
                float2 ripple=float2(sin(pane.x*7.3+sin(pane.y*2.9)*1.7),cos(pane.y*5.1+sin(pane.x*4.3)*1.3));
                float2 through=(uv-.5)*float2(2.6,9.3)+ripple*.03;
                float height=saturate(uv.y+wave*.009+lean.y*.25);
                float3 sky=lerp(float3(.018,.034,.062),float3(.085,.14,.22),smoothstep(.05,.95,height));
                // A low moon behind the branches gives the room its one cool
                // accent opposite the hearth, and a pale glint for the polished
                // board to reflect. It is the brightest thing in the frame
                // after the flames: a tight corona, a wide soft scatter in the
                // wet air, and a disc above display white that the grade
                // rolls off (the high-contrast view simply shows it white).
                float2 moonFar=through+lean*2.5-float2(.573,2.153);
                float moonDistance=length(moonFar);
                float moonSq=moonDistance*moonDistance;
                float moonEdge=max(.03,fwidth(moonDistance));
                float disc=1-smoothstep(.30-moonEdge,.30+moonEdge,moonDistance);
                float maria=skyNoise(moonFar*5.2+3.1);
                sky+=float3(.11,.15,.20)*exp(-moonSq*3.25)+float3(.030,.043,.058)*exp(-moonSq*.30)
                    +float3(1.25,1.36,1.42)*(.80+.20*maria)*disc;
                // Broken cloud in front of the moon: dark where it is thick
                // and far from the light, silvered where the moon is behind it.
                float2 drift=through+lean*2;
                float cloud=skyNoise(drift*float2(.55,1.5)+float2(_StudyTime*.012,3.7))*.65
                    +skyNoise(drift*float2(1.3,3.4)+float2(_StudyTime*.02,9.2))*.35;
                cloud=smoothstep(.48,.82,cloud);
                float3 cloudTone=lerp(float3(.020,.032,.052),float3(.17,.215,.27),exp(-moonSq*.55));
                sky=lerp(sky,cloudTone,cloud*.55*(1-.6*disc));
                // The far wood: a soft ridge of trees much further off than
                // the branches at the glass. Haze lifts the sky just above it
                // and keeps the ridge itself paler than the near boughs, so
                // sky, ridge and branch read as three distances.
                float2 wood=through+lean*7;
                float ridge=-3.05+skyNoise(float2(wood.x*1.1,2.7))*.75+skyNoise(float2(wood.x*3.7,8.1))*.22
                    +skyNoise(float2(wood.x*11,4.4))*.07;
                float ridgeEdge=max(.02,fwidth(wood.y)*1.5);
                float land=1-smoothstep(ridge-ridgeEdge,ridge+ridgeEdge,wood.y);
                sky+=float3(.022,.034,.048)*exp(-max(wood.y-ridge,0)*1.1)*(1-land);
                sky=lerp(sky,float3(.020,.033,.054)*(.75+.25*saturate((wood.y+4.65)/1.6)),land);
                // Rain falling in the air outside, between the glass and the wood.
                sky+=float3(.060,.075,.090)*farRain(through+lean*1.2,px)*_Rain*(.35+.65*exp(-moonSq*.2));
                float2 edge=min(pure,1-pure);
                float grime=smoothstep(0,.07,min(edge.x,edge.y*3.58));
                sky*=lerp(.65,1,grime)*(1+wave*.02);
                sky*=1-.5*rim*_Rain;
                sky+=catchlight+film*(sky*.28+float3(.014,.018,.022))+roomReturn;
                return half4(sky,1);
            }
            ENDCG
        }
    }
}
