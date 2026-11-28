Shader "ShadowChat/BoardMarker" {
 // Formerly an unused flat candle colour. Now the single material behind every
 // tactical board marker: one combined mesh, vertex colours choose the hue,
 // UV0.x chooses how much a shape breathes with the shared study clock. That
 // clock is frozen by pause and reduced motion, so markers hold still too.
 Properties { _Boost("Inlay glow",Range(0,4))=1.5 }
 SubShader {
  Tags {"Queue"="Transparent" "RenderType"="Transparent" "IgnoreProjector"="True"}
  ZWrite Off Cull Off
  Blend SrcAlpha OneMinusSrcAlpha
  Offset -1,-1
  Pass {
   CGPROGRAM
   #pragma vertex vert
   #pragma fragment frag
   #include "UnityCG.cginc"
   float _Boost,_StudyTime;
   struct input { float4 vertex:POSITION; float4 color:COLOR; float2 uv:TEXCOORD0; };
   struct output { float4 vertex:SV_POSITION; half4 color:COLOR; };
   output vert(input v) {
    output o;o.vertex=UnityObjectToClipPos(v.vertex);
    float breath=1+v.uv.x*.2*sin(_StudyTime*3.1);
    o.color=half4(v.color.rgb*_Boost*breath,v.color.a);
    return o;
   }
   half4 frag(output i):SV_Target {return i.color;}
   ENDCG
  }
 }
}
