using System;
using System.Collections;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using UnityEngine;
using UnityEngine.Rendering;

// Unity presents authoritative snapshots. Only the authenticated host submits moves.
public partial class ShadowBoard : MonoBehaviour
{
    [Serializable] public class Position { public int row; public int col; }
    [Serializable] public class Piece { public string id; public string owner; public int row; public int col; public bool king; }
    [Serializable] public class Move { public string pieceId; public Position[] path; public Position[] captures; }
    [Serializable] public class Snapshot
    {
        public int version; public string revision; public Piece[] pieces; public string viewerSlot;
        public string selectedPieceId; public Position[] destinations; public Position[] helpers;
        public Position[] lastPath; public Position[] lastCaptures; public Move lastMove;
        public bool disabled; public bool showHints; public bool reducedMotion; public bool highContrast;
        public string boardSkin; public string winner;
        // Moves played in the game itself. Absent on older hosts (plyKnown
        // false), which are presented exactly as before. `revision` only
        // counts renders and must never be read as game history.
        public int ply; public bool plyKnown;
    }
    [Serializable] class BoardEvent { public int version = 1; public string type; public string revision; public int row; public int col; }
    [Serializable] class Projection { public int row; public int col; public float x; public float y; }
    [Serializable] class Pointer {public float x;public float y;}
    [Serializable] class ProjectionEvent { public int version = 1; public string type = "projection"; public string revision; public Projection[] squares; }
    class Token { public GameObject root; public Piece piece; public Coroutine motion; public bool moving; public bool revealing; public Bounds pickBounds; }

    [DllImport("__Internal")] static extern void ShadowChatEvent(string payload);
    readonly Dictionary<string, Token> tokens = new Dictionary<string, Token>();
    readonly List<Renderer> darkTiles = new List<Renderer>();
    readonly List<Renderer> lightTiles = new List<Renderer>();
    Camera view;
    PlanarBoardReflection boardMirror;
    bool mirrorWasBusy;
    Snapshot current;
    Material silver, oldGold, whiteMarble, blackMarble, frameMarble, boardWhite, boardBlack, slateStone, blackStone, trim, markerMaterial;
    // Static board dressing and every tactical marker are combined meshes:
    // one renderer each instead of one renderer per strip, stud, letter or ring.
    sealed class Parts
    {
        public readonly List<Vector3> vertices=new List<Vector3>(),normals=new List<Vector3>();
        public readonly List<Color> colors=new List<Color>();
        public readonly List<Vector2> uv=new List<Vector2>(),uv2=new List<Vector2>();
        public readonly List<int> indices=new List<int>();
        static readonly Vector3[] Faces={Vector3.right,Vector3.left,Vector3.up,Vector3.down,Vector3.forward,Vector3.back};
        public void Clear() {vertices.Clear();normals.Clear();colors.Clear();uv.Clear();uv2.Clear();indices.Clear();}
        public int Vertex(Vector3 position,Vector3 normal,Color color,Vector2 a,Vector2 b)
        {
            vertices.Add(position);normals.Add(normal);colors.Add(color);uv.Add(a);uv2.Add(b);
            return vertices.Count-1;
        }
        public void Triangle(Vector3 a,Vector3 b,Vector3 c,Vector3 outward,Color color,float pulse=0)
        {
            var normal=Vector3.Cross(b-a,c-a).normalized;
            if(Vector3.Dot(normal,outward)<0) {var swap=b;b=c;c=swap;normal=-normal;}
            var weight=new Vector2(pulse,0);
            int first=Vertex(a,normal,color,weight,weight);Vertex(b,normal,color,weight,weight);Vertex(c,normal,color,weight,weight);
            indices.Add(first);indices.Add(first+1);indices.Add(first+2);
        }
        public void Quad(Vector3 a,Vector3 b,Vector3 c,Vector3 d,Vector3 outward,Color color,float pulse=0)
        {
            Triangle(a,b,c,outward,color,pulse);Triangle(a,c,d,outward,color,pulse);
        }
        public void Box(Vector3 center,Vector3 size)
        {
            var extent=size*.5f;
            foreach(var normal in Faces) {
                var u=Mathf.Abs(normal.x)>.5f?Vector3.forward:Vector3.right;
                var v=Vector3.Cross(normal,u);
                var origin=center+Vector3.Scale(normal,extent);
                var du=Vector3.Scale(u,extent);var dv=Vector3.Scale(v,extent);
                Quad(origin-du-dv,origin+du-dv,origin+du+dv,origin-du+dv,normal,Color.white);
            }
        }
        // A faceted, hand-forged nail head.
        public void Stud(Vector3 foot,float half,float height)
        {
            var apex=foot+Vector3.up*height;
            var corners=new[]{foot+Vector3.right*half,foot+Vector3.forward*half,foot+Vector3.left*half,foot+Vector3.back*half};
            for(int i=0;i<4;i++) {
                var a=corners[i];var b=corners[(i+1)%4];
                Triangle(apex,a,b,(a+b)*.5f-foot+Vector3.up*half,Color.white);
            }
        }
        // Flat regular polygon band on the board: a ring, disc, diamond or square.
        public void Band(Vector3 center,float inner,float outer,int sides,float turn,Color color,float pulse)
        {
            inner=Mathf.Max(0,inner);
            for(int i=0;i<sides;i++) {
                float a=turn+i*Mathf.PI*2/sides,b=turn+(i+1)*Mathf.PI*2/sides;
                var da=new Vector3(Mathf.Cos(a),0,Mathf.Sin(a));var db=new Vector3(Mathf.Cos(b),0,Mathf.Sin(b));
                if(inner<=0) Triangle(center,center+da*outer,center+db*outer,Vector3.up,color,pulse);
                else Quad(center+da*inner,center+da*outer,center+db*outer,center+db*inner,Vector3.up,color,pulse);
            }
        }
        // Flat bar from a to b.
        public void Bar(Vector3 a,Vector3 b,float width,Color color,float pulse)
        {
            var along=(b-a).normalized;var across=new Vector3(-along.z,0,along.x)*width*.5f;
            Quad(a-across,a+across,b+across,b-across,Vector3.up,color,pulse);
        }
        public void Apply(Mesh mesh,bool secondUv=false)
        {
            mesh.Clear();
            mesh.SetVertices(vertices);mesh.SetNormals(normals);mesh.SetColors(colors);mesh.SetUVs(0,uv);
            if(secondUv) mesh.SetUVs(1,uv2);
            mesh.SetTriangles(indices,0);mesh.RecalculateBounds();
        }
    }
    readonly Parts markerParts=new Parts(),labelParts=new Parts();
    Mesh markerMesh,labelMesh;
    bool labelsDirty;int labelRetries;
    const float MarkerY=.176f;
    const string LabelGlyphs="ABCDEFGH12345678";
    const int LabelFontSize=48;
    const float LabelScale=.0042f;
    static readonly Color MarkerGold=new Color(1,.70f,.20f,1),MarkerEmber=new Color(1,.34f,.10f,1);
    float cameraAngle;
    float cameraPitch=27.144f;
    float cameraZoom=1;
    bool tactical;
    Vector2 pressPoint;
    bool pressed;
    bool ready;
    ReflectionProbe roomReflection;
    bool reflectionCaptured;
    const int MovingPieceLayer=9;
    Material contrastLight, contrastDark;
    Material engravingMaterial;
    Font engravingFont;
    readonly Dictionary<string,Mesh[]> tokenMeshes = new Dictionary<string,Mesh[]>();
    readonly List<Mesh> boardMeshes = new List<Mesh>();

    void Start()
    {
        Application.targetFrameRate = 60;
#if UNITY_WEBGL && !UNITY_EDITOR
        WebGLInput.captureAllKeyboardInput = false;
#endif
        QualitySettings.vSyncCount = 0;
        QualitySettings.pixelLightCount = 2;
        QualitySettings.shadows = ShadowQuality.All;
        QualitySettings.shadowDistance = 25;
        QualitySettings.shadowResolution = ShadowResolution.High;
        QualitySettings.antiAliasing = 2;
        BuildScene();
        ready = true;
        Emit(new BoardEvent { type = "ready" });
#if UNITY_EDITOR
        // A visible starting table in Editor; live snapshots replace this preview.
        var pieces = new List<Piece>();
        for (int r=0;r<8;r++) for(int c=0;c<8;c++)
            if ((r+c)%2==1 && (r<3 || r>4)) pieces.Add(new Piece {id="preview-"+r+"-"+c,owner=r>4?"player_one":"player_two",row=r,col=c});
        ReceiveSnapshot(JsonUtility.ToJson(new Snapshot {version=1,revision="editor",pieces=pieces.ToArray(),viewerSlot="player_one",boardSkin="cinematic",disabled=true}));
#endif
    }

    Material Metal(string name, Color color, float metallic, float smoothness)
    {
        var m=new Material(Resources.Load<Material>("InstancedMarble")); m.name=name; m.color=color; m.SetColor("_Vein",color*1.2f);
        m.SetFloat("_Metallic",metallic); m.SetFloat("_Glossiness",smoothness); return m;
    }
    Material Stone(string name,Color stone,Color vein,float polish,Color edgeLight,float contact)
    {
        var m=new Material(Resources.Load<Material>("InstancedMarble")); m.name=name;
        m.SetColor("_Color",stone); m.SetColor("_Vein",vein);
        m.SetFloat("_Metallic",.02f); m.SetFloat("_Glossiness",polish);
        m.SetTexture("_MainTex",Resources.Load<Texture2D>("Textures/BlackMarbleColor"));m.SetFloat("_UseTexture",1);
        m.SetFloat("_VeinRemap",1);m.SetFloat("_PolishVariation",.025f);m.SetFloat("_StoneProjection",1);
        m.SetColor("_RimLight",edgeLight);m.SetFloat("_ContactShade",contact);
        return m;
    }
    // Piece presentation for the comfort setting. Only properties of the two
    // shared stone materials and the two shared relief materials change, so
    // no renderer is touched and instancing batches stay as they were.
    bool pieceContrast;
    void ApplyPieceContrast(bool strong)
    {
        pieceContrast=strong;
        // Face sheen (alpha: share kept at grazing angles) and lip collar.
        // Normal: a near-neutral graphite cap on the dark side, a faint blue
        // return on silver. High contrast: silver becomes a bright cool disc inside an
        // ink collar; graphite becomes a mid-grey disc inside a pale collar.
        // Normal-mode values are calibrated through the study grade, whose
        // shadow end multiplies by (.93,.99,1.09): the graphite sheen is set
        // warm-of-neutral in linear so it lands as neutral charcoal, and the
        // silver body carries more red under the candle key so it lands as
        // neutral silver. High contrast keeps its own cooler silver stone.
        // Brighten Silver while keeping graphite distinct from the dark squares.
        whiteMarble.SetColor("_Color",strong?new Color(.63f,.72f,.84f):new Color(.69f,.77f,.81f));
        whiteMarble.SetColor("_Vein",strong?new Color(.29f,.36f,.50f):new Color(.32f,.39f,.48f));
        whiteMarble.SetColor("_FaceLight",strong?new Color(.56f,.64f,.76f,1):new Color(0,.14f,.30f,1));
        whiteMarble.SetFloat("_FaceVein",strong?-.35f:0);
        whiteMarble.SetColor("_Keyline",strong?new Color(.05f,.07f,.13f,1):Color.clear);
        blackMarble.SetColor("_FaceLight",strong?new Color(.36f,.40f,.47f,.6f):new Color(.117f,.133f,.154f,.25f));
        blackMarble.SetFloat("_FaceVein",.6f);
        blackMarble.SetColor("_Keyline",strong?new Color(.70f,.76f,.86f,1):Color.clear);
        PieceCarvings.SetHighContrast(strong);
    }
    GameObject Combined(string name,Mesh mesh,Material material,bool shadows)
    {
        var o=new GameObject(name);o.transform.SetParent(transform,false);
        o.AddComponent<MeshFilter>().sharedMesh=mesh;
        var renderer=o.AddComponent<MeshRenderer>();renderer.sharedMaterial=material;
        renderer.shadowCastingMode=shadows?ShadowCastingMode.On:ShadowCastingMode.Off;renderer.receiveShadows=shadows;
        return o;
    }
    GameObject Block(string name, Vector3 position, Vector3 scale, Material material)
    {
        var o=GameObject.CreatePrimitive(PrimitiveType.Cube); o.name=name; o.transform.SetParent(transform);
        o.transform.position=position; o.transform.localScale=scale; o.GetComponent<Renderer>().sharedMaterial=material;
        return o;
    }
    void BuildScene()
    {
        // Faction metal: cool polished steel on the silver stone, warm antique
        // gold on the dark stone. The dark side keeps a metal edge against the
        // dark squares it always stands on, in colour and in greyscale.
        silver=Metal("Moonlit steel inlay",new Color(.80f,.84f,.90f),.70f,.72f);
        oldGold=Metal("Antique gold inlay",new Color(.80f,.58f,.24f),.70f,.70f);
        // Silver side: blue-grey statuary marble with slate-blue veining. The
        // cool bias survives the candle key light, so the stone stays silver
        // beside the warm pale squares instead of drifting to cream.
        // ApplyPieceContrast owns the stone and vein colour for each mode.
        whiteMarble=Stone("Silver marble",new Color(.69f,.77f,.81f),new Color(.32f,.39f,.48f),.82f,new Color(.035f,.045f,.06f),.35f);
        // Dark side: graphite marble at a real black-stone reflectance (these
        // colours are sRGB; the old value was about a tenth of it and read as a
        // hole inside its gold ring). The squares below stay far deeper.
        blackMarble=Stone("Black marble",new Color(.185f,.205f,.245f),new Color(.45f,.50f,.58f),.84f,new Color(.085f,.10f,.125f),.45f);
        ApplyPieceContrast(false);
        // Each piece draws its inlay with its stone: the stone material carries
        // the faction metal's own colour, streaks and finish (alpha 1 enables).
        void Inlay(Material stone,Material metal)
        {
            stone.SetColor("_Inlay",metal.color);stone.SetColor("_InlayVein",metal.GetColor("_Vein"));
            stone.SetVector("_InlayFinish",new Vector4(metal.GetFloat("_Metallic"),metal.GetFloat("_Glossiness"),0,0));
        }
        Inlay(whiteMarble,silver);Inlay(blackMarble,oldGold);
        // Frame and plinth: deep Nero Marquina with bright calcite veins.
        frameMarble=Stone("Nero Marquina frame",new Color(.006f,.009f,.014f),new Color(.40f,.46f,.51f),.86f,Color.black,0);
        boardWhite=new Material(whiteMarble); boardWhite.name="Pale marble squares";boardWhite.color=new Color(.74f,.73f,.70f);
        boardWhite.SetColor("_Vein",new Color(.30f,.32f,.36f));boardWhite.SetFloat("_PlanarStrength",.6f); boardWhite.SetFloat("_Glossiness",.88f);
        boardWhite.SetColor("_RimLight",Color.black);boardWhite.SetFloat("_ContactShade",0);
        // Piece-only treatments must not follow the copy onto the squares.
        boardWhite.SetColor("_FaceLight",Color.clear);boardWhite.SetFloat("_FaceVein",0);boardWhite.SetColor("_Keyline",Color.clear);boardWhite.SetColor("_Inlay",Color.clear);
        boardBlack=new Material(frameMarble); boardBlack.name="Obsidian marble squares";boardBlack.color=new Color(.008f,.010f,.014f);
        boardBlack.SetColor("_Vein",new Color(.34f,.39f,.44f));boardBlack.SetFloat("_PlanarStrength",.74f); boardBlack.SetFloat("_Glossiness",.92f);
        boardWhite.SetVector("_VeinRange",new Vector4(.015f,.20f,0,0));
        // Board UVs already encode individual stone cuts in two combined meshes.
        boardWhite.SetFloat("_StoneProjection",0);boardBlack.SetFloat("_StoneProjection",0);
        slateStone=Metal("Slate",new Color(.22f,.27f,.32f),.18f,.4f);
        blackStone=Metal("Basalt",new Color(.04f,.055f,.065f),.18f,.4f);
        trim=Metal("Gilded edges",new Color(.66f,.42f,.13f),.68f,.68f);
        markerMaterial=new Material(Resources.Load<Shader>("CandleGlow"));markerMaterial.name="Inlaid tactical markers";
        RenderSettings.ambientMode=AmbientMode.Trilight;
        ApplyViewLighting();
        RenderSettings.ambientEquatorColor=new Color(.07f,.055f,.04f);
        RenderSettings.ambientGroundColor=new Color(.025f,.020f,.014f);
        RenderSettings.reflectionIntensity=.8f;
        view=new GameObject("Table Camera").AddComponent<Camera>(); view.transform.SetParent(transform);view.tag="MainCamera";
        view.clearFlags=CameraClearFlags.SolidColor; view.backgroundColor=new Color(.012f,.024f,.033f);
        view.orthographic=false; view.fieldOfView=43; view.nearClipPlane=.1f; view.farClipPlane=85;
        boardMirror=view.gameObject.AddComponent<PlanarBoardReflection>();
        view.gameObject.AddComponent<StudyColorGrade>();
        var light=new GameObject("Soft study key").AddComponent<Light>(); light.transform.SetParent(transform);
        light.type=LightType.Directional; light.color=new Color(.98f,.85f,.68f); light.intensity=.85f;
        light.transform.rotation=Quaternion.Euler(38,-45,0); light.shadows=LightShadows.Soft;
        // Leave room for quantized mobile shadow depths on rough stone. The
        // former near-zero bias exposed self-shadow patches during camera motion.
        // Preserve the same shadow map and light energy; phone motion QA remains
        // necessary because desktop captures do not reproduce every GPU artifact.
        light.shadowStrength=.82f; light.shadowBias=.05f; light.shadowNormalBias=.12f;
        var rim=new GameObject("Window fill").AddComponent<Light>(); rim.transform.SetParent(transform);
        rim.type=LightType.Directional; rim.color=new Color(.70f,.82f,1); rim.intensity=.30f;
        rim.transform.rotation=Quaternion.Euler(32,150,0);rim.renderMode=LightRenderMode.ForceVertex;
        MedievalStudy.Build(transform);
        var baseSize=new Vector3(10.1f,.7f,10.1f);
        var plinth=Block("Carved stone table",new Vector3(0,-.605f,0),Vector3.one,frameMarble);
        var baseMesh=StoneBaseMesh.Create(baseSize,.045f);boardMeshes.Add(baseMesh);
        plinth.GetComponent<MeshFilter>().sharedMesh=baseMesh;plinth.GetComponent<BoxCollider>().size=baseSize;
        var baseCut=new MaterialPropertyBlock();baseCut.SetVector("_SurfaceUV",new Vector4(.25f,.25f,0,0));
        plinth.GetComponent<Renderer>().SetPropertyBlock(baseCut);
        // The exported surround is a bolection frame: fascia, half-round bead,
        // cove, then a flat coordinate band at y=.012 (see create_assets.py).
        var surround=Instantiate(Resources.Load<GameObject>("Models/MarbleSurround"),transform);
        surround.transform.position=new Vector3(0,-.16f,0);
        foreach(var renderer in surround.GetComponentsInChildren<Renderer>()) renderer.sharedMaterial=frameMarble;
        BuildMetalwork();
        BuildTiles();
        BuildLabels();
        markerMesh=new Mesh {name="Tactical board markers"};markerMesh.MarkDynamic();boardMeshes.Add(markerMesh);
        // Layer 8 keeps flat board dressing out of the mirror and room probe.
        Combined("Board markers",markerMesh,markerMaterial,false).layer=8;
        UpdateCamera();
        roomReflection=new GameObject("Study reflection probe").AddComponent<ReflectionProbe>();
        roomReflection.transform.SetParent(transform); roomReflection.transform.position=new Vector3(0,1,0);
        roomReflection.mode=ReflectionProbeMode.Realtime;
        roomReflection.refreshMode=ReflectionProbeRefreshMode.ViaScripting;
        roomReflection.timeSlicingMode=ReflectionProbeTimeSlicingMode.AllFacesAtOnce;
        roomReflection.size=new Vector3(50,30,50); roomReflection.resolution=128;
        // The static room capture must never retain the opening piece positions.
        // The separate live planar reflection still includes MovingPieceLayer.
        roomReflection.boxProjection=true; roomReflection.cullingMask=~((1<<8)|(1<<MovingPieceLayer));
        contrastLight=Metal("Comfort ivory",new Color(.9f,.9f,.9f),0,.18f);
        contrastDark=Metal("Comfort charcoal",new Color(.012f,.012f,.012f),0,.18f);
    }
    void BuildTiles()
    {
        // The board never deforms. Preserve every bevel and stone cut, but send
        // the light and dark squares as two meshes in every lighting/shadow pass.
        var model=Instantiate(Resources.Load<GameObject>("Models/BoardTile"),transform);
        model.transform.localPosition=Vector3.zero;
        var groups=new[]{new List<CombineInstance>(),new List<CombineInstance>()};
        var copies=new List<Mesh>();
        foreach(var filter in model.GetComponentsInChildren<MeshFilter>()) {
            // Include the FBX root's unit conversion and authored orientation.
            var local=transform.worldToLocalMatrix*filter.transform.localToWorldMatrix;
            for(int r=0;r<8;r++) for(int c=0;c<8;c++) {
                var copy=Instantiate(filter.sharedMesh);copies.Add(copy);var uv=copy.uv;
                for(int i=0;i<uv.Length;i++) uv[i]=uv[i]*.35f+new Vector2(c*.13f,r*.17f);
                copy.uv=uv;
                for(int sub=0;sub<copy.subMeshCount;sub++) groups[(r+c)%2].Add(new CombineInstance {mesh=copy,subMeshIndex=sub,transform=Matrix4x4.Translate(Square(r,c,.11f))*local});
            }
        }
        for(int i=0;i<2;i++) {
            var mesh=new Mesh {name=i==0?"Ivory board squares":"Obsidian board squares"};
            int vertices=0;foreach(var part in groups[i]) vertices+=part.mesh.vertexCount;
            if(vertices>65535) mesh.indexFormat=IndexFormat.UInt32;
            mesh.CombineMeshes(groups[i].ToArray());boardMeshes.Add(mesh);
            var obj=new GameObject(mesh.name);obj.transform.SetParent(transform,false);obj.layer=8;
            obj.AddComponent<MeshFilter>().sharedMesh=mesh;
            var renderer=obj.AddComponent<MeshRenderer>();renderer.sharedMaterial=i==0?boardWhite:boardBlack;
            (i==0?lightTiles:darkTiles).Add(renderer);
        }
        model.SetActive(false);Destroy(model);foreach(var mesh in copies) Destroy(mesh);
    }
    void BuildMetalwork()
    {
        // Brass course under the frame, the underlay that shows as fine lines
        // between the squares, two inlaid fillets framing the coordinate band
        // and four forged corner studs: one mesh, one renderer.
        var parts=new Parts();
        parts.Box(new Vector3(0,-.23f,0),new Vector3(9.75f,.065f,9.75f));
        parts.Box(new Vector3(0,.015f,0),new Vector3(8.16f,.06f,8.16f));
        foreach(float d in new[]{4.13f,4.50f}) foreach(float side in new[]{-1f,1f}) {
            parts.Box(new Vector3(side*d,.009f,0),new Vector3(.024f,.018f,2*d+.024f));
            parts.Box(new Vector3(0,.009f,side*d),new Vector3(2*d-.024f,.018f,.024f));
        }
        foreach(float x in new[]{-4.315f,4.315f}) foreach(float z in new[]{-4.315f,4.315f})
            parts.Stud(new Vector3(x,.012f,z),.095f,.055f);
        var mesh=new Mesh {name="Board brass metalwork"};parts.Apply(mesh);boardMeshes.Add(mesh);
        Combined("Board brass metalwork",mesh,trim,true);
    }
    void BuildLabels()
    {
        // All coordinates share one mesh built from the font atlas. Files and
        // ranks follow the viewer's seat, and the far files face the far seat.
        if(engravingMaterial==null) {
            var probe=new GameObject("Engraving font probe").AddComponent<TextMesh>();
            engravingFont=probe.font;Destroy(probe.gameObject);
            engravingMaterial=new Material(Resources.Load<Shader>("BoardEngraving"));
            labelMesh=new Mesh {name="Engraved coordinates"};boardMeshes.Add(labelMesh);
            Combined("Engraved coordinates",labelMesh,engravingMaterial,false).layer=8;
            Font.textureRebuilt+=RefreshEngravingAtlas;
        }
        if(engravingFont==null) return;
        engravingFont.RequestCharactersInTexture(LabelGlyphs,LabelFontSize,FontStyle.Normal);
        engravingMaterial.mainTexture=engravingFont.material.mainTexture;
        labelParts.Clear();
        bool flipped=current!=null && current.viewerSlot=="player_two";
        bool complete=true;
        for(int i=0;i<8;i++) {
            int logical=flipped?7-i:i;
            char file=(char)('A'+logical),rank=(char)('0'+(8-logical));
            complete&=Glyph(file,new Vector3(i-3.5f,.016f,-4.315f),false);
            complete&=Glyph(file,new Vector3(i-3.5f,.016f,4.315f),true);
            complete&=Glyph(rank,new Vector3(-4.315f,.016f,3.5f-i),false);
            complete&=Glyph(rank,new Vector3(4.315f,.016f,3.5f-i),false);
        }
        labelParts.Apply(labelMesh,true);
        // A glyph can be missing for one frame while the atlas regenerates.
        if(complete) labelRetries=0;
        else if(labelRetries++<8) labelsDirty=true;
    }
    bool Glyph(char letter,Vector3 center,bool turned)
    {
        if(!engravingFont.GetCharacterInfo(letter,out var info,LabelFontSize,FontStyle.Normal)) return false;
        float width=Mathf.Max(1,info.maxX-info.minX),height=Mathf.Max(1,info.maxY-info.minY);
        float scale=turned?-LabelScale:LabelScale;
        // Atlas glyphs may be stored rotated; derive both axes from the corners.
        Vector2 ex=(info.uvBottomRight-info.uvBottomLeft)/width,ey=(info.uvTopLeft-info.uvBottomLeft)/height;
        // The shadowed wall of each cut falls away from the key light, which
        // arrives from the near right for either seat.
        Vector2 cut=(ex-ey)*(turned?-1.25f:1.25f);
        const float pad=1;
        int first=labelParts.vertices.Count;
        for(int corner=0;corner<4;corner++) {
            float x=corner==0||corner==3?-pad:width+pad,y=corner<2?-pad:height+pad;
            var position=center+new Vector3((x-width*.5f)*scale,0,(y-height*.5f)*scale);
            var uv=info.uvBottomLeft+ex*x+ey*y;
            labelParts.Vertex(position,Vector3.up,Color.white,uv,uv+cut);
        }
        labelParts.indices.Add(first);labelParts.indices.Add(first+2);labelParts.indices.Add(first+1);
        labelParts.indices.Add(first);labelParts.indices.Add(first+3);labelParts.indices.Add(first+2);
        return true;
    }
    void RefreshEngravingAtlas(Font font) {if(font==engravingFont && engravingMaterial!=null) labelsDirty=true;}
    void ApplyViewLighting()
    {
        // The overhead tactical view has no grazing highlights or reflections
        // to separate the stones, so the room's sky bounce is lifted there.
        RenderSettings.ambientSkyColor=new Color(.17f,.15f,.13f)*(tactical?1.8f:1);
    }
    Vector3 Square(int row,int col,float y=.173f) {
        if(current!=null && current.viewerSlot=="player_two") {row=7-row;col=7-col;}
        return new Vector3(col-3.5f,y,3.5f-row);
    }
    public void ReceiveSnapshot(string json)
    {
        if(!ready) return;
        var next=JsonUtility.FromJson<Snapshot>(json);
        if(next==null || next.version!=1 || next.pieces==null || next.pieces.Length>24) return;
        view.GetComponent<StudyColorGrade>().SetHighContrast(next.highContrast);
        if(pieceContrast!=next.highContrast) ApplyPieceContrast(next.highContrast);
        bool flip=current==null || current.viewerSlot!=next.viewerSlot;
        // A played move always raises the ply. Different pieces at the same or
        // an earlier ply are therefore a correction of the table (a refused
        // optimistic move, a reset), never something to perform. The same
        // pieces at any ply change nothing, so an accepted prediction keeps
        // its running cinematic and routine snapshots only pay this compare.
        bool correction=current!=null && current.plyKnown && next.plyKnown && next.ply<=current.ply && PositionDiffers(next);
        // A multi-jump king can finish on its starting square. Detect a new
        // capture through removed victims, not just final coordinates or the
        // revision (selection/preferences also create revisions).
        bool newCapture=false;
        if(!correction && next.lastMove!=null && next.lastMove.captures!=null)
            foreach(var victim in tokens.Values) {
                bool retained=Array.Exists(next.pieces,p=>p.id==victim.piece.id);
                if(!retained) {newCapture=true;break;}
            }
        bool newRevision=current==null || current.revision!=next.revision;
        current=next;
        GetComponent<MedievalStudyEffects>()?.Configure(next.reducedMotion,presentationPaused);
        if(flip) { StopCameraGestureMotion();cameraAngle=12; UpdateCamera(); BuildLabels(); }
        else if(next.reducedMotion && cameraGestureMotion!=null) { StopCameraGestureMotion();UpdateCamera(); }
        foreach(var t in lightTiles) t.sharedMaterial=next.highContrast?contrastLight:next.boardSkin=="cinematic"?boardWhite:slateStone;
        foreach(var t in darkTiles) t.sharedMaterial=next.highContrast?contrastDark:next.boardSkin=="cinematic"?boardBlack:blackStone;
        var ids=new HashSet<string>();
        if(correction) RestoreTable(next,ids);
        else foreach(var piece in next.pieces)
        {
            ids.Add(piece.id);
            if(!tokens.TryGetValue(piece.id,out var token))
            {
                token=new Token {root=new GameObject(piece.id),piece=piece}; token.root.transform.SetParent(transform);
                token.root.transform.position=Square(piece.row,piece.col); CreateTokenModel(token,piece); tokens.Add(piece.id,token);
            }
            else
            {
                bool changed=token.piece.row!=piece.row || token.piece.col!=piece.col ||
                    (newCapture && next.lastMove!=null && next.lastMove.pieceId==piece.id);
                bool crowned=piece.king && !token.piece.king;
                // A reused board can acquire a new seat without any logical move.
                // Reorient its existing meshes together with picking/highlights.
                if(flip)
                {
                    StopTokenMotion(token);SettleCrown(token,piece);
                    token.root.transform.position=Square(piece.row,piece.col);
                    token.root.transform.localRotation=Quaternion.identity;
                }
                else if(changed)
                {
                    StopTokenMotion(token);SettleCrown(token,piece);
                    if(next.reducedMotion) {token.root.transform.position=Square(piece.row,piece.col);Sound(crowned?"crown":"place");}
                    else token.motion=StartCoroutine(MoveToken(token,next.lastMove,piece,crowned));
                }
                if(piece.king!=token.piece.king && (flip || !changed || next.reducedMotion)) CreateTokenModel(token,piece);
                token.piece=piece;
            }
        }
        // Only a played move removes pieces; a correction has already cleared its own.
        if(tokens.Count>ids.Count) foreach(var id in new List<string>(tokens.Keys)) if(!ids.Contains(id))
        {
            var token=tokens[id]; tokens.Remove(id); StopTokenMotion(token);
            if(next.reducedMotion) Destroy(token.root); else BeginCapture(token.root,CaptureDelay(next.lastMove,token.piece));
        }
        RefreshHighlights();
        if(newRevision) Emit(new BoardEvent {type="rendered",revision=next.revision});
        SendProjection();
        // Placed, removed, re-skinned or re-seated pieces are mirrored on the very next frame.
        boardMirror.Invalidate();
        if(!reflectionCaptured) { reflectionCaptured=true; roomReflection.RenderProbe(); }
        if(!introPlayed) {introPlayed=true;if(!next.reducedMotion) cameraMotion=StartCoroutine(SeatedReveal());else CinematicState(false,"ready");}
    }
    // Compares against what each token was last told to be, not where an
    // animation currently has it. No allocation: this runs on every snapshot
    // whose ply did not rise, including selection and preference updates.
    bool PositionDiffers(Snapshot next)
    {
        if(next.pieces.Length!=tokens.Count) return true;
        foreach(var piece in next.pieces) {
            if(!tokens.TryGetValue(piece.id,out var token)) return true;
            var held=token.piece;
            if(held.row!=piece.row || held.col!=piece.col || held.king!=piece.king || held.owner!=piece.owner) return true;
        }
        return false;
    }
    // The authoritative table, placed. Every running move, capture, crowning
    // and ripple belonged to a position that no longer exists: they end here
    // without a sound, so the next frame shows each piece and crown once and
    // input is open again. Taps refused before this are not replayed.
    void RestoreTable(Snapshot next,HashSet<string> ids)
    {
        CancelEffects(captureGhosts);CancelEffects(ripples);
        foreach(var piece in next.pieces)
        {
            ids.Add(piece.id);
            if(!tokens.TryGetValue(piece.id,out var token))
            {
                token=new Token {root=new GameObject(piece.id),piece=piece}; token.root.transform.SetParent(transform);
                CreateTokenModel(token,piece); tokens.Add(piece.id,token);
            }
            else
            {
                // A crowning caught mid-descent leaves its tier in the air.
                bool rebuild=token.revealing || token.piece.king!=piece.king || token.piece.owner!=piece.owner;
                StopTokenMotion(token);token.revealing=false;
                if(rebuild) CreateTokenModel(token,piece);
                token.piece=piece;
            }
            var root=token.root.transform;
            root.position=Square(piece.row,piece.col);root.localRotation=Quaternion.identity;root.localScale=Vector3.one;
        }
        if(tokens.Count>ids.Count) foreach(var id in new List<string>(tokens.Keys)) if(!ids.Contains(id))
        {
            var token=tokens[id]; tokens.Remove(id); StopTokenMotion(token); Destroy(token.root);
        }
    }
    // An interrupted crowning never reaches its own tidy-up.
    void SettleCrown(Token token,Piece piece)
    {
        if(!token.revealing) return;
        token.revealing=false;CreateTokenModel(token,piece);
    }
    void CreateTokenModel(Token token, Piece piece)
    {
        foreach(Transform child in token.root.transform) Destroy(child.gameObject);
        string key=piece.king?"CrownToken":"WarToken";
        if(!tokenMeshes.TryGetValue(key,out var meshes))
        {
            var model=Instantiate(Resources.Load<GameObject>("Models/"+key),transform);
            model.transform.localPosition=Vector3.zero;model.transform.localRotation=Quaternion.identity;
            var groups=new[]{new List<CombineInstance>(),new List<CombineInstance>(),new List<CombineInstance>(),new List<CombineInstance>()};
            foreach(var filter in model.GetComponentsInChildren<MeshFilter>())
            {
                string name=filter.name;
                bool metal=name.Contains("rim") || name.Contains("inlay") || name.Contains("Stud") || name.Contains("crest") || name.Contains("Crown");
                var parts=groups[(name.StartsWith("King")?2:0)+(metal?1:0)];
                for(int sub=0;sub<filter.sharedMesh.subMeshCount;sub++)
                    parts.Add(new CombineInstance {mesh=filter.sharedMesh,subMeshIndex=sub,transform=model.transform.worldToLocalMatrix*filter.transform.localToWorldMatrix});
            }
            // One mesh per tier: stone and its metal inlay share every lighting,
            // shadow and reflection draw. The solid stone cut never reads UVs,
            // so they mark the metal triangles (x=1) for the marble shader.
            // Vertices, normals and triangles are carried over untouched.
            meshes=new Mesh[2];
            for(int tier=0;tier<2;tier++) {
                var pair=new List<CombineInstance>();
                for(int metal=0;metal<2;metal++) {
                    var parts=groups[tier*2+metal];
                    if(parts.Count==0) continue;
                    var part=new Mesh();part.CombineMeshes(parts.ToArray());
                    var marks=new Vector2[part.vertexCount];
                    if(metal==1) for(int v=0;v<marks.Length;v++) marks[v]=Vector2.right;
                    part.uv=marks;
                    pair.Add(new CombineInstance {mesh=part,transform=Matrix4x4.identity});
                }
                meshes[tier]=new Mesh {name=key+" tier "+tier};
                if(pair.Count>0) meshes[tier].CombineMeshes(pair.ToArray());
                foreach(var part in pair) Destroy(part.mesh);
            }
            tokenMeshes.Add(key,meshes);model.SetActive(false);Destroy(model);
        }
        bool firstBounds=true;
        for(int i=0;i<2;i++) {
            if(meshes[i].vertexCount==0) continue;
            if(firstBounds) {token.pickBounds=meshes[i].bounds;firstBounds=false;}
            else token.pickBounds.Encapsulate(meshes[i].bounds);
            var child=new GameObject((i==1?"Crown ":"")+"Carved marble");child.transform.SetParent(token.root.transform,false);
            child.layer=MovingPieceLayer;
            child.AddComponent<MeshFilter>().sharedMesh=meshes[i];
            var renderer=child.AddComponent<MeshRenderer>();renderer.sharedMaterial=piece.owner=="player_one"?whiteMarble:blackMarble;
            // Stable mineral cuts survive movement and promotion without extra materials.
            uint cut=2166136261;
            foreach(char letter in piece.id) cut=unchecked((cut^letter)*16777619);
            var detail=new MaterialPropertyBlock();
            detail.SetVector("_SurfaceUV",new Vector4(.9f,.9f,(cut&1023)/1024f,((cut>>10)&1023)/1024f));
            renderer.SetPropertyBlock(detail);
        }
        token.pickBounds.Encapsulate(PieceCarvings.Attach(token.root.transform, piece.king, piece.owner=="player_one"));
    }
    void OnDestroy() {Font.textureRebuilt-=RefreshEngravingAtlas;Destroy(engravingMaterial);Destroy(markerMaterial);foreach(var meshes in tokenMeshes.Values) foreach(var mesh in meshes) Destroy(mesh);foreach(var mesh in boardMeshes) Destroy(mesh);PieceCarvings.Dispose();}
    void FinishTokenMotion(Token token)
    {
        token.motion=null;
        if(!token.moving) return;
        token.moving=false;movingCount=Mathf.Max(0,movingCount-1);
        CinematicState(movingCount>0,"ready");
    }
    void StopTokenMotion(Token token)
    {
        if(token.motion!=null) StopCoroutine(token.motion);
        // Unity does not guarantee iterator finally runs on StopCoroutine.
        // Explicit, idempotent cleanup prevents a seat change locking input.
        FinishTokenMotion(token);
    }
    IEnumerator MoveToken(Token token, Move move, Piece piece, bool crowned)
    {
        token.moving=true;movingCount++;CinematicState(true,"move");
        var path=move!=null && move.pieceId==piece.id && move.path!=null?move.path:new[]{new Position {row=piece.row,col=piece.col}};
        int start=path.Length>1?1:0;
        try {
            for(int i=start;i<path.Length;i++) {
                if(presentationPaused) yield return WaitForPresentation();
                var from=token.root.transform.position;var to=Square(path[i].row,path[i].col);
                bool capture=Mathf.Abs(to.x-from.x)>1.1f;float duration=capture?.58f:.46f;
                if(!capture) Sound("slide");
                for(float t=0;t<1;t+=PresentationDelta/duration) {
                    if(presentationPaused) {yield return null;continue;}
                    if(token.root==null) yield break;if(current.reducedMotion) break;
                    float ease=t*t*(3-2*t);var position=Vector3.Lerp(from,to,ease);
                    position.y+=Mathf.Sin(t*Mathf.PI)*(capture?.78f:.055f);
                    token.root.transform.position=position;
                    token.root.transform.localRotation=Quaternion.Euler(capture?Mathf.Sin(t*Mathf.PI)*-9:0,Mathf.Sin(t*Mathf.PI)*(capture?12:3),0);
                    yield return null;
                }
                token.root.transform.position=to;token.root.transform.localRotation=Quaternion.identity;
                Sound("place");
                if(capture && !current.reducedMotion) BeginRipple(to,.65f,MarkerGold);
            }
            if(crowned) {
                if(current.reducedMotion) CreateTokenModel(token,piece);
                else {
                    // Stepped by this coroutine so stopping the move also stops the crowning.
                    var reveal=CrownReveal(token,piece);
                    while(reveal.MoveNext()) yield return reveal.Current;
                }
            }
            // The final victim's flight can outlast the mover's landing.
            while(capturingCount>0) yield return null;
        } finally {
            FinishTokenMotion(token);
        }
    }
    // Tactical vocabulary. Every meaning has its own shape as well as a hue,
    // so it survives greyscale, high contrast and a 30-pixel square:
    //   selected piece ........ bold breathing ring around the foot
    //   legal landing ......... solid dot inside a fine ring
    //   capture landing ....... solid diamond inside a diamond outline (ember)
    //   reachable, unselected . small quiet dot
    //   hint / obligation ..... heavy corner brackets
    //   previous move ......... thin square outline (blue)
    //   captured square ....... cross (red)
    // Each shape is drawn twice: a dark keyline first, then the bright inlay.
    void RefreshHighlights()
    {
        markerParts.Clear();
        if(current!=null) { DrawMarkers(true);DrawMarkers(false); }
        markerParts.Apply(markerMesh);
    }
    void DrawMarkers(bool keyline)
    {
        bool strong=current.highContrast;
        float grow=keyline?(strong?.032f:.017f):0,weight=strong?1.5f:1;
        Color ink=new Color(0,0,0,strong?.96f:.62f);
        Color gold=keyline?ink:strong?new Color(1,.92f,.25f,1):MarkerGold;
        Color ember=keyline?ink:strong?new Color(1,.5f,.22f,1):MarkerEmber;
        Color blue=keyline?ink:strong?new Color(.45f,.9f,1,1):new Color(.34f,.66f,1,.92f);
        Color red=keyline?ink:strong?new Color(1,.3f,.3f,1):new Color(.95f,.2f,.16f,.95f);
        const float corner=Mathf.PI/4;
        if(current.lastPath!=null) foreach(var p in current.lastPath) {
            // Square outline: a four-sided band whose corners sit on the diagonals.
            float line=.022f*weight;
            markerParts.Band(Square(p.row,p.col,MarkerY),(.455f-line-grow)*1.41421f,(.455f+grow)*1.41421f,4,corner,blue,0);
        }
        if(current.lastCaptures!=null) foreach(var p in current.lastCaptures) {
            var c=Square(p.row,p.col,MarkerY);float reach=.23f+grow,width=.05f*weight+grow*2;
            markerParts.Bar(c+new Vector3(-reach,0,-reach),c+new Vector3(reach,0,reach),width,red,0);
            markerParts.Bar(c+new Vector3(-reach,0,reach),c+new Vector3(reach,0,-reach),width,red,0);
        }
        if(current.helpers!=null) foreach(var p in current.helpers) {
            var c=Square(p.row,p.col,MarkerY);float edge=.455f,arm=.17f,width=.045f*weight+grow*2;
            foreach(float sx in new[]{-1f,1f}) foreach(float sz in new[]{-1f,1f}) {
                var tip=c+new Vector3(sx*edge,0,sz*edge);
                markerParts.Bar(tip+new Vector3(sx*(width*.5f+grow),0,0),tip-new Vector3(sx*(arm+grow),0,0),width,gold,.6f);
                markerParts.Bar(tip+new Vector3(0,0,sz*(width*.5f+grow)),tip-new Vector3(0,0,sz*(arm+grow)),width,gold,.6f);
            }
        }
        Token selected=null;
        if(current.selectedPieceId!=null) tokens.TryGetValue(current.selectedPieceId,out selected);
        if(current.showHints && current.destinations!=null) foreach(var p in current.destinations) {
            var c=Square(p.row,p.col,MarkerY);
            if(selected==null) {
                // Before a piece is chosen the board only whispers where play is.
                var quiet=gold;if(!keyline && !strong) quiet.a=.72f;
                markerParts.Band(c,0,.085f*weight+grow,20,0,quiet,0);
            } else if(((p.row-selected.piece.row)&1)==0) {
                // Every jump crosses two rows, so an even row distance is a capture.
                markerParts.Band(c,0,.17f+grow,4,0,ember,1);
                markerParts.Band(c,.30f-grow,.30f+.042f*weight+grow,4,0,ember,1);
            } else {
                markerParts.Band(c,0,.125f+grow,24,0,gold,1);
                markerParts.Band(c,.235f-grow,.235f+.032f*weight+grow,32,0,gold,1);
            }
        }
        if(selected!=null)
            markerParts.Band(Square(selected.piece.row,selected.piece.col,MarkerY),.405f-grow,.405f+.062f*weight+grow,40,0,gold,1);
    }
    public void SetCamera(string command)
    {
        if(cameraMotion!=null) {StopCoroutine(cameraMotion);cameraMotion=null;CinematicState(false,"ready");}
        if(command=="left") {cameraAngle-=25;BeginCameraGestureMotion();}
        else if(command=="right") {cameraAngle+=25;BeginCameraGestureMotion();}
        else {
            StopCameraGestureMotion();
            if(command=="tactical") tactical=!tactical;
            else { cameraAngle=12; cameraPitch=27.144f;cameraZoom=1;tactical=false; }
            ApplyViewLighting();UpdateCamera(); SendProjection();
        }
    }
    [Serializable] class CameraGestureDelta { public float turn;public float tilt;public float zoomRatio=1; }
    public void MoveCamera(string json)
    {
        if(presentationPaused || cameraMotion!=null || movingCount>0 || capturingCount>0) return;
        var delta=JsonUtility.FromJson<CameraGestureDelta>(json);if(delta==null)return;
        cameraAngle=Mathf.Repeat(cameraAngle+Mathf.Clamp(delta.turn,-.25f,.25f)*90,360);
        cameraPitch=Mathf.Clamp(cameraPitch+Mathf.Clamp(delta.tilt,-.3f,.3f)*Mathf.Rad2Deg,20,65);
        cameraZoom=Mathf.Clamp(cameraZoom*Mathf.Clamp(delta.zoomRatio,.75f,1.25f),.75f,1.18f);
        tactical=false;ApplyViewLighting();BeginCameraGestureMotion();
    }
    public void SetPaused(string value) { presentationPaused=value=="true";boardMirror?.Invalidate();if(presentationPaused) pressed=false;Application.targetFrameRate=presentationPaused?5:60;GetComponent<MedievalStudyEffects>()?.Configure(current?.reducedMotion??false,presentationPaused); }
    // Landscape touch phones have little height: a 43-degree lens aimed below
    // the board left its far rank about 10px deep with a quarter of the screen
    // empty beneath it. Their seat sits a little closer and about 8 degrees
    // steeper, and looks at the playing surface instead of the table under it,
    // which lowers the board in the frame without tipping the study's window
    // wall out of the top. The page reports how phone-like its viewport is
    // (0..1); zero, or no report at all, is exactly the desktop seat.
    const float TouchSeatPitch=35.6f,TouchSeatReach=.953f,TouchSeatAimLift=.73f;
    float touchSeat;
    public void SetTouchSeat(string value)
    {
        float next;
        if(!float.TryParse(value,System.Globalization.NumberStyles.Float,System.Globalization.CultureInfo.InvariantCulture,out next) || float.IsNaN(next)) return;
        next=Mathf.Clamp01(next);
        if(next==touchSeat) return;
        touchSeat=next;
        if(view==null) return;
        // Same policy as a resize: a running reveal or glide settles on the new seat itself.
        if(cameraMotion==null && cameraGestureMotion==null) UpdateCamera();
        SendProjection();
    }
    // Narrow touch windows keep the wider seat so the near corners stay in frame.
    float SeatAmount() { return touchSeat<=0 || tactical || view==null?0:touchSeat*Mathf.InverseLerp(1.45f,1.75f,view.aspect); }
    // The reveal rail ends looking at the desktop aim. Bend its last stretch
    // toward the phone aim so a seated phone never snaps on arrival.
    IEnumerator SeatedReveal()
    {
        var reveal=RoomReveal();
        while(reveal.MoveNext()) {
            // A paused rail does not rewrite the camera; never bend the same frame twice.
            if(cameraMotion!=null && !presentationPaused && SeatAmount()>0) {
                CameraPose(out var seatPosition,out var seatRotation);
                float t=Mathf.Clamp01(1-Vector3.Distance(view.transform.position,seatPosition)/5);
                if(t>0) {
                    var desk=Quaternion.LookRotation(new Vector3(0,-.65f,0)-seatPosition);
                    view.transform.rotation*=Quaternion.Slerp(Quaternion.identity,Quaternion.Inverse(desk)*seatRotation,t*t*(3-2*t));
                }
            }
            yield return reveal.Current;
        }
    }
    void CameraPose(out Vector3 position,out Quaternion rotation)
    {
        float a=cameraAngle*Mathf.Deg2Rad;
        float distance=(view.aspect>1.3f?11.8f:13.8f)*Mathf.Max(1,1/Mathf.Max(.8f,view.aspect));
        float seat=SeatAmount(),pitchDegrees=cameraPitch,aimHeight=-.65f;
        if(seat>0) {
            distance*=Mathf.Lerp(1,TouchSeatReach,seat);
            // Compress the tilt range toward its 65-degree top instead of offsetting
            // it, so the steepest views and the ceiling limit are unchanged.
            pitchDegrees=65-(65-cameraPitch)*Mathf.Lerp(1,(65-TouchSeatPitch)/(65-27.144f),seat);
            // The raised aim fades out as the user zooms in or tilts up, where it
            // would push the near corners off the bottom edge.
            aimHeight+=TouchSeatAimLift*seat*Mathf.InverseLerp(.75f,1,cameraZoom)*Mathf.InverseLerp(65,TouchSeatPitch,pitchDegrees);
        }
        // The room ceiling is at 12.2; keep the overhead lens inside the study.
        float pitch=pitchDegrees*Mathf.Deg2Rad;
        // Follow an arc around the board. Clamping only Y froze the real viewing
        // angle at 42 degrees while the requested pitch kept accumulating.
        float arm=distance/Mathf.Cos(27.144f*Mathf.Deg2Rad);
        arm=Mathf.Min(arm,10.45f/Mathf.Sin(pitch),15.4f/Mathf.Cos(pitch));
        float radius=arm*Mathf.Cos(pitch),height=-.65f+arm*Mathf.Sin(pitch);
        // Optical zoom stays responsive even when the orbit meets the ceiling.
        // It also avoids pushing the lens through nearby room furnishings.
        position=new Vector3(Mathf.Sin(a)*(tactical?.01f:radius),tactical?10:height,-Mathf.Cos(a)*(tactical?.01f:radius));
        rotation=Quaternion.LookRotation(new Vector3(0,aimHeight,0)-position);
    }
    void UpdateCamera()
    {
        if(view==null) return;
        CameraPose(out var position,out var rotation);
        view.orthographic=tactical;
        view.fieldOfView=43*cameraZoom;
        view.transform.SetPositionAndRotation(position,rotation);
        view.orthographicSize=Mathf.Max(5.35f,5.5f/Mathf.Max(.65f,view.aspect));
    }
    int previousWidth,previousHeight;
    public void ReceivePointer(string json)
    {
        if(presentationPaused || current==null || current.disabled || view==null || cameraMotion!=null || movingCount>0) return;
        var point=JsonUtility.FromJson<Pointer>(json);
        if(point==null || point.x<0 || point.x>1 || point.y<0 || point.y>1) return;
        SelectRay(view.ViewportPointToRay(new Vector3(point.x,point.y,0)));
    }
    void SelectRay(Ray ray)
    {
        var square=PickSquare(ray);
        if(square!=null) Emit(new BoardEvent {type="square",revision=current.revision,row=square.row,col=square.col});
    }
    Position PickSquare(Ray ray)
    {
        // A raised piece's visible top projects behind its base on the board.
        // Resolve the nearest actual token bounds before intersecting empty tiles.
        Token hit=null;float nearest=float.PositiveInfinity;
        foreach(var token in tokens.Values) {
            var root=token.root.transform;
            var localRay=new Ray(root.InverseTransformPoint(ray.origin),root.InverseTransformDirection(ray.direction));
            float distance;
            if(!token.pickBounds.IntersectRay(localRay,out distance)) continue;
            float worldDistance=Vector3.Distance(ray.origin,root.TransformPoint(localRay.GetPoint(distance)));
            if(worldDistance<nearest) {nearest=worldDistance;hit=token;}
        }
        if(hit!=null) return new Position {row=hit.piece.row,col=hit.piece.col};
        var plane=new Plane(Vector3.up,new Vector3(0,.18f,0));
        if(!plane.Raycast(ray,out float boardDistance)) return null;
        var p=ray.GetPoint(boardDistance);int col=Mathf.FloorToInt(p.x+4),row=Mathf.FloorToInt(4-p.z);
        if(current.viewerSlot=="player_two") {row=7-row;col=7-col;}
        return row>=0 && row<8 && col>=0 && col<8 ? new Position {row=row,col=col} : null;
    }
    void Update()
    {
        // A snapshot is received before its movement is visible. Acknowledge
        // presentation only once the room, pieces, victims and ripples settle.
        if(!presentationPaused && current!=null && cameraMotion==null && movingCount==0 && capturingCount==0 && rippleCount==0 && presentedRevision!=current.revision) {
            presentedRevision=current.revision;
            Emit(new BoardEvent {type="presented",revision=current.revision});
        }
        if(labelsDirty) {labelsDirty=false;BuildLabels();}
        if(Screen.width!=previousWidth || Screen.height!=previousHeight)
        { previousWidth=Screen.width; previousHeight=Screen.height;if(cameraMotion==null && cameraGestureMotion==null) UpdateCamera(); SendProjection(); }
        if(presentationPaused || current==null || current.disabled || cameraMotion!=null || movingCount>0) {pressed=false;return;}
#if !UNITY_WEBGL || UNITY_EDITOR
        if(Input.GetMouseButtonDown(0)) { pressPoint=Input.mousePosition; pressed=true; }
        if(pressed && Input.GetMouseButtonUp(0))
        {
            pressed=false;
            if(Vector2.Distance(pressPoint,Input.mousePosition)>14) return;
            SelectRay(view.ScreenPointToRay(Input.mousePosition));
        }
#endif
    }
    // Runs after this frame's coroutines. A slide, jump, capture, crowning or
    // ripple gets a fresh board mirror on every frame, and the frame in which
    // the last one ends is still counted, so a final pose is never left stale.
    // Camera poses need no flag: the mirror compares the view matrices itself.
    void LateUpdate()
    {
        if(boardMirror==null) return;
        bool busy=movingCount>0 || capturingCount>0 || rippleCount>0;
        boardMirror.sceneInMotion=busy || mirrorWasBusy;
        mirrorWasBusy=busy;
    }
    void SendProjection()
    {
        if(current==null || view==null) return;
        var squares=new Projection[64];
        for(int r=0;r<8;r++) for(int c=0;c<8;c++)
        { var p=view.WorldToViewportPoint(Square(r,c)); squares[r*8+c]=new Projection {row=r,col=c,x=p.x,y=1-p.y}; }
        Emit(new ProjectionEvent {revision=current.revision,squares=squares});
    }
    void Emit(object value)
    {
#if UNITY_WEBGL && !UNITY_EDITOR
        ShadowChatEvent(JsonUtility.ToJson(value));
#endif
    }
}
