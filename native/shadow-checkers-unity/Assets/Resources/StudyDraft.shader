Shader "ShadowChat/StudyDraft"
{
    // A stray wisp of wood smoke that escapes under the mantel lip when the
    // chimney draws badly. One bent sheet (26 vertices) hangs a little below
    // and behind the forward edge of the lowest mantel cornice, turns the lip
    // and stands just clear of the carved face above it. MedievalStudyEffects
    // supplies one event at a time from the shared room clock and disables
    // the renderer between events, so a dormant draft costs no draw.
    // Each event opens with a thin feeder trail from the firebox mouth to the
    // lip, which breaks off once the lip thread has turned the edge.
    // The smoke is an optical depth, never a mask: a wide soft halo and two
    // wandering, fragmenting filaments are summed and passed through
    // 1-exp(-depth), so it stays translucent where they overlap and has no
    // edge anywhere. No texture, light or pass.
    Properties {
        _Draft ("Wisp origin, age, direction, seed", Vector) = (0,0,1,0)
        _DraftShape ("Wisp slide, rise, strength, seconds", Vector) = (.7,1.3,0,8)
        _Opacity ("Optical depth scale", Range(0,1)) = .22
    }
    SubShader {
        Tags {"Queue"="Transparent+1" "RenderType"="Transparent" "IgnoreProjector"="True"}
        Blend One OneMinusSrcAlpha
        ZWrite Off
        Cull Off
        Pass {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 3.0
            #include "UnityCG.cginc"
            struct appdata {float4 vertex:POSITION;float3 normal:NORMAL;float2 uv:TEXCOORD0;};
            // uv.x: room units along the lip from the hearth centre.
            // uv.y: room units along the sheet from lip height (negative below it).
            struct v2f {float4 vertex:SV_POSITION;float2 uv:TEXCOORD0;float facing:TEXCOORD1;};
            float4 _Draft,_DraftShape;float _Opacity;
            float4 _StudyRoomFlicker[6];
            v2f vert(appdata v) {
                v2f o;o.vertex=UnityObjectToClipPos(v.vertex);o.uv=v.uv;
                float3 world=mul(unity_ObjectToWorld,v.vertex).xyz;
                float3 normal=UnityObjectToWorldNormal(v.normal);
                // Seen edge-on the sheet thins to nothing instead of a line.
                o.facing=abs(dot(normal,normalize(_WorldSpaceCameraPos-world)));
                return o;
            }
            float draftHash(float2 p) {
                float3 q=frac(float3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);
                return frac((q.x+q.y)*q.z);
            }
            float draftNoise(float2 p) {
                float2 cell=floor(p),f=frac(p);f=f*f*(3-2*f);
                return lerp(lerp(draftHash(cell),draftHash(cell+float2(1,0)),f.x),
                    lerp(draftHash(cell+float2(0,1)),draftHash(cell+1),f.x),f.y);
            }
            fixed4 frag(v2f i):SV_Target {
                float age=saturate(_Draft.y),seed=_Draft.w;
                float slide=_DraftShape.x,rise=max(_DraftShape.y,.05);
                float seconds=age*_DraftShape.w;
                float s=i.uv.y,up=max(s,0);
                // The room's slow air shears the rising part along the mantel.
                float xi=_Draft.z*(i.uv.x-_Draft.x)-up*age*(.28+.2*frac(seed*3.7));
                // It creeps sideways under the lip, slowing as it warms...
                float settle=1-saturate(age/.55);
                float reach=max(.12,slide*(1-settle*settle));
                // ...then buoyancy lifts the leading, oldest end first.
                float lift=rise*smoothstep(.22,1,age);
                float2 q=float2(xi,s);
                float2 head=float2(reach,lift*.8);
                float2 r=q-head;
                // One loose turn around the lifting head; it never repeats.
                float radius=.3+.35*age;
                float turn=1.5*smoothstep(.25,.75,age)*exp(-dot(r,r)/(radius*radius));
                float sn,cs;sincos(turn,sn,cs);
                q=head+float2(r.x*cs-r.y*sn,r.x*sn+r.y*cs);
                float along=saturate(q.x/reach);
                float ease=along*along*(3-2*along);
                // First seen hanging just below the lip, against the opening;
                // only then does it climb ahead of the mantel face.
                float hang=lerp(-.2,.04,smoothstep(.04,.32,age));
                float thread=hang+lift*ease+lift*.22*smoothstep(.55,1,age)*(1-along);
                float high=saturate((thread-hang)/rise);
                // Width is measured across the flow, so the steep part of the
                // climb is as soft as the level part, and it spreads with height.
                float slope=lift*6*along*(1-along)/reach;
                float width=(.07+.05*age+(.12+.18*age)*high)*sqrt(1+slope*slope);
                float off=q.y-thread;
                // Two filaments wander about the path and change width
                // independently, crossing and parting along its length.
                float w1=.6*sin(q.x*4.1+seed*9+seconds*.5)+.4*sin(q.x*9.3-seed*5+seconds*.9);
                float w2=.6*sin(q.x*5.7+seed*3+1.9-seconds*.4)+.4*sin(q.x*12.1+seed*7+seconds*.7);
                float d1=(off-w1*width*.55)/(width*(.55+.25*w2));
                float d2=(off+w2*width*.7)/(width*(.45-.2*w1));
                // Entrainment: clear air is drawn in along each filament. The
                // gaps widen with age and height until continuity is lost.
                // These are ramps across most of the noise range, not cuts.
                float n1=draftNoise(float2(q.x*3.3+seed*17.3-seconds*.12,off*2.2+seed*5.1+seconds*.2));
                float n2=draftNoise(float2(q.x*6.1+seed*3.9+seconds*.17,off*3.1-seconds*.15+7.7));
                float cut=lerp(.12,.58,age)+.2*high;
                float f1=saturate((n1-cut)*2.4+.35),f2=saturate((n2-cut)*2.4+.35);
                float halo=exp(-off*off/(width*width*3.2));
                float depth=halo*.30*(.5+.5*n1)+exp(-d1*d1)*f1*.8+exp(-d2*d2)*f2*.6;
                // No cap at either end: both simply run out.
                float ends=smoothstep(-.25,.1,q.x)*(1-smoothstep(reach*.6,reach*1.25+.3,q.x));
                // The lip thread waits for the feeder below to reach it.
                float life=smoothstep(.05,.16,age)*(1-smoothstep(.6,1,age));
                // The same smoke occupies more air as it rises and ages.
                depth*=ends*life*(1-.55*high)*(1-.5*age);
                // Feeder: one thin trail out of the firebox mouth. It runs
                // across the lip (along the sheet, not along the mantel), from
                // the sheet's faded lower border up to the origin end of the
                // lip thread, bending into it. Its front climbs first, so the
                // smoke is seen leaving the opening before it gathers at the
                // edge; then the supply stops, the tail lifts away from the
                // opening and clear air breaks what is left.
                const float mouth=-.46;
                float u=saturate((q.y-mouth)/(hang-mouth));
                float feedX=.10*u*u+.022*sin(q.y*11+seed*13+seconds*.7)*(1-u);
                float feedWidth=.03+.03*u+.02*age;
                float fd=(q.x-feedX)/feedWidth;
                float front=lerp(mouth,hang+.06,smoothstep(0,.09,age));
                float tail=lerp(mouth-.12,hang,smoothstep(.26,.5,age));
                float feedGap=saturate((n2-lerp(-.1,.55,smoothstep(.18,.45,age)))*2.4+.35);
                depth+=exp(-fd*fd)*feedGap*.5*(1-.4*age)
                    *(1-smoothstep(front-.1,front+.02,q.y))*smoothstep(tail-.02,tail+.12,q.y)
                    *smoothstep(0,.04,age)*(1-smoothstep(.3,.55,age));
                // Nothing reaches the sheet's borders from any view.
                float border=(1-smoothstep(2.2,2.6,abs(i.uv.x)))
                    *smoothstep(-.47,-.33,s)*(1-smoothstep(1.85,2.25,s));
                float alpha=1-exp(-depth*border*smoothstep(.06,.3,i.facing)*_DraftShape.z*_Opacity);
                // Dim cool grey, as bright as unlit smoke can be in this room
                // (a lighter value reads as solid against near-black wood once
                // encoded for display), warmed while it is near the opening.
                float3 tone=float3(.052,.056,.064)
                    +float3(.07,.03,.011)*exp(-up*2.2)*(1+_StudyRoomFlicker[0].w);
                return fixed4(tone*alpha,alpha);
            }
            ENDCG
        }
    }
    FallBack Off
}
