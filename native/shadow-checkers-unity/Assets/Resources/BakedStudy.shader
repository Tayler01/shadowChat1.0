Shader "ShadowChat/BakedStudy" {
 Properties { _MainTex("Baked Cycles radiance",2D)="white"{} _Exposure("Exposure",Range(.5,2))=1 _WoodDetail("Walnut fibres",2D)="white"{} _WoodDetailStrength("Wood detail",Range(0,1))=.55 _WoodSheen("Waxed wood firelight sheen",Range(0,1))=0 }
 SubShader { Tags {"RenderType"="Opaque"} LOD 100
  Pass {
   CGPROGRAM
   #pragma vertex vert
   #pragma fragment frag
   #pragma target 3.0
   #pragma multi_compile_fog
   #include "UnityCG.cginc"
   struct appdata {float4 vertex:POSITION;float3 normal:NORMAL;float2 uv:TEXCOORD0;float2 detail:TEXCOORD1;fixed4 color:COLOR;};
   struct v2f {float4 pos:SV_POSITION;float2 uv:TEXCOORD0;float3 world:TEXCOORD1;float3 detail:TEXCOORD3;float3 normal:TEXCOORD4;UNITY_FOG_COORDS(2)};
   sampler2D _MainTex,_WoodDetail;float _Exposure,_WoodDetailStrength,_WoodSheen;float4 _StudyRoomFlicker[6];
   v2f vert(appdata v){v2f o;o.pos=UnityObjectToClipPos(v.vertex);o.uv=v.uv;o.world=mul(unity_ObjectToWorld,v.vertex).xyz;o.detail=float3(v.detail,v.color.r);o.normal=UnityObjectToWorldNormal(v.normal);UNITY_TRANSFER_FOG(o,o.pos);return o;}
   fixed4 frag(v2f i):SV_Target {
    fixed4 c=tex2D(_MainTex,i.uv);float flicker=0;
    if(i.detail.z>.001 && _WoodDetailStrength>.001) {
     float fine=dot(tex2D(_WoodDetail,i.detail.xy).rgb,float3(.2126,.7152,.0722));
     float broad=dot(tex2Dbias(_WoodDetail,float4(i.detail.xy,0,5)).rgb,float3(.2126,.7152,.0722));
     // Restore fibres without multiplying in the photograph's dark tint twice.
     float grain=clamp(fine/max(broad,.002),.55,1.65);
     float wood=saturate(i.detail.z);
     c.rgb*=lerp(1,grain,wood*_WoodDetailStrength);
     // Waxed panelling and shelf rails return a broad, low sheen from the
     // hearth. It scales the baked radiance, so shadowed and occluded wood
     // stays dark, and the open grain takes less polish than the ridges.
     // Only wood is affected; no light or pass is added.
     float3 toFire=_StudyRoomFlicker[0].xyz-i.world;
     float reach=dot(toFire,toFire);
     float3 fire=toFire*rsqrt(max(reach,.01));
     float3 view=normalize(_WorldSpaceCameraPos-i.world);
     float3 normal=normalize(i.normal);
     float facing=saturate(dot(normal,fire));
     float gloss=saturate(dot(normal,normalize(fire+view)));
     gloss*=gloss;gloss*=gloss;gloss*=gloss*gloss;
     float sheen=gloss*facing*(1+_StudyRoomFlicker[0].w)/(1+reach*.012);
     c.rgb*=1+sheen*wood*_WoodSheen*saturate(grain*1.4-.4)*float3(1.6,1.25,.9);
    }
    // The wrought-iron grate is baked nearly black. Its five bars stand
    // between the viewer and the fire, so their rounded sides catch a thin
    // warm edge that follows the hearth's energy. Bounded to the bars
    // (x -12.3..-8.3, y -4.1..-2.35, z 12.1); nothing else is touched.
    float3 bar=abs(i.world-float3(-10.3,-3.22,12.1));
    if(bar.x<2.25 && bar.y<.98 && bar.z<.16) {
     float3 toEye=normalize(_WorldSpaceCameraPos-i.world);
     float3 iron=normalize(i.normal);
     float3 toFlame=normalize(float3(-10.5,-3.0,13.0)-i.world);
     float graze=1-saturate(dot(iron,toEye));graze*=graze;
     float lit=saturate(dot(iron,toFlame)*.5+.5);
     c.rgb+=float3(.9,.36,.10)*graze*lit*lit*(1+_StudyRoomFlicker[0].w)*.55;
    }
    // Modulate the existing warm baked radiance rather than adding unoccluded
    // light to dark crevices. This approximates bounce; it is not realtime GI.
    [unroll] for(int source=0;source<6;source++) {
     float3 delta=i.world-_StudyRoomFlicker[source].xyz;
     float radius=source==0?70:22;
     float falloff=saturate(1-dot(delta,delta)/radius);
     flicker+=_StudyRoomFlicker[source].w*falloff*falloff*.7;
    }
    c.rgb*=_Exposure*(1+flicker*float3(1,.8,.55));
    UNITY_APPLY_FOG(i.fogCoord,c);return c;
   }
   ENDCG
  }
 } FallBack Off
}
