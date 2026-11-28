Shader "ShadowChat/BoardEngraving"
{
    // Gilded, cut-in coordinates. One combined glyph mesh; UV1 is the same
    // glyph shifted toward the key light so the cut gains a shadowed wall.
    Properties {
        _MainTex ("Font atlas", 2D) = "white" {}
        _Color ("Gilt fill", Color) = (.82,.60,.27,1)
        _Shade ("Cut shadow", Color) = (.006,.005,.004,1)
    }
    SubShader {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" "IgnoreProjector"="True" }
        Pass {
            Tags { "LightMode"="ForwardBase" }
            ZTest LEqual ZWrite Off Cull Off
            Blend SrcAlpha OneMinusSrcAlpha
            Offset -1,-1
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            #include "UnityLightingCommon.cginc"
            struct appdata { float4 vertex:POSITION; float2 uv:TEXCOORD0; float2 cut:TEXCOORD1; };
            struct v2f { float4 vertex:SV_POSITION; float2 uv:TEXCOORD0; float2 cut:TEXCOORD1; half3 light:TEXCOORD2; };
            sampler2D _MainTex;
            fixed4 _Color,_Shade;
            v2f vert(appdata v) {
                v2f o;o.vertex=UnityObjectToClipPos(v.vertex);o.uv=v.uv;o.cut=v.cut;
                // The band is horizontal: follow the key light and room ambient
                // so the gilding dims with the study instead of glowing.
                o.light=_LightColor0.rgb*saturate(_WorldSpaceLightPos0.y)+max(0,ShadeSH9(half4(0,1,0,1)));
                return o;
            }
            fixed4 frag(v2f i):SV_Target {
                float fill=tex2D(_MainTex,i.uv).a;
                float wall=tex2D(_MainTex,i.cut).a;
                float3 gilt=_Color.rgb*i.light*(.8+.9*saturate(fill-wall));
                float3 color=lerp(_Shade.rgb,gilt,fill);
                return fixed4(color,saturate(fill+wall*.75));
            }
            ENDCG
        }
    }
}
