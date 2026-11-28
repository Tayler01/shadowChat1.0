Shader "ShadowChat/StudyWindow"
{
    Properties {
        _Branch ("Exterior branch silhouette", Float) = 0
        _Rain ("Rain on the outer glass", Range(0,1.5)) = 1
        _Sky ("Baked storm sky (R cloud, G relief, B ridge depth)", 2D) = "black" {}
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
            // ArtSource/bake_storm_sky.py: cloud thickness, cloud relief and
            // the depth below a tree line, all tileable across the pane.
            sampler2D _Sky;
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
                // Each lane holds at its own heights. The bend is zero at both
                // ends of the descent, which lie off the pane, and its slope
                // stays within .30 to 1.70, so the bead only ever falls.
                float2 uneven=float2(frac(s.x*3),frac(s.y*5.3+s.z*3.1))-.5;
                progress+=progress*(1-progress)*(uneven.x+.4*uneven.y*(2*progress-1));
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
                // wooded ridges and falling rain slide behind the leadwork at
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
                float2 moonFar=through+lean*2.5-float2(.573,2.153);
                float moonSq=dot(moonFar,moonFar);
                // Storm cloud is read twice from the baked sky: a heavy low
                // deck, and a smaller layer that sits further back and drifts
                // more slowly. The two never line up the same way twice, and
                // each tile is larger than the sky the opening can show, so
                // no bank appears twice. All drift follows the study clock.
                float2 drift=through+lean*2;
                half3 deck=tex2D(_Sky,drift*float2(.125,.1)+float2(_StudyTime*.0027,.37)).rgb;
                half3 scud=tex2D(_Sky,(drift+lean*.6)*float2(.164,.127)+float2(_StudyTime*.0016,.81)).rgb;
                float thick=deck.r*.7+scud.r*.5;
                // Toward the ground the banks sink into the wet air.
                float cover=smoothstep(.12,.62,thick)*lerp(.45,1,saturate((drift.y+3.2)*.3));
                float relief=deck.g*.65+scud.g*.35;
                float thin=1-smoothstep(.30,1,thick);
                // The high overcast between the banks is itself uneven.
                sky*=.9+.2*scud.g;
                // The moon's scatter in the wet air: a corona and a wide veil.
                sky+=float3(.09,.125,.17)*exp(-moonSq*3.25)+float3(.030,.043,.058)*exp(-moonSq*.30);
                // A bank is dim on its underside and paler along its top.
                // Near the moon its thin edges fill with light while the
                // thick cores stay dark, so the cloud has body.
                float3 cloudTone=float3(.030,.049,.078)*(.45+1.1*relief)
                    +float3(.19,.24,.30)*exp(-moonSq*.55)*(.12+.88*thin)*(.7+.6*relief);
                sky=lerp(sky,cloudTone,cover*.8);
                // A low moon behind the branches gives the room its one cool
                // accent opposite the hearth. It is a small soft disc seen
                // through the weather, darker toward its limb, clear only in
                // a gap and a veiled glow when cloud crosses it.
                float moonDistance=sqrt(moonSq);
                float moonEdge=max(.05,fwidth(moonDistance));
                float disc=1-smoothstep(.23-moonEdge,.23+moonEdge,moonDistance);
                sky+=float3(.52,.59,.65)*disc*(1-moonSq*5)*(1-.82*cover)*(.8+.4*relief);
                // Two wooded ridges, each a depth below its own tree line
                // read from the same texture. The far one moves most behind
                // the leadwork and stands in haze: dark along its crest
                // against the lifted sky, paling into mist at its foot. The
                // near one is darker and cuts across that mist, though never
                // as dark as the boughs at the glass. Sky, far wood, near
                // wood and branch read as four distances.
                float2 wood=through+lean*7;
                float underMoon=1+.7*exp(-moonFar.x*moonFar.x*.15);
                sky+=float3(.024,.037,.052)*underMoon*exp(-max(wood.y+2.45,0));
                float soft=px*1.5;
                float farDepth=tex2D(_Sky,float2(wood.x*.1111+.11,clamp(wood.y*.2222+1.0444,.04,.96))).b-.5;
                float farEdge=max(.05,soft);
                float3 farTone=lerp(float3(.019,.032,.053),float3(.034,.055,.086)*underMoon,saturate(farDepth*1.5+.1)*.8);
                sky=lerp(sky,farTone,smoothstep(-farEdge,farEdge,farDepth));
                float2 copse=through+lean*4.5;
                float nearDepth=(tex2D(_Sky,float2(copse.x*.1818+.57,clamp(copse.y*.3636+1.7364,.04,.96))).b-.5)*.611;
                float nearEdge=max(.022,soft);
                float3 nearTone=lerp(float3(.017,.028,.046),float3(.008,.014,.024),saturate(nearDepth*2.6));
                sky=lerp(sky,nearTone,smoothstep(-nearEdge,nearEdge,nearDepth));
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
