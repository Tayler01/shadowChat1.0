Shader "ShadowChat/StudyWax"
{
    Properties {
        _Color ("Aged beeswax", Color) = (1,1,1,1)
        _Glossiness ("Cooled wax sheen", Range(0,1)) = .30
        _WaxGlow ("Flame light carried through the wax", Range(0,.6)) = .30
        _Micrograin ("Pale bloom patches", Range(0,1)) = .5
        _WaxScatter ("Light wrapped past the terminator", Range(0,1.5)) = .8
    }
    SubShader {
        Tags { "RenderType"="Opaque" }
        LOD 200
        CGPROGRAM
        #pragma surface surf Wax fullforwardshadows vertex:vert addshadow
        #pragma target 3.0
        #include "UnityPBSLighting.cginc"
        // lamp: the flame light standing over this candle (xyz) and its
        // current energy relative to rest (w). run: x marks a modeled drip,
        // y runs from 1 at its attached upper end to 0 at the bead.
        struct Input { float3 worldPos; float3 worldNormal; fixed4 color : COLOR; float4 lamp; float2 run; };
        fixed4 _Color;
        half _Glossiness, _WaxGlow, _Micrograin, _WaxScatter;
        float _StudyTime;
        float4 _StudyRoomFlicker[6];

        // Wax is not a hard-shadowed solid: light that strikes it re-emerges a
        // little way round the form. Standard shading is kept whole and only
        // the band it leaves black past the terminator is filled, in the deep
        // colour of light that has travelled through wax. It scales with the
        // light's own colour, attenuation and shadow, so nothing glows unlit.
        inline half4 LightingWax(SurfaceOutputStandard s, half3 viewDir, UnityGI gi) {
            half4 c=LightingStandard(s,viewDir,gi);
            half facing=dot(s.Normal,gi.light.dir);
            half through=max(saturate((facing+.55)/1.55)-saturate(facing),0);
            c.rgb+=s.Albedo*gi.light.color*half3(1,.62,.30)*(through*_WaxScatter);
            return c;
        }
        inline void LightingWax_GI(SurfaceOutputStandard s, UnityGIInput data, inout UnityGI gi) {
            LightingStandard_GI(s,data,gi);
        }

        void vert(inout appdata_full v, out Input o) {
            UNITY_INITIALIZE_OUTPUT(Input,o);
            // UV0.x=-1 marks only modeled drips; alpha still gates wax glow.
            // UV0.y leaves the attached upper end still as the lower end grows.
            float run=1-step(-.5,v.texcoord.x);
            float drip=run*saturate(1-v.texcoord.y);
            // FBX axes and scale differ from the study's world coordinates.
            // Grow down by a bounded world-space distance, never mesh-local Y.
            float4 world=mul(unity_ObjectToWorld,v.vertex);
            // Each candle answers its own flame: the nearest of the five
            // candle lights (the hearth is entry 0). Candles stand several
            // units apart, so every vertex of one candle picks the same one.
            float4 lamp=_StudyRoomFlicker[1];
            float3 away=lamp.xyz-world.xyz;
            float nearest=dot(away,away);
            [unroll] for(int source=2;source<6;source++) {
                away=_StudyRoomFlicker[source].xyz-world.xyz;
                float span=dot(away,away);
                lamp=lerp(lamp,_StudyRoomFlicker[source],step(span,nearest));
                nearest=min(nearest,span);
            }
            o.lamp=lamp;
            o.run=float2(run,v.texcoord.y);
            float2 cell=floor((world.xz+1.1)*.2);
            float delay=35+85*frac(sin(dot(cell,float2(37.7,91.3)))*43758.5453);
            float growth=saturate((_StudyTime-delay)/210);
            world.y-=drip*growth*.105;
            v.vertex=mul(unity_WorldToObject,world);
        }

        float waxNoise(float2 p) {
            float2 cell=floor(p),f=frac(p); f=f*f*(3-2*f);
            float4 seeds=float4(dot(cell,float2(127.1,311.7)),dot(cell+float2(1,0),float2(127.1,311.7)),dot(cell+float2(0,1),float2(127.1,311.7)),dot(cell+1,float2(127.1,311.7)));
            float4 values=frac(sin(seeds)*43758.5453);
            return lerp(lerp(values.x,values.y,f.x),lerp(values.z,values.w,f.x),f.y);
        }

        void surf(Input IN, inout SurfaceOutputStandard o) {
            float3 p=IN.worldPos;
            // The sealing wax on the desk shares this material; its dark
            // green channel keeps it out of the beeswax treatment.
            float bees=saturate(IN.color.g*4-1);
            float run=IN.run.x;
            // Every candle is built alike (ArtSource/create_study.py): the
            // flame light rests .29 above the rim, the well is .07 deep and
            // its floor .055 in radius inside a .10 rim.
            float depth=max(IN.lamp.y-p.y-.29,0);
            float reach=length(p.xz-IN.lamp.xz);
            // Warmth falls off with real distance below the flame (to 1/e in
            // .15, a little over half the candle's width) rather than with a
            // share of each candle's height. The authored alpha gates it: it
            // is zero on the lower shaft, the seal and the spills, and a
            // fifth on drips and the cup pool, which sit outside the body.
            float heat=exp2(-depth*9.6);
            float soft=heat*saturate(IN.color.a*3)*bees;
            // Liquid wax on the floor of the well, inside the raised rim.
            float pool=smoothstep(.6,.95,normalize(IN.worldNormal).y)*(1-smoothstep(.05,.085,reach))
                *saturate(IN.color.a*5-3)*bees;
            // Old beeswax carries a pale bloom in soft uneven patches drawn
            // out along the dipped length. Past the distance where patches
            // resolve it holds their mean, so tone does not shift or shimmer.
            // Warm wax near the flame has none.
            float2 q=float2(p.x*15+p.z*9,p.y*4.5);
            float resolved=1-saturate(max(length(ddx(q)),length(ddy(q)))*1.2-.2);
            float patch=lerp(.5,smoothstep(.3,.7,waxNoise(q)),resolved)*_Micrograin*(1-.7*soft);

            float3 wax=_Color.rgb*IN.color.rgb;
            // Cooled sides are opaque: a little darker and greyer. Wax warmed
            // by the flame clears toward honey; the liquid is deep amber.
            float3 cooled=wax*lerp(float3(1,1,1),float3(.90,.93,1.15),bees);
            wax=lerp(cooled,wax*float3(1.06,.88,.60),soft);
            wax*=lerp(float3(1,1,1),float3(1.16,1.16,1.20),patch);
            // A run set quickly in the air: creamier and more opaque than the
            // body, most where it gathers into the bead, thinning to the
            // body's own colour where it is only a film at the top.
            wax*=lerp(float3(1,1,1),float3(1.08,1.11,1.26),run*(1-.55*saturate(IN.run.y)));
            wax=lerp(wax,wax*float3(.75,.58,.34),pool);
            o.Albedo=wax;
            o.Metallic=0;
            // Bloomed wax and set runs are dull, warmed wax is satin, and
            // only the liquid in the well is wet. The seal keeps its polish.
            float sheen=_Glossiness+(1-bees)*.10-patch*.28+soft*.12-run*.10;
            o.Smoothness=saturate(lerp(sheen,.86,pool));
            o.Alpha=1;
            // The flame cannot light the outside of its own candle: every
            // side faces away from it. What is seen there is light that
            // entered the well and left through the wax, deeper in colour the
            // farther it travelled, and following that flame's own energy.
            // Runs lie over the body and pass half; the lit pool needs little.
            float3 carried=lerp(float3(1,.36,.08),float3(1,.60,.22),heat);
            o.Emission=_Color.rgb*carried*(_WaxGlow*soft*(1-.5*run)*(1-.7*pool)*(1+IN.lamp.w));
        }
        ENDCG
    }
    FallBack "Standard"
}
