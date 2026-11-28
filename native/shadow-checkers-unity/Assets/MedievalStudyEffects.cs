using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

public class MedievalStudyEffects : MonoBehaviour
{
    readonly List<Transform> flames=new List<Transform>();
    readonly List<Material> materials=new List<Material>();
    readonly List<Light> lights=new List<Light>();
    readonly List<Material> flameMaterials=new List<Material>();
    readonly List<float> phases=new List<float>();
    // Mean linear luminance of the eight atlas frames, in shader playback order.
    static readonly float[] fireEnergy={.05032428f,.05847893f,.05832806f,.06428558f,.05825381f,.06081240f,.06365429f,.05771127f};
    // Each hearth tongue plays the photographed frames at its own pace, and
    // the middle one is mirrored, so the three never line up as one loop.
    // The shader reads the same rate; the light integrates the same frames.
    static readonly float[] fireRate={9f,7.7f,10.4f};
    // Each tongue's share of the visible fire is its plane's share of the
    // total area (13.6, 5.143 and 3.9435 square units); all three use the
    // same frames and gain, and now vary independently.
    static readonly float[] fireShare={.5995f,.2267f,.1738f};
    // Mean of gust x reach below; keeps the hearth light at its old average.
    const float FireMean=.90f;
    // Firebox draft: start, seconds, origin along the lip from the hearth
    // centre, direction, slide, rise, strength, shape seed. One wisp at a
    // time; the list repeats every DraftLoop seconds of the room clock.
    const float DraftLoop=296f;
    const int DraftStride=8;
    static readonly float[] draftEvents={
        9f,8.5f,.9f,-1f,.75f,1.25f,.85f,.13f,
        47f,7f,-1.2f,1f,.55f,1f,.6f,.58f,
        71.5f,9.5f,-.1f,1f,.9f,1.45f,1f,.31f,
        133f,7.5f,1.4f,-1f,.6f,1.1f,.7f,.77f,
        162f,8f,-1.5f,1f,.8f,1.3f,.8f,.05f,
        214f,9f,-.4f,-1f,.7f,1.4f,.9f,.92f,
        262.5f,7f,.6f,1f,.5f,.95f,.55f,.44f};
    static readonly int FlickerId=Shader.PropertyToID("_Flicker"),SwayId=Shader.PropertyToID("_Sway");
    static readonly int DraftId=Shader.PropertyToID("_Draft"),DraftShapeId=Shader.PropertyToID("_DraftShape");
    readonly Vector4[] roomFlicker=new Vector4[6];
    Mesh quad,hearth,draft;float clock;bool paused,reducedMotion;
    Material draftMaterial;MeshRenderer draftRenderer;
    // Strength and direction of the firebox draft currently crossing the mantel.
    float mantelDraft,mantelDraftDirection;
    public void Configure(bool reduced,bool hidden) {reducedMotion=reduced;paused=hidden;}
    void Awake()
    {
        quad=new Mesh {name="Study flame plane"};
        quad.vertices=new[]{new Vector3(-.5f,0,0),new Vector3(.5f,0,0),new Vector3(.5f,1,0),new Vector3(-.5f,1,0)};
        quad.uv=new[]{Vector2.zero,Vector2.right,Vector2.one,Vector2.up};quad.triangles=new[]{0,2,1,0,3,2};quad.RecalculateBounds();
        // A fire seated in its fuel bed: staggered tongues leave the charred
        // wood visible instead of filling the entire fireplace with one flare.
        hearth=StudyHearth.CreateMesh();
        var fuel=new GameObject("Charred oak and banked embers");fuel.transform.SetParent(transform,false);
        fuel.AddComponent<MeshFilter>().sharedMesh=hearth;
        var charcoal=new Material(Resources.Load<Shader>("StudyCharcoal"));
        charcoal.mainTexture=Resources.Load<Texture2D>("Textures/OakColor");materials.Add(charcoal);
        var fuelRenderer=fuel.AddComponent<MeshRenderer>();fuelRenderer.sharedMaterial=charcoal;
        fuelRenderer.shadowCastingMode=ShadowCastingMode.Off;fuelRenderer.receiveShadows=true;
        // The planes are a ninth taller than before because each tongue now
        // breathes between 80% and 100% of its plane; the mean height is kept.
        Flame(new Vector3(-10.5f,-3.55f,13.35f),new Vector2(3.4f,4f),false,0);
        Flame(new Vector3(-11.65f,-3.48f,12.85f),new Vector2(1.85f,2.78f),false,2.6f);
        Flame(new Vector3(-9.45f,-3.47f,12.65f),new Vector2(1.65f,2.39f),false,5.1f);
        for(int tongue=0;tongue<3;tongue++) {
            flameMaterials[tongue].SetFloat("_Rate",fireRate[tongue]);
            flameMaterials[tongue].SetFloat("_Mirror",tongue==1?1:0);
        }
        foreach(var p in new[]{new Vector3(7.6f,1.815f,-3.5f),new Vector3(-7.1f,1.415f,4.5f),new Vector3(-7.9f,1.065f,-5.8f),new Vector3(-8,4.9f,13.1f),new Vector3(-13.3f,4.45f,13.1f)}) Flame(p,new Vector2(.40f,.46f),true,p.x);
        // The existing hearth light now reaches across the desk (range 16 -> 23,
        // same intensity and flicker). The board is 15.6 units away, so the
        // pieces gain a faint warm back edge opposite the key; no light is added.
        AddLight(new Vector3(-10.5f,-.2f,11.6f),new Color(1,.47f,.19f),2.2f,23);
        AddLight(new Vector3(7.6f,2,-3.5f),new Color(1,.67f,.35f),1.45f,10);
        AddLight(new Vector3(-7.1f,1.6f,4.5f),new Color(1,.67f,.35f),1.45f,10);
        AddLight(new Vector3(-7.9f,1.25f,-5.8f),new Color(1,.67f,.35f),1.1f,8);
        AddLight(new Vector3(-8,5.085f,13.1f),new Color(1,.67f,.35f),.75f,6);
        AddLight(new Vector3(-13.3f,4.635f,13.1f),new Color(1,.67f,.35f),.75f,6);
        // One nearby candle provides moving contact shadows. Distant candles
        // remain vertex lights rather than adding five more shadow cubemaps.
        lights[1].renderMode=LightRenderMode.ForcePixel;
        lights[1].shadows=LightShadows.Soft;lights[1].shadowCustomResolution=128;
        lights[1].shadowNearPlane=.08f;lights[1].shadowBias=.035f;lights[1].shadowNormalBias=.12f;
        CreateDraft();
    }
    // The top of the firebox opening is the underside of the lowest mantel
    // cornice (ArtSource/create_study.py, 'Projecting mantel cornice' at
    // y 1.65): underside y 1.525, forward edge z 11.575, 7.55 wide about
    // x -10.5, overhanging the jamb fronts (z 12.325) by .75. The sheet hangs
    // in the mouth of the opening below that edge, turns the lip and stands in front of the
    // cornice faces and rosettes above (nearest z 11.36). The room's own
    // depth buffer hides whatever part the mantel covers from a given view.
    void CreateDraft()
    {
        var shader=Resources.Load<Shader>("StudyDraft");
        if(shader==null || !shader.isSupported) return;
        // Profile in (z, y); index 5 is level with the lip, where the sheet's
        // v is zero. The first trial ran .04 under the underside, where it
        // was hidden or depth-clipped until the smoke was already on the
        // cornice face. The sheet now starts a quarter-unit back and a
        // fifth-unit below the underside, in the open mouth of the firebox,
        // and passes the lip .135 in front of it: from a level
        // or low view the onset shows against the opening, and from the
        // seated view the cornice still covers the part behind its edge.
        // Above the lip the earlier profile (z 11.43 at y 1.66, 11.38 at
        // 1.78) ran through the lower arcs of the mantel rosettes, whose
        // ring tubes occupy z 11.358-11.422 from y 1.63 up: the depth test
        // cut a hard ring-shaped bite out of the smoke. The sheet now rolls
        // outward as it turns the lip and stays at least .027 clear of the
        // rings, so nothing on the mantel face can cut it.
        var profile=new[]{
            new Vector2(11.85f,1.30f),new Vector2(11.70f,1.31f),new Vector2(11.60f,1.34f),new Vector2(11.53f,1.40f),
            new Vector2(11.49f,1.47f),new Vector2(11.44f,1.525f),new Vector2(11.36f,1.60f),new Vector2(11.29f,1.70f),
            new Vector2(11.26f,1.94f),new Vector2(11.25f,2.2f),new Vector2(11.23f,2.7f),new Vector2(11.19f,3.3f),new Vector2(11.16f,3.75f)};
        const int lip=5;const float half=2.6f,centre=-10.5f;
        float before=0;for(int index=0;index<lip;index++) before+=Vector2.Distance(profile[index],profile[index+1]);
        var vertices=new Vector3[profile.Length*2];var uv=new Vector2[profile.Length*2];
        var triangles=new int[(profile.Length-1)*6];
        float along=-before;
        for(int index=0;index<profile.Length;index++) {
            if(index>0) along+=Vector2.Distance(profile[index-1],profile[index]);
            vertices[index*2]=new Vector3(centre-half,profile[index].y,profile[index].x);
            vertices[index*2+1]=new Vector3(centre+half,profile[index].y,profile[index].x);
            uv[index*2]=new Vector2(-half,along);uv[index*2+1]=new Vector2(half,along);
            if(index<profile.Length-1) {
                int first=index*2,slot=index*6;
                triangles[slot]=first;triangles[slot+1]=first+2;triangles[slot+2]=first+1;
                triangles[slot+3]=first+1;triangles[slot+4]=first+2;triangles[slot+5]=first+3;
            }
        }
        draft=new Mesh {name="Firebox draft sheet"};
        draft.vertices=vertices;draft.uv=uv;draft.triangles=triangles;draft.RecalculateNormals();draft.RecalculateBounds();
        draftMaterial=new Material(shader) {name="Stray firebox wood smoke"};materials.Add(draftMaterial);
        var wisp=new GameObject("Firebox draft under the mantel lip");wisp.transform.SetParent(transform,false);
        wisp.AddComponent<MeshFilter>().sharedMesh=draft;
        draftRenderer=wisp.AddComponent<MeshRenderer>();draftRenderer.sharedMaterial=draftMaterial;
        draftRenderer.shadowCastingMode=ShadowCastingMode.Off;draftRenderer.receiveShadows=false;
        draftRenderer.lightProbeUsage=LightProbeUsage.Off;draftRenderer.reflectionProbeUsage=ReflectionProbeUsage.Off;
        // Dormant until the clock reaches an event: no draw between wisps.
        draftRenderer.enabled=false;
    }
    void UpdateDraft()
    {
        mantelDraft=0;
        if(draftRenderer==null) return;
        bool active=false;
        // Reduced motion holds a clear room rather than a frozen puff.
        if(!reducedMotion) {
            float time=Mathf.Repeat(clock,DraftLoop);
            for(int item=0;item<draftEvents.Length;item+=DraftStride) {
                float age=(time-draftEvents[item])/draftEvents[item+1];
                if(age<=0 || age>=1) continue;
                draftMaterial.SetVector(DraftId,new Vector4(draftEvents[item+2],age,draftEvents[item+3],draftEvents[item+7]));
                draftMaterial.SetVector(DraftShapeId,new Vector4(draftEvents[item+4],draftEvents[item+5],draftEvents[item+6],draftEvents[item+1]));
                // The same air that spills the smoke leans the mantel candles.
                float swell=Mathf.Sin(age*Mathf.PI);
                mantelDraft=swell*swell*draftEvents[item+6];mantelDraftDirection=draftEvents[item+3];
                active=true;break;
            }
        }
        if(draftRenderer.enabled!=active) draftRenderer.enabled=active;
    }
    void Flame(Vector3 position,Vector2 size,bool candle,float phase)
    {
        var obj=new GameObject(candle?"Living candle flame":"Living hearth fire");obj.transform.SetParent(transform);obj.transform.position=position;obj.transform.localScale=new Vector3(size.x,size.y,1);
        obj.AddComponent<MeshFilter>().sharedMesh=quad;
        var mat=new Material(Resources.Load<Shader>("StudyFlame"));mat.mainTexture=Resources.Load<Texture2D>("Textures/HearthFlames");mat.SetFloat("_Kind",candle?1:0);mat.SetFloat("_Phase",phase);mat.SetFloat("_Intensity",candle?1.5f:1.05f);
        materials.Add(mat);var renderer=obj.AddComponent<MeshRenderer>();renderer.sharedMaterial=mat;renderer.shadowCastingMode=ShadowCastingMode.Off;renderer.receiveShadows=false;
        flames.Add(obj.transform);
        flameMaterials.Add(mat);phases.Add(phase);
    }
    void AddLight(Vector3 position,Color color,float intensity,float range)
    {
        var light=new GameObject("Gentle flame light").AddComponent<Light>();light.transform.SetParent(transform);light.transform.position=position;light.type=LightType.Point;light.color=color;light.intensity=intensity;light.range=range;light.shadows=LightShadows.None;
        if(lights.Count>=2)light.renderMode=LightRenderMode.ForceVertex;
        lights.Add(light);
    }
    void LateUpdate()
    {
        if(!paused && !reducedMotion) clock+=Mathf.Min(Time.unscaledDeltaTime,.05f);
        Shader.SetGlobalFloat("_StudyTime",clock);
        FaceFlames(Camera.main);
        UpdateDraft();
        // Each tongue has its own slow draw of air: it brightens and reaches
        // a little higher together, at periods unrelated to the frame loop.
        // The light sums exactly what the three shaders are told to show:
        // frame energy (same rate, phase and interpolation) x gust x height.
        float fire=0;
        for(int i=0;i<3;i++) {
            float t=clock+phases[i];
            // Kept small: the board must not pump with the hearth.
            float gust=1+.07f*Mathf.Sin(t*.83f+i*2.1f)+.04f*Mathf.Sin(t*1.91f+i*4.3f);
            float reach=.90f+.07f*Mathf.Sin(t*.61f+i*1.7f)+.03f*Mathf.Sin(t*2.3f+i*.9f);
            flameMaterials[i].SetFloat(FlickerId,gust);
            flameMaterials[i].SetVector(SwayId,new Vector4(reach,0,0,0));
            fire+=fireShare[i]*gust*reach*FireEnergy(t,fireRate[i]);
        }
        lights[0].intensity=2.2f*fire/FireMean;
        for(int i=3;i<flameMaterials.Count;i++) {
            float phase=phases[i],t=clock+phase;
            // An occasional shared draught: the mantel pair lean with the
            // firebox draft; the desk candles answer a rarer breath of room
            // air that reaches each one a moment apart. Otherwise every flame
            // keeps its own small, independent flutter.
            float draught,lean;
            if(i>=6) {draught=mantelDraft;lean=draught*.10f*mantelDraftDirection;}
            else {
                float arrival=clock-(flames[i].position.x+8)*.12f;
                draught=Mathf.SmoothStep(0,1,Mathf.InverseLerp(1.25f,1.9f,Mathf.Sin(arrival*.23f)+Mathf.Sin(arrival*.37f+2.1f)));
                lean=draught*.10f;
            }
            // A leaning flame burns a little lower and dimmer, then recovers.
            float pulse=(1+Mathf.Sin(t*2.7f+phase)*.045f+Mathf.Sin(t*4.1f)*.022f+Mathf.Sin(t*7.3f+phase)*.009f)*(1-.06f*draught);
            flameMaterials[i].SetFloat(FlickerId,pulse);
            // x bends the body, y tilts it, z flutters only the tip: all three
            // vanish at the wick, so the base stays seated and steady.
            var sway=new Vector4(Mathf.Sin(t*2.7f+phase)*.055f+lean,Mathf.Sin(t*4.1f)*.018f+lean*.3f,
                Mathf.Sin(t*9.1f+phase*1.7f)*.02f*(1+2*draught),0);
            flameMaterials[i].SetVector(SwayId,sway);
            int index=i-2;float baseline=index<3?1.45f:index==3?1.1f:.75f;
            // The shader changes both radiance and flame height. Integrate
            // both so the cast light follows its total visible glow.
            float heightScale=Mathf.Lerp(1,pulse,.45f);
            lights[index].intensity=baseline*pulse*heightScale;
            // Follow the bright body of the same flame, including its lean and
            // height change. Tiny source movement gives the nearby shadow its
            // natural sway without an unrelated random shadow animation.
            // Optical readback places the rendered luminous centroid at 44% height.
            const float luminousHeight=.44f;
            lights[index].transform.position=flames[i].TransformPoint(new Vector3(
                sway.x*luminousHeight*luminousHeight+sway.y*luminousHeight+sway.z*luminousHeight*luminousHeight*luminousHeight,
                luminousHeight*heightScale,0));
        }
        for(int i=0;i<lights.Count;i++) {
            var p=lights[i].transform.position;float baseline=i==0?2.2f:i<3?1.45f:i==3?1.1f:.75f;
            roomFlicker[i]=new Vector4(p.x,p.y,p.z,lights[i].intensity/baseline-1);
        }
        Shader.SetGlobalVectorArray("_StudyRoomFlicker",roomFlicker);
    }
    static float FireEnergy(float time,float rate)
    {
        float position=Mathf.Repeat(time*rate,8);int index=Mathf.Min(7,Mathf.FloorToInt(position));
        return Mathf.Lerp(fireEnergy[index],fireEnergy[(index+1)%8],Mathf.SmoothStep(0,1,position-index))/.05898108f;
    }
    public void FaceFlames(Camera camera)
    {
        if(camera!=null) foreach(var flame in flames) {var toward=camera.transform.position-flame.position;toward.y=0;if(toward.sqrMagnitude>.01f) flame.rotation=Quaternion.LookRotation(toward);}
    }
    void OnDestroy() {foreach(var material in materials) Destroy(material);Destroy(quad);Destroy(hearth);if(draft!=null) Destroy(draft);}
}
