Shader "ShadowChat/VeinedMarble"
{
    Properties {
        _Color ("Stone", Color) = (.03,.035,.045,1)
        _Vein ("Veins", Color) = (.7,.75,.82,1)
        _Metallic ("Metallic", Range(0,1)) = .25
        _Glossiness ("Polish", Range(0,1)) = .65
        _PlanarStrength ("Glass reflection", Range(0,1)) = 0
        _PlanarFloor ("Reflection seen straight on", Range(0,1)) = .14
        _MainTex ("Marble surface", 2D) = "white" {}
        _SurfaceUV ("Per-object stone cut", Vector) = (1,1,0,0)
        _UseTexture ("Use PBR surface", Range(0,1)) = 0
        _InvertMap ("Light marble variation", Range(0,1)) = 0
        _VeinRemap ("Tint photographic veins", Range(0,1)) = 0
        _VeinRange ("Vein contrast range", Vector) = (.008,.12,0,0)
        _PolishVariation ("Mineral polish variation", Range(0,.3)) = 0
        _StoneProjection ("Continuous solid stone cut", Range(0,1)) = 0
        _RimLight ("Polished edge light", Color) = (0,0,0,1)
        _ContactShade ("Foot contact shading", Range(0,1)) = 0
        _FaceLight ("Polished face sheen (a: share kept at grazing angles)", Color) = (0,0,0,0)
        _FaceVein ("Face sheen gain along veins", Range(-1,3)) = 0
        _Keyline ("Comfort collar on the turned lip (a: strength)", Color) = (0,0,0,0)
        _Inlay ("Metal inlay sharing the solid-cut mesh (a: enabled)", Color) = (0,0,0,0)
        _InlayVein ("Inlay streaks", Color) = (0,0,0,0)
        _InlayFinish ("Inlay metallic (x) and polish (y)", Vector) = (0,0,0,0)
    }
    SubShader {
        Tags { "RenderType"="Opaque" }
        LOD 200
        CGPROGRAM
        // Generate the caster here so it shares the per-piece instancing
        // properties; the Standard fallback submits every piece separately.
        #pragma surface surf Standard fullforwardshadows addshadow
        #pragma target 3.0
        struct Input { float3 worldPos; float3 worldNormal; float4 screenPos; float2 uv_MainTex; };
        fixed4 _Color, _Vein, _RimLight, _FaceLight, _Keyline, _Inlay, _InlayVein;
        half4 _InlayFinish;
        half _Metallic, _Glossiness, _PlanarStrength, _PlanarFloor, _UseTexture, _InvertMap;
        half _VeinRemap, _PolishVariation, _StoneProjection, _ContactShade, _FaceVein;
        float4 _VeinRange;
        sampler2D _MainTex;
        sampler2D _BoardReflection;
        float _HasBoardReflection;
        UNITY_INSTANCING_BUFFER_START(StoneCuts)
            UNITY_DEFINE_INSTANCED_PROP(float4, _SurfaceUV)
        UNITY_INSTANCING_BUFFER_END(StoneCuts)
        float hash(float3 p) { return frac(sin(dot(p,float3(127.1,311.7,74.7)))*43758.5453); }
        float noise(float3 p) {
            float3 i=floor(p), f=frac(p); f=f*f*(3-2*f);
            return lerp(lerp(lerp(hash(i),hash(i+float3(1,0,0)),f.x),lerp(hash(i+float3(0,1,0)),hash(i+float3(1,1,0)),f.x),f.y),lerp(lerp(hash(i+float3(0,0,1)),hash(i+float3(1,0,1)),f.x),lerp(hash(i+float3(0,1,1)),hash(i+float3(1,1,1)),f.x),f.y),f.z);
        }
        // Untextured stone and metal: object-space streaks over a faint haze.
        float3 streaked(float3 p,float3 body,float3 streak,out float vein) {
            float warp=noise(p*2)*2+noise(p*5)*.7+noise(p*13)*.22;
            float veinDistance=abs(sin(p.x*5+p.z*3+p.y*4+warp*8));
            vein=1-smoothstep(.01,.085,veinDistance);
            float haze=noise(p*22)*.018;
            return lerp(body+haze,streak,vein*.72);
        }
        void surf(Input IN, inout SurfaceOutputStandard o) {
            float vein=0;
            half contact=1, collar=0, stoneShare=1;
            half metallic=_Metallic, polish=_Glossiness, variation=_PolishVariation;
            bool inlay=false;
            // Textured stone/leather skips the procedural noise work on phone GPUs.
            if(_UseTexture>.5) {
                float4 cut=UNITY_ACCESS_INSTANCED_PROP(StoneCuts,_SurfaceUV);
                float3 stone;
                if(_StoneProjection>.5) {
                    // Object-space projection follows the piece as it moves/turns.
                    // The same volume continues across its cap, waist and bevels.
                    // Reuse existing interpolants to stay within mobile SM3 limits.
                    float3 localPos=mul(unity_WorldToObject,float4(IN.worldPos,1)).xyz;
                    float3 localNormal=mul(IN.worldNormal,(float3x3)unity_ObjectToWorld);
                    // The solid cut never reads its UVs, so on a piece they
                    // carry the mark of its metal triangles (x=1) at no
                    // interpolant cost. Off unless the material names an inlay.
                    inlay=_Inlay.a>.5 && IN.uv_MainTex.x>.5;
                    float3 weights=pow(abs(localNormal),4);
                    weights/=max(dot(weights,1),.0001);
                    stone=tex2D(_MainTex,localPos.zy*cut.xy+cut.zw).rgb*weights.x
                        +tex2D(_MainTex,localPos.xz*cut.xy+cut.zw).rgb*weights.y
                        +tex2D(_MainTex,localPos.xy*cut.xy+cut.zw).rgb*weights.z;
                    // The turned foot darkens toward the square it stands on.
                    // It travels with the piece and needs no shadow geometry.
                    contact=lerp(1-_ContactShade,1,smoothstep(0,.075,localPos.y));
                    // High-contrast collar: the upward half of the turned lip,
                    // outside the metal ring (.307) and up to the stone's edge
                    // (.372). Zero strength in the normal presentation.
                    collar=_Keyline.a*smoothstep(.314,.328,length(localPos.xz))
                        *smoothstep(.3,.65,normalize(localNormal).y);
                } else stone=tex2D(_MainTex,IN.uv_MainTex*cut.xy+cut.zw).rgb;
                vein=smoothstep(_VeinRange.x,_VeinRange.y,dot(stone,float3(.2126,.7152,.0722)));
                float3 tinted=lerp(_Color.rgb,_Vein.rgb,vein);
                stone=lerp(stone,1-stone,_InvertMap);
                o.Albedo=lerp(stone*_Color.rgb,tinted,_VeinRemap);
            } else o.Albedo=streaked(mul(unity_WorldToObject,float4(IN.worldPos,1)).xyz,_Color.rgb,_Vein.rgb,vein);
            // Inlay triangles take the untextured metal finish in full and
            // none of the stone's foot shading, collar or sheen. A real branch
            // with no texture reads inside, so stone pixels skip the noise.
            UNITY_BRANCH
            if(inlay) {
                o.Albedo=streaked(mul(unity_WorldToObject,float4(IN.worldPos,1)).xyz,_Inlay.rgb,_InlayVein.rgb,vein);
                metallic=_InlayFinish.x; polish=_InlayFinish.y; variation=0;
                contact=1; collar=0; stoneShare=0;
            }
            o.Albedo=lerp(o.Albedo,_Keyline.rgb,collar);
            o.Albedo*=contact; o.Occlusion=contact;
            o.Metallic=metallic; o.Smoothness=saturate(polish-vein*variation); o.Alpha=1;
            float3 toCamera=normalize(_WorldSpaceCameraPos-IN.worldPos);
            float grazing=1-saturate(dot(toCamera,normalize(IN.worldNormal)));
            // A restrained sheen along turned edges separates dark stone from
            // dark squares. It is view-dependent polish, not an added light.
            o.Emission=_RimLight.rgb*grazing*grazing*grazing*contact*stoneShare;
            // The counterpart for faces seen straight on: the overhead view
            // has no grazing edge at all, so the polished cap itself returns a
            // little of the room. It follows the veining and keeps the stone
            // body, not only its metal ring, apart from the square beneath.
            half facing=1-grazing;
            o.Emission+=_FaceLight.rgb*lerp(_FaceLight.a,1,facing*facing)
                *max(0,1+vein*_FaceVein)*contact*(1-collar)*stoneShare;
            o.Emission+=_Keyline.rgb*collar*.35;
            if(_PlanarStrength>.001 && _HasBoardReflection>.5) {
                // Polished stone under glass: the room stays readable from the
                // seated view and strengthens toward the far, grazing squares.
                float fresnel=pow(max(grazing,.0001),3.2);
                float reflection=_PlanarStrength*(_PlanarFloor+(1-_PlanarFloor)*fresnel);
                o.Albedo*=1-reflection;
                // Meta/shadow passes can supply a zero projection denominator.
                float2 reflectionUv=IN.screenPos.xy/max(IN.screenPos.w,.0001);
                o.Emission+=tex2D(_BoardReflection,reflectionUv).rgb*reflection;
            }
        }
        ENDCG
    }
    FallBack "Standard"
}
