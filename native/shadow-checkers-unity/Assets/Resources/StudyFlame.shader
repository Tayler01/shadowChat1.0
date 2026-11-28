Shader "ShadowChat/StudyFlame"
{
    Properties { _MainTex("Fire frames",2D)="black"{} _Kind("Candle",Float)=0 _Phase("Phase",Float)=0 _Intensity("Glow",Float)=1 _Flicker("Shared flame and light energy",Float)=1 _Sway("Shared flame and light lean (hearth: x is height reach)",Vector)=(0,0,0,0) _Rate("Hearth frames per second",Float)=9 _Mirror("Mirror hearth frames",Float)=0 }
    SubShader {
        Tags {"Queue"="Transparent" "RenderType"="Transparent" "IgnoreProjector"="True"}
        Blend One OneMinusSrcAlpha
        ZWrite Off
        Cull Off
        Pass {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            struct appdata {float4 vertex:POSITION;float2 uv:TEXCOORD0;};
            struct v2f {float4 vertex:SV_POSITION;float2 uv:TEXCOORD0;};
            sampler2D _MainTex;float _Kind,_Phase,_Intensity,_StudyTime,_Flicker,_Rate,_Mirror;float4 _Sway;
            v2f vert(appdata v) {v2f o;o.vertex=UnityObjectToClipPos(v.vertex);o.uv=v.uv;return o;}
            float3 frame(float2 uv,float index) {
                float2 tile=float2(fmod(index,4),1-floor(index/4));
                return tex2D(_MainTex,(tile+clamp(uv,.002,.998))/float2(4,2)).rgb;
            }
            fixed4 frag(v2f i):SV_Target {
                float t=_StudyTime+_Phase;float2 uv=i.uv;
                if(_Kind>.5) {
                    uv.y/=lerp(1,_Flicker,.45);
                    // Every lean term vanishes at the wick: the body bends
                    // (y^2), tilts (y) and only the tip flutters (y^3).
                    float y=uv.y;float center=.5+_Sway.x*y*y+_Sway.y*y+_Sway.z*y*y*y;
                    float width=.19*pow(max(0,sin(y*3.14159)),.72)*(1-.6*y);
                    float d=abs(uv.x-center)/max(.004,width);
                    float edge=1-smoothstep(.65,1,d);
                    float envelope=smoothstep(0,.05,y)*(1-smoothstep(.84,1,y));
                    float core=(1-smoothstep(.04,.8,d))*(1-smoothstep(.3,.82,y));
                    float3 color=lerp(float3(1,.30,.045),float3(1,.86,.48),core);
                    color=lerp(float3(.12,.20,.8),color,smoothstep(.015,.14,y));
                    return float4(color*edge*envelope*_Intensity*_Flicker,0);
                }
                // Each tongue reaches between 80% and 100% of its plane with
                // its own slow draw of air. The plane above the tip is empty,
                // so visible area follows the reach exactly and the hearth
                // light (reach x gust x frame energy) stays in step with it.
                float reach=_Sway.x>.01?_Sway.x:1;
                uv.y/=reach;
                float inside=step(uv.y,1);
                if(_Mirror>.5) uv.x=1-uv.x;
                uv.x+=sin(uv.y*15-t*3.2)*.009*uv.y;
                float position=fmod(t*_Rate,8);float index=min(7,floor(position));
                float blend=smoothstep(0,1,position-index);
                float3 fire=lerp(frame(uv,index),frame(uv,fmod(index+1,8)),blend)*inside;
                float3 weights=float3(.2126,.7152,.0722);
                float luminance=dot(fire,weights);
                // Temperature follows height: pale straw where the gas leaves
                // the fuel, deep orange at the cooling tips. Only chroma moves;
                // each pixel keeps its photographed luminance.
                float3 heat=lerp(float3(1,.78,.46),float3(1,.40,.11),smoothstep(.08,.85,uv.y));
                fire=lerp(fire,heat*(luminance/dot(heat,weights)),.38);
                // Premultiplied fire attenuates the layers behind its bright
                // core; black atlas pixels stay completely transparent.
                float opacity=saturate(luminance*.72);
                return float4(fire*_Intensity*_Flicker,opacity);
            }
            ENDCG
        }
    }
}
