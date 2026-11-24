Shader "ShadowChat/StudySurface"
{
    Properties {
        _Color ("Surface tint", Color) = (1,1,1,1)
        _MainTex ("Surface photograph", 2D) = "white" {}
        _NormalMap ("Wood grain normal", 2D) = "bump" {}
        _RoughMap ("Wood roughness", 2D) = "white" {}
        _UseWoodMaps ("Use wood PBR maps", Range(0,1)) = 0
        _WoodNormalStrength ("Wood grain relief", Range(0,1)) = .18
        _WoodRoughVariation ("Wood finish variation", Range(0,1)) = .24
        _Metallic ("Metal", Range(0,1)) = 0
        _Glossiness ("Polish", Range(0,1)) = .4
        _Micrograin ("Fine surface variation", Range(0,1)) = 0
        _PaperLines ("Layered paper edges", Range(0,1)) = 0
        _WaxGlow ("Warm wax scattering approximation", Range(0,.2)) = 0
        _LeatherWear ("Leather pores and mottling", Range(0,1)) = 0
        _LeatherGrain ("Photographed leather grain", 2D) = "gray" {}
        _GrainContrast ("Photographed grain depth", Range(0,1)) = 0
        _Patina ("Tarnish held in sheltered metal", Range(0,1)) = 0
        _HearthSoot ("Localized chimney soot", Range(0,1)) = 0
        _EdgeSheen ("Hand-polished grazing sheen", Range(0,1)) = 0
        _SheenColor ("Sheen warmth", Color) = (1,.7,.45,1)
    }
    SubShader {
        Tags { "RenderType"="Opaque" }
        LOD 200
        CGPROGRAM
        #pragma surface surf Standard fullforwardshadows
        #pragma target 3.0
        struct Input { float2 uv_MainTex; float3 worldPos; float3 viewDir; fixed4 color : COLOR; };
        sampler2D _MainTex, _NormalMap, _RoughMap, _LeatherGrain;
        fixed4 _Color, _SheenColor;
        half _EdgeSheen;
        half _Metallic, _Glossiness, _UseWoodMaps, _Micrograin, _PaperLines, _WaxGlow, _LeatherWear;
        half _WoodNormalStrength, _WoodRoughVariation;
        half _HearthSoot, _GrainContrast, _Patina;
        float surfaceNoise(float2 p) {
            float2 cell=floor(p),f=frac(p); f=f*f*(3-2*f);
            float4 seeds=float4(dot(cell,float2(127.1,311.7)),dot(cell+float2(1,0),float2(127.1,311.7)),dot(cell+float2(0,1),float2(127.1,311.7)),dot(cell+1,float2(127.1,311.7)));
            float4 values=frac(sin(seeds)*43758.5453);
            return lerp(lerp(values.x,values.y,f.x),lerp(values.z,values.w,f.x),f.y);
        }
        void surf(Input IN, inout SurfaceOutputStandard o) {
            float3 photograph=tex2D(_MainTex,IN.uv_MainTex).rgb;
            o.Metallic=_Metallic; o.Smoothness=_Glossiness; o.Alpha=1;
            // Fibres, pores and tool marks relative to their own surroundings.
            // Both samples are the same photograph, so only detail that is
            // already resolved at this distance is deepened: nothing is
            // invented and nothing can shimmer. The coarse sample is a few
            // texels of a small mip.
            float relief=1;
            if(_GrainContrast>.001) {
                float3 weights=float3(.2126,.7152,.0722);
                float surround=dot(tex2Dbias(_MainTex,float4(IN.uv_MainTex,0,4.5)).rgb,weights);
                relief=clamp(dot(photograph,weights)/max(surround,.004),.6,1.5);
                relief=lerp(1,relief,_GrainContrast);
            }
            o.Albedo=photograph*relief*_Color.rgb*IN.color.rgb;
            if(_UseWoodMaps>.5) {
                float3 normal=UnpackNormal(tex2D(_NormalMap,IN.uv_MainTex));
                o.Normal=normalize(float3(normal.xy*_WoodNormalStrength,normal.z));
                // Preserve the material's finish instead of replacing it with
                // near-mirror gloss wherever the roughness photograph is dark.
                float roughness=tex2D(_RoughMap,IN.uv_MainTex).r;
                o.Smoothness=saturate(_Glossiness+(.5-roughness)*_WoodRoughVariation);
            }
            // Open pores and joints stay dull while the worn high grain takes
            // the polish, so a flame's reflection is broken by the surface.
            o.Smoothness=saturate(o.Smoothness*(1+(relief-1)*.9));
            if(_Patina>.001) {
                // Handled faces stay bright; tarnish settles in soft, uneven
                // patches that are browner, duller and less mirror-like.
                float3 q=IN.worldPos*5.3;
                float2 area=q.xz+q.y*float2(.41,.67);
                float settled=surfaceNoise(area)*.65+surfaceNoise(area*2.7+11.3)*.35;
                // Beyond the distance where patches resolve, hold their mean
                // so far brass neither sparkles nor changes overall tone.
                float resolved=1-saturate(max(length(ddx(q)),length(ddy(q)))*1.4-.2);
                float tarnish=lerp(.3,smoothstep(.42,.78,settled),resolved)*_Patina;
                o.Albedo*=lerp(float3(1,1,1),float3(.52,.47,.36),tarnish);
                o.Smoothness*=1-.42*tarnish;
                o.Metallic*=1-.30*tarnish;
            }
            if(_HearthSoot>.001) {
                float3 p=IN.worldPos;
                float center=(p.x+10.5)/2.25;
                float plume=exp(-center*center)*saturate((p.y+3.3)/4.4);
                float back=smoothstep(13.1,13.8,p.z);
                float mottling=.8+.2*surfaceNoise(p.xy*3.7);
                o.Albedo*=1-plume*back*mottling*.92*_HearthSoot;
                o.Smoothness*=1-plume*back*.6;
            }
            if(_Micrograin>.001) {
                float3 p=IN.worldPos*150;
                float grain=surfaceNoise(p.xz+p.y*float2(.31,.73))-.5;
                float visibility=1-saturate(max(length(ddx(p)),length(ddy(p)))*.4);
                o.Smoothness=saturate(o.Smoothness+grain*_Micrograin*visibility);
                o.Albedo*=1+grain*_Micrograin*.15*visibility;
            }
            if(_LeatherWear>.001) {
                float2 p=IN.worldPos.xz+IN.worldPos.y*float2(.31,.73);
                float wear=surfaceNoise(p*3);
                // Spatial mapping also covers the rounded folios that have no
                // UV atlas. Mip filtering keeps distant library grain stable.
                float grain=tex2D(_LeatherGrain,p*.72).r-.5;
                o.Albedo*=lerp(1,.65+wear*.5,_LeatherWear);
                o.Albedo*=1+grain*.55*_LeatherWear;
                o.Smoothness=saturate(o.Smoothness+((wear-.5)*.15-grain*.55)*_LeatherWear);
            }
            if(_PaperLines>.5) {
                float paperPhase=IN.worldPos.y*850;
                float visibility=1-saturate(fwidth(paperPhase));
                o.Albedo*=1-.12*(.5+.5*sin(paperPhase))*visibility;
            }
            if(_EdgeSheen>.001) {
                // Waxed wood, handled leather and worked brass tighten their
                // polish at glancing angles. Only the response to the room's
                // existing lights and reflections changes; nothing self-glows.
                // This shader writes a tangent-space normal, so viewDir matches it.
                float edge=1-saturate(dot(normalize(IN.viewDir),o.Normal));
                edge*=edge*_EdgeSheen;
                o.Smoothness=saturate(o.Smoothness+edge*.4);
                o.Albedo*=lerp(float3(1,1,1),_SheenColor.rgb*1.5,edge);
            }
            o.Emission=_Color.rgb*float3(1,.48,.13)*IN.color.a*_WaxGlow;
        }
        ENDCG
    }
    FallBack "Standard"
}
