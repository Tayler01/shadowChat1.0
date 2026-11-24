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
                // Moonlight gathers into a small bright point on the far side
                // of each bead and leaves a dark edge on the near side.
                float2 toMoon=(float2(.70,.71)-uv)*float2(2.6,9.3);
                float moonNear=exp(-dot(toMoon,toMoon)*.05);
                float2 moonward=toMoon*rsqrt(max(dot(toMoon,toMoon),.0001));
                float2 focus=lens.xy+moonward*.5;
                float glint=lens.z*exp(-dot(focus,focus)*lerp(3,9,saturate(.02/max(px,.0001)-.3)));
                float rim=lens.z*smoothstep(.55,1,length(lens.xy))*saturate(dot(lens.xy,moonward)+.6);
                float3 catchlight=float3(.30,.36,.42)*glint*(.4+.6*moonNear)*_Rain;
                float film=lens.w*(.6+.8*moonNear)*_Rain;
                if(_Branch>.5) {
                    float3 bark=lerp(float3(.006,.011,.018),float3(.017,.026,.039),saturate((i.world.z-14.25)*2));
                    return half4(bark*(1-.35*rim)+catchlight+film*float3(.016,.021,.026),1);
                }
                // Each bead holds a small inverted view of the night behind it.
                float2 pure=uv;
                uv-=lens.xy*lens.z*float2(.20,.07);
                // Small optical distortions and soot accumulate near the leadwork.
                float wave=sin(uv.x*19+sin(uv.y*37))*sin(uv.y*53+uv.x*9);
                float height=saturate(uv.y+wave*.009);
                float3 sky=lerp(float3(.018,.034,.062),float3(.085,.14,.22),smoothstep(.05,.95,height));
                // A low moon behind the branches gives the room its one cool
                // accent opposite the hearth, and a pale glint for the polished
                // board to reflect. The opening is 2.6 x 9.3, hence the aspect.
                float2 moonOffset=(uv-float2(.70,.71))*float2(1,3.577);
                float moonDistance=length(moonOffset);
                float moonEdge=max(.012,fwidth(moonDistance));
                sky+=float3(.11,.15,.20)*exp(-moonDistance*moonDistance*22)
                    +float3(.50,.56,.60)*(1-smoothstep(.105-moonEdge,.105+moonEdge,moonDistance));
                // Thin cloud drifting below the disc keeps the glow from reading as a lamp.
                sky*=1-.22*smoothstep(.2,.9,sin(uv.x*5.3+uv.y*17)*.5+.5)*exp(-moonDistance*moonDistance*9);
                float2 edge=min(pure,1-pure);
                float grime=smoothstep(0,.07,min(edge.x,edge.y*3.58));
                sky*=lerp(.65,1,grime)*(1+wave*.02);
                sky*=1-.5*rim*_Rain;
                sky+=catchlight+film*(sky*.28+float3(.014,.018,.022));
                return half4(sky,1);
            }
            ENDCG
        }
    }
}
