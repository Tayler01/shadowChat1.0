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
        _HideScale ("Hide photograph repeats per unit", Float) = .24
        _HideRelief ("Pebble relief depth in room units", Range(0,.02)) = 0
        _FolioBase ("Stacked folio seat heights", Vector) = (0,0,0,0)
        _FolioRise ("Stacked folio inverse heights", Vector) = (0,0,0,0)
        _GrainContrast ("Photographed grain depth", Range(0,1)) = 0
        _Patina ("Tarnish held in sheltered metal", Range(0,1)) = 0
        _HearthSoot ("Localized chimney soot", Range(0,1)) = 0
        _CandleContact ("Self-shade pooled at candle feet", Range(0,1)) = 0
        _EdgeSheen ("Hand-polished grazing sheen", Range(0,1)) = 0
        _SheenColor ("Sheen warmth", Color) = (1,.7,.45,1)
    }
    SubShader {
        Tags { "RenderType"="Opaque" }
        LOD 200
        CGPROGRAM
        #pragma surface surf Standard fullforwardshadows vertex:vert
        #pragma target 3.0
        struct Input { float2 uv_MainTex; float3 worldPos; float3 viewDir; fixed4 color : COLOR; float3 worldNormal; INTERNAL_DATA };
        float _HideScale, _HideRelief;
        float4 _FolioBase, _FolioRise;
        // The folios, page blocks and chair carry no UV atlas, so their
        // imported tangents may be absent or parallel to the normal. Give
        // every vertex a usable frame; meshes with real tangents keep them.
        void vert(inout appdata_full v) {
            float3 n=normalize(v.normal);
            float3 t=v.tangent.xyz-n*dot(n,v.tangent.xyz);
            if(dot(t,t)<.01) t=cross(n,abs(n.y)>.9?float3(1,0,0):float3(0,1,0));
            v.tangent=float4(normalize(t),v.tangent.w<0?-1:1);
        }
        sampler2D _MainTex, _NormalMap, _RoughMap, _LeatherGrain;
        fixed4 _Color, _SheenColor;
        half _EdgeSheen;
        half _Metallic, _Glossiness, _UseWoodMaps, _Micrograin, _PaperLines, _WaxGlow, _LeatherWear;
        half _WoodNormalStrength, _WoodRoughVariation;
        half _HearthSoot, _GrainContrast, _Patina, _CandleContact;
        // Flame positions (xyz) and energy offsets (w) shared by the room.
        float4 _StudyRoomFlicker[6];
        // Hide, vellum and parchment no longer call this; they read the photograph.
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
            float3 bedGlow=0;
            if(_HearthSoot>.001) {
                float3 p=IN.worldPos;
                float3 stoneNormal=WorldNormalVector(IN,o.Normal);
                float3 bare=o.Albedo;
                // The whole cavity is blackened, not a plume on the fireback:
                // the courses (faces near z 14.15), the jambs' inner cheeks
                // (|x+10.5| 2.80) and the slab under the fire. The jamb and
                // capital fronts (z 12.325, 11.625), the jambs' outer sides
                // (3.50), the slab's front apron and the chimney breast
                // (from y 1.98) fall outside every edge and stay clean.
                float within=1-smoothstep(2.9,3.3,abs(p.x+10.5));
                float under=1-smoothstep(1.55,1.95,p.y);
                float depth=smoothstep(12.45,13.25,p.z);
                float cavity=within*under*depth*_HearthSoot;
                // Heavy at the fuel and heavier up the throat, so the tongues
                // stand against dark stone with dark gaps between them.
                float soot=cavity*lerp(.80,.96,saturate((p.y+3.6)/3));
                // Up-facing slabs hold pale ash instead of half the soot.
                float level=smoothstep(.55,.9,stoneNormal.y);
                float ashen=dot(bare,float3(.2126,.7152,.0722));
                o.Albedo=lerp(bare,ashen*float3(1,.98,.94),level*cavity*.6);
                soot*=1-.5*level;
                // Joints and pits in the photograph hold the most; the worn
                // crowns are rubbed thinner, so courses still read as stone.
                o.Albedo*=1-soot*saturate(.94+(1-relief)*.6);
                // Soot is matte: no highlight from the hearth light.
                o.Smoothness*=1-.9*soot;
                // Heat from the ember bed itself: strongest on the slab and
                // the stone that faces the fuel, gone within a few courses.
                // It scales the stone's colour under the soot, so the base
                // stays red-orange with its joints and pits visible, and it
                // follows the hearth's energy signal.
                float3 toBed=float3(-10.5,-3.75,12.9)-p;
                float3 reachBed=toBed*float3(.45,1,1);
                float facingBed=saturate(dot(stoneNormal,normalize(toBed))*.8+.2);
                bedGlow=bare*(1-.5*soot)*float3(1.5,.46,.11)*facingBed*(1+_StudyRoomFlicker[0].w)
                    *.7*_HearthSoot/(1+dot(reachBed,reachBed)*1.6);
            }
            if(_CandleContact>.001) {
                // The two desk candles without a shadow map still shade their
                // own feet: a candle's shaft hides the tabletop around its
                // stick from the flame above. The pool sits under the same
                // moving source position the light uses, so it drifts and
                // breathes with that flame. The third candle casts real shadows.
                float pool=0;
                [unroll] for(int source=2;source<4;source++) {
                    float3 lamp=_StudyRoomFlicker[source].xyz;
                    float below=lamp.y-IN.worldPos.y;
                    float spread=below*.32;
                    float span=length(IN.worldPos.xz-lamp.xz);
                    pool+=(1-smoothstep(spread*.5,spread*1.15,span))*step(1.6,below)*step(below,3.4)
                        *(1-.25*_StudyRoomFlicker[source].w);
                }
                float3 deskNormal=WorldNormalVector(IN,o.Normal);
                o.Albedo*=1-saturate(pool)*saturate(deskNormal.y)*_CandleContact;
            }
            if(_Micrograin>.001) {
                float3 p=IN.worldPos*150;
                float grain=surfaceNoise(p.xz+p.y*float2(.31,.73))-.5;
                float visibility=1-saturate(max(length(ddx(p)),length(ddy(p)))*.4);
                o.Smoothness=saturate(o.Smoothness+grain*_Micrograin*visibility);
                o.Albedo*=1+grain*_Micrograin*.15*visibility;
            }
            if(_LeatherWear>.001) {
                // Spatial mapping also covers the rounded folios that have no
                // UV atlas. The photograph is laid large enough that each
                // pebble spans several pixels in a desk close-up; its own
                // mips return it to an even tone across the room.
                float2 q=(IN.worldPos.xz+IN.worldPos.y*float2(.31,.73))*_HideScale;
                float fine=tex2D(_LeatherGrain,q).r;
                // The same photograph a few mips down is the local mean: the
                // pebble is read against it, and it carries the broad patches
                // where the hide has dried and been handled.
                float mean=tex2Dbias(_LeatherGrain,float4(q,0,4)).r;
                // The photograph is light along the creases between pebbles.
                float crease=clamp((fine/max(mean,.08)-1)*1.8,-.5,.7);
                float handled=mean-.5;
                // Dye rubbed from the crowns of the grain where it is handled.
                float rubbed=saturate(-crease*3)*saturate(handled*6+.35);
                float3 hide=o.Albedo*(.94+handled*1.5)*(1-crease*.8);
                hide=lerp(hide,hide*1.45+.018,rubbed*.6);
                o.Albedo=lerp(o.Albedo,hide,_LeatherWear);
                // Crowns take the polish; creases and dry patches stay dull.
                o.Smoothness=saturate(o.Smoothness-(crease*.45+handled*.5)*_LeatherWear);
                if(_HideRelief>.0001) {
                    // Relief from the same sample, with no further texture
                    // reads: the height's screen derivatives tilt the surface
                    // normal. It fades before a pebble falls under two
                    // pixels, so distant leather cannot sparkle.
                    float2 footprint=fwidth(q);
                    float resolved=saturate(1.75-286*max(footprint.x,footprint.y));
                    float height=-crease*_HideRelief*resolved*64;
                    float3 T=WorldNormalVector(IN,float3(1,0,0)),B=WorldNormalVector(IN,float3(0,1,0));
                    float3 N=normalize(WorldNormalVector(IN,float3(0,0,1)));
                    float3 dpx=ddx(IN.worldPos)*64,dpy=ddy(IN.worldPos)*64;
                    float3 r1=cross(dpy,N),r2=cross(N,dpx);
                    float det=dot(dpx,r1);
                    float3 bumped=normalize(abs(det)*N-sign(det)*(ddx(height)*r1+ddy(height)*r2));
                    o.Normal=float3(dot(T,bumped),dot(B,bumped),dot(N,bumped));
                }
            }
            if(_PaperLines>.5) {
                // The four stacked folios each hold ten sewn gatherings. Their
                // modelled seats and heights give a continuous count up the
                // stack, so every band lies on its own gathering in the mesh.
                float4 seated=saturate((IN.worldPos.y-_FolioBase)*_FolioRise);
                float stack=seated.x+seated.y+seated.z+seated.w;
                float phase=(frac(stack)-.16456)*15.01;
                float perPixel=fwidth(stack)*15.01;
                float3 T=WorldNormalVector(IN,float3(1,0,0)),B=WorldNormalVector(IN,float3(0,1,0));
                float3 N=normalize(WorldNormalVector(IN,float3(0,0,1)));
                // Cut edges only, inside the page block, and only while a
                // gathering is wider than a pixel; beyond that the mean holds.
                float visible=saturate(1.6-1.6*perPixel)*(1-N.y*N.y)*step(0,phase)*step(phase,9.5);
                float signature=floor(phase)+floor(stack)*10;
                float tone=frac(signature*.618034+.37);
                float depth=.36+.24*frac(signature*.381966);
                // Each gathering swells at its middle and tucks into the
                // sewing above and below; no two are quite the same vellum.
                float swell=frac(phase)*2-1;
                o.Albedo*=lerp(1,(1+depth*.3333-depth*swell*swell)*(.88+.24*tone),visible);
                // Single leaves appear only when the eye is close enough to
                // separate them, and are an even tone at any other distance.
                float leaf=abs(frac(phase*8)-.5)*2;
                o.Albedo*=1-.16*(leaf-.5)*saturate(1.6-12.8*perPixel)*visible;
                float3 rounded=normalize(N+float3(0,swell*.55*visible,0));
                o.Normal=float3(dot(T,rounded),dot(B,rounded),dot(N,rounded));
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
            o.Emission=_Color.rgb*float3(1,.48,.13)*IN.color.a*_WaxGlow+bedGlow;
        }
        ENDCG
    }
    FallBack "Standard"
}
