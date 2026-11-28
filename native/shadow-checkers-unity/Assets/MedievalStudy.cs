using UnityEngine;
using UnityEngine.Rendering;

public static class MedievalStudy
{
    static Material Surface(string name,Color tint,float metal,float polish,string texture=null)
    {
        var material=new Material(Resources.Load<Shader>("StudySurface"));material.name=name;material.color=tint;
        material.SetFloat("_Metallic",metal);material.SetFloat("_Glossiness",polish);
        if(texture!=null) material.mainTexture=Resources.Load<Texture2D>("Textures/"+texture);
        return material;
    }
    static void Detail(Transform parent,string name,Material material,bool shadows=true)
    {
        var source=Resources.Load<GameObject>("Models/"+name);
        if(source==null) throw new System.InvalidOperationException("Missing detailed study asset: "+name);
        var model=Object.Instantiate(source,parent);
        foreach(var renderer in model.GetComponentsInChildren<Renderer>()) {
            renderer.sharedMaterial=material;
            renderer.shadowCastingMode=shadows?ShadowCastingMode.On:ShadowCastingMode.Off;
            renderer.receiveShadows=true;
        }
    }
    public static void Build(Transform parent)
    {
        if(Resources.Load<GameObject>("Models/StudyArchitecture")==null) throw new System.InvalidOperationException("Baked study assets are missing");
        foreach(string name in new[]{"StudyArchitecture","StudyFurnishings"}) {
            var model=Object.Instantiate(Resources.Load<GameObject>("Models/"+name),parent);
            var material=new Material(Resources.Load<Shader>("BakedStudy"));
            material.mainTexture=Resources.Load<Texture2D>("Textures/"+name+"Lightmap");
            material.SetTexture("_WoodDetail",Resources.Load<Texture2D>("Textures/OakColor"));
            // The grade now carries the mood; the baked shelves, panelling and
            // mantel can afford to open up slightly behind the board.
            material.SetFloat("_Exposure",1.04f);
            // Panelling, shelf rails and mantel: deeper fibre from the same
            // oak photograph, and a low waxed sheen toward the hearth that
            // scales the baked radiance (shadowed wood stays shadowed).
            material.SetFloat("_WoodDetailStrength",.72f);
            material.SetFloat("_WoodSheen",.30f);
            foreach(var renderer in model.GetComponentsInChildren<Renderer>()) {
                renderer.sharedMaterial=material;
                renderer.shadowCastingMode=ShadowCastingMode.Off;
                renderer.receiveShadows=false;
            }
        }
        RenderSettings.fog=false;
        var bindings=Surface("Tooled library leather",new Color(.85f,.85f,.85f),.03f,.38f,"BookSpines");
        var leatherGrain=Resources.Load<Texture2D>("Textures/LeatherRough");
        // Shelf spines take colour and finish from the hide photograph alone:
        // at library distance its mips are even, so no relief is computed.
        bindings.SetTexture("_LeatherGrain",leatherGrain);bindings.SetFloat("_LeatherWear",.65f);
        // Spines rubbed by generations of hands return a little candlelight
        // at their rounded edges; the gilded atlas itself is left untouched.
        bindings.SetFloat("_EdgeSheen",.16f);bindings.SetColor("_SheenColor",new Color(.95f,.68f,.44f));
        Detail(parent,"StudyBindings",bindings,false);
        // Worked brass: a little brighter and tighter so candle glints survive
        // phone size, with warm patina held in the sheltered turnings.
        var brass=Surface("Engraved aged brass",new Color(.60f,.44f,.21f),.82f,.70f);
        brass.SetFloat("_Micrograin",.10f);brass.SetFloat("_EdgeSheen",.5f);
        brass.SetColor("_SheenColor",new Color(1,.62f,.30f));
        // Uneven tarnish breaks the uniform gilt: duller brown patches between
        // the handled, still-bright faces. Shared by the chair tacks and frame.
        brass.SetFloat("_Patina",.55f);Detail(parent,"StudyMetals",brass);
        // Waxed walnut: deeper raised grain and a soft raking sheen along the
        // desk toward the hearth, without returning to mirror-like highlights.
        var wood=Surface("Close walnut grain",new Color(.80f,.75f,.67f),0,.55f,"OakColor");
        wood.SetTexture("_NormalMap",Resources.Load<Texture2D>("Textures/OakNormal"));
        wood.SetTexture("_RoughMap",Resources.Load<Texture2D>("Textures/OakRough"));wood.SetFloat("_UseWoodMaps",1);
        wood.SetFloat("_WoodNormalStrength",.32f);wood.SetFloat("_WoodRoughVariation",.36f);
        wood.SetFloat("_EdgeSheen",.22f);wood.SetColor("_SheenColor",new Color(1,.58f,.30f));
        // Deepen the photographed figure and let open pores stay dull under
        // the polish, so the grain reads in both colour and reflection. One
        // material serves the desk, the chair frame and the portrait frame.
        wood.SetFloat("_GrainContrast",.55f);
        // The two desk candles that are vertex lights pool their own shade
        // around their sticks; the shader reads the moving flame positions.
        wood.SetFloat("_CandleContact",.42f);
        Detail(parent,"StudyWood",wood);
        var paper=Surface("Layered vellum edges",new Color(.65f,.57f,.41f),0,.12f);paper.SetFloat("_PaperLines",1);
        // The page blocks sit where ArtSource/study_details.py stacks the four
        // folios: each rests on the one below, .395 of its own height scale
        // tall, from the tabletop. The shader counts gatherings from these.
        var folioBase=new Vector4();var folioRise=new Vector4();float seat=-.955f;
        var folioHeight=new[]{1.1f,.85f,1.03f,.9f};
        for(int index=0;index<4;index++) {
            folioBase[index]=seat;folioRise[index]=1/(.395f*folioHeight[index]);seat+=.395f*folioHeight[index];
        }
        paper.SetVector("_FolioBase",folioBase);paper.SetVector("_FolioRise",folioRise);
        Detail(parent,"StudyPaper",paper);
        // Pebbled goatskin: the hide photograph is laid so one pebble is about
        // .04 units, with real relief on the table folios and the chair.
        var leather=Surface("Embossed folio leather",Color.white,0,.32f);leather.SetFloat("_LeatherWear",1);
        leather.SetTexture("_LeatherGrain",leatherGrain);
        leather.SetFloat("_HideScale",.24f);leather.SetFloat("_HideRelief",.006f);
        // Handled leather polishes along its rounded backs and worn corners.
        leather.SetFloat("_EdgeSheen",.30f);leather.SetColor("_SheenColor",new Color(.95f,.66f,.42f));
        Detail(parent,"StudyLeather",leather);
        var wax=new Material(Resources.Load<Shader>("StudyWax"));wax.name="Hand dipped beeswax";
        // Aged beeswax, a little less saturated than fresh; the shader cools
        // the opaque sides and warms only the wax its own flame reaches.
        // Dull bloomed sheen (.30), resolvable pale patches (.5), flame light
        // carried through the upper wax (.30) and a soft terminator (.8).
        wax.color=new Color(.76f,.65f,.47f);wax.SetFloat("_Glossiness",.30f);
        wax.SetFloat("_Micrograin",.5f);wax.SetFloat("_WaxGlow",.30f);wax.SetFloat("_WaxScatter",.8f);
        Detail(parent,"StudyWax",wax);
        // Parchment is skin: a finer, shallower lay of the shared hide grain
        // gives the sheet tooth and a faint cockle under the candle. The
        // engraved lines are only multiplied, so the ink stays as dark.
        var parchment=Surface("Engraved parchment",new Color(.9f,.85f,.74f),0,.13f,"StudyMap");
        parchment.SetTexture("_LeatherGrain",leatherGrain);parchment.SetFloat("_LeatherWear",.28f);
        parchment.SetFloat("_HideScale",.30f);parchment.SetFloat("_HideRelief",.0025f);
        Detail(parent,"StudyMaps",parchment);
        Detail(parent,"StudyWine",Surface("Wine in worked goblet",new Color(.065f,.008f,.014f),0,.94f),false);
        var ink=Surface("Glazed ink stoneware",new Color(.018f,.022f,.024f),.05f,.56f);ink.SetFloat("_Micrograin",.2f);
        Detail(parent,"StudyInk",ink);
        var stone=Surface("Fire-worn limestone",new Color(.46f,.44f,.40f),0,.14f,"HearthStoneColor");
        stone.SetTexture("_NormalMap",Resources.Load<Texture2D>("Textures/HearthStoneNormal"));
        stone.SetFloat("_UseWoodMaps",1);stone.SetFloat("_WoodNormalStrength",.65f);
        stone.SetFloat("_WoodRoughVariation",0);stone.SetFloat("_Micrograin",.16f);
        stone.SetFloat("_HearthSoot",1);
        // Pits, tool marks and joints deepen from the stone photograph itself.
        stone.SetFloat("_GrainContrast",.40f);
        Detail(parent,"StudyStone",stone);
        var chair=new GameObject("Old study armchair");chair.transform.SetParent(parent,false);
        chair.AddComponent<StudyChair>().Build(wood,leather,brass);
        var portrait=new GameObject("Old scholar portrait");portrait.transform.SetParent(parent,false);
        var painting=Surface("Aged oil and varnish",Color.white,0,.28f,"StudyPortrait");
        painting.SetFloat("_Micrograin",.10f);
        portrait.AddComponent<StudyPortrait>().Build(wood,brass,painting);
        parent.gameObject.AddComponent<MedievalStudyEffects>();
        parent.gameObject.AddComponent<StudyWindow>();

    }
}
