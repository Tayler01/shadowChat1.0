Shader "ShadowChat/StudyWax"
{
    Properties {
        _Color ("Aged beeswax", Color) = (1,1,1,1)
        _Glossiness ("Wax sheen", Range(0,1)) = .38
        _WaxGlow ("Warm scattering", Range(0,.2)) = .055
        _Micrograin ("Fine surface variation", Range(0,1)) = .08
    }
    SubShader {
        Tags { "RenderType"="Opaque" }
        LOD 200
        CGPROGRAM
        #pragma surface surf Standard fullforwardshadows vertex:vert addshadow
        #pragma target 3.0
        struct Input { float3 worldPos; float3 worldNormal; fixed4 color : COLOR; };
        fixed4 _Color;
        half _Glossiness, _WaxGlow, _Micrograin;
        float _StudyTime;

        void vert(inout appdata_full v) {
            // UV0.x=-1 marks only modeled drips; alpha still controls wax glow.
            // UV0.y leaves the attached upper end still as the lower end grows.
            float drip=(1-step(-.5,v.texcoord.x))*saturate(1-v.texcoord.y);
            // FBX axes and scale differ from the study's world coordinates.
            // Grow down by a bounded world-space distance, never mesh-local Y.
            float4 world=mul(unity_ObjectToWorld,v.vertex);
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
            // Old beeswax carries a faint pale bloom in soft uneven patches,
            // drawn out along the dipped length of the candle. It replaces a
            // regular cross-hatch and fades before it could alias.
            float3 p=IN.worldPos;
            float2 q=float2((p.x+p.z)*17,p.y*5.5);
            float resolved=1-saturate(max(length(ddx(q)),length(ddy(q)))*1.2-.2);
            float bloom=(waxNoise(q)-.5)*resolved*saturate(_Micrograin*8);
            // Light entering near the flame leaves through the thin upper
            // rim: the glow is strongest where the wax turns away from view.
            float3 view=normalize(_WorldSpaceCameraPos-p);
            float rim=1-saturate(dot(normalize(IN.worldNormal),view));
            rim*=rim;
            float warm=IN.color.a;
            float3 wax=_Color.rgb*IN.color.rgb;
            // Bloom is paler and slightly cooler; lit wax deepens toward honey.
            wax*=lerp(float3(1,1,1),float3(1.10,1.09,1.05),saturate(bloom*2));
            wax*=lerp(float3(1,1,1),float3(1.04,.93,.78),warm*.6);
            o.Albedo=wax;
            o.Metallic=0;
            // The softened wax below the wick is wet; bloomed wax is dull.
            o.Smoothness=saturate(_Glossiness-bloom*.22+warm*warm*.34);
            o.Alpha=1;
            o.Emission=_Color.rgb*float3(1,.48,.13)*_WaxGlow*warm*(1+1.3*rim);
        }
        ENDCG
    }
    FallBack "Standard"
}
