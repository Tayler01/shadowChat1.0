using UnityEngine;
using UnityEngine.Rendering;
using System.Collections.Generic;

// A framed night view with shallow exterior depth and a bare oak: a leaning
// trunk, boughs that narrow through each fork, and a few blunt twigs. The
// tree is one static mesh built once in Awake.
// Rain on the outer glass is drawn by the same two materials from the shared,
// pause-aware study clock. Cloud and the wooded ridges come from one small
// baked texture (ArtSource/bake_storm_sky.py). No additional light, shadow
// map, render pass or per-frame script work is required.
public sealed class StudyWindow : MonoBehaviour
{
    Material glass;
    Material bark;
    Mesh branches;
    void Awake()
    {
        glass=new Material(Resources.Load<Shader>("StudyWindow"));
        glass.name="Moonlit hand-blown window glass";
        // The sky tiles both ways. Without it the shader shows open sky.
        var sky=Resources.Load<Texture2D>("Textures/StormSky");
        if(sky!=null) {sky.wrapMode=TextureWrapMode.Repeat;glass.SetTexture("_Sky",sky);}
        else Debug.LogWarning("StudyWindow: Textures/StormSky is missing; run ArtSource/bake_storm_sky.py");
        var pane=GameObject.CreatePrimitive(PrimitiveType.Quad);
        pane.name="Luminous study window";
        pane.transform.SetParent(transform,false);
        // FBX export mirrors the Blender study's horizontal coordinate.
        pane.transform.localPosition=new Vector3(3.9f,4.15f,14.72f);
        pane.transform.localScale=new Vector3(3.8f,10.3f,1);
        Destroy(pane.GetComponent<Collider>());
        var renderer=pane.GetComponent<Renderer>();
        renderer.sharedMaterial=glass;
        renderer.shadowCastingMode=ShadowCastingMode.Off;
        renderer.receiveShadows=false;
        CreateBranches();
    }
    void CreateBranches()
    {
        var vertices=new List<Vector3>();var indices=new List<int>();
        var limbs=new Vector3[Oak.Length][];var girths=new float[Oak.Length][];
        for(int limb=0;limb<Oak.Length;limb++) {
            var data=Oak[limb];int parent=(int)data[0],sides=(int)data[2],steps=(int)data[3];
            int given=(data.Length-5)/4,lead=parent<0?0:1;
            var points=new Vector3[given+lead];var girth=new float[given+lead];
            if(parent>=0) {
                // The root ring sits on the parent's centre line and is kept
                // inside the parent's polygon, so the open end is buried in
                // wood and the shoulder closes from every side.
                points[0]=BranchPoint(limbs[parent],data[1]);
                girth[0]=Mathf.Min(data[4],Girth(girths[parent],data[1])*Mathf.Cos(Mathf.PI/Oak[parent][2])*.94f);
            }
            for(int i=0;i<given;i++) {
                int o=5+i*4;points[i+lead]=new Vector3(data[o],data[o+1],data[o+2]);girth[i+lead]=data[o+3];
            }
            limbs[limb]=points;girths[limb]=girth;
            int spans=points.Length-1,rings=spans*steps+1,first=vertices.Count;
            var axis=Vector3.up;
            for(int ring=0;ring<rings;ring++) {
                float progress=ring/(float)steps;
                var centre=BranchPoint(points,progress);
                axis=(BranchPoint(points,Mathf.Min(progress+.05f,spans))-BranchPoint(points,Mathf.Max(progress-.05f,0))).normalized;
                var u=Vector3.Cross(axis,Vector3.forward).normalized;var v=Vector3.Cross(axis,u);
                float radius=Girth(girth,progress);
                for(int side=0;side<sides;side++) {
                    float angle=side*2*Mathf.PI/sides;
                    vertices.Add(centre+(u*Mathf.Cos(angle)+v*Mathf.Sin(angle))*radius);
                }
                if(ring==rings-1) break;
                for(int side=0;side<sides;side++) {
                    int a=first+ring*sides+side,b=first+ring*sides+(side+1)%sides;
                    indices.Add(a);indices.Add(b);indices.Add(a+sides);indices.Add(b);indices.Add(b+sides);indices.Add(a+sides);
                }
            }
            // A blunt bud closes the tip: one vertex just past the last ring.
            int last=first+(rings-1)*sides,bud=vertices.Count;
            vertices.Add(points[spans]+axis*girth[spans]*1.5f);
            for(int side=0;side<sides;side++) {indices.Add(last+side);indices.Add(last+(side+1)%sides);indices.Add(bud);}
        }
        branches=new Mesh {name="Exterior bare oak branches"};branches.SetVertices(vertices);branches.SetTriangles(indices,0);branches.RecalculateBounds();
        var tree=new GameObject("Bare branches beyond the window");tree.transform.SetParent(transform,false);tree.AddComponent<MeshFilter>().sharedMesh=branches;
        bark=new Material(glass);bark.name="Distant oak silhouette";bark.SetFloat("_Branch",1);
        var renderer=tree.AddComponent<MeshRenderer>();renderer.sharedMaterial=bark;renderer.shadowCastingMode=ShadowCastingMode.Off;renderer.receiveShadows=false;
    }
    // The oak, one limb per row: parent row, position along the parent in its
    // control spans, sides, rings per span, collar radius, then x,y,z,radius
    // for each further control point. A child starts where its parent's
    // curve passes, so every fork is joined in depth as well as on screen.
    // Radii are set by hand: each limb steps down after it gives off a
    // bough. Rings are shared along a limb and only the tip is closed.
    // 31 limbs, 1762 vertices, 3323 triangles.
    static readonly float[][] Oak={
        // 0 trunk and leader, leaning in from the lower left
        new[]{-1,0,8,4,0, 2.22f,-1.9f,14.44f,.135f, 2.66f,.3f,14.43f,.126f, 2.86f,1.75f,14.42f,.116f, 2.98f,3.15f,14.45f,.100f, 2.80f,4.55f,14.48f,.080f, 2.96f,5.9f,14.50f,.066f, 3.22f,7,14.52f,.054f, 3.10f,8.3f,14.55f,.036f, 3.20f,9.35f,14.58f,.018f},
        // 1 low bough, nearest the glass: out, sagging, then lifting, above the ridge line
        new[]{0,2,6,4,.080f, 3.40f,2.38f,14.38f,.062f, 3.98f,2.68f,14.35f,.052f, 4.56f,2.60f,14.33f,.042f, 5.02f,2.98f,14.32f,.030f, 5.50f,3.14f,14.31f,.019f, 5.92f,3.52f,14.31f,.010f},
        // 2 main bough, passing well under the moon and elbowing up to the right
        new[]{0,3,6,4,.074f, 3.50f,3.62f,14.47f,.060f, 4.02f,4.42f,14.50f,.052f, 4.62f,4.78f,14.53f,.040f, 5.02f,5.50f,14.55f,.032f, 5.52f,5.95f,14.57f,.022f, 5.86f,6.75f,14.58f,.012f},
        // 3 left bough, mostly behind the casing until the view turns
        new[]{0,4,5,4,.048f, 2.46f,5.20f,14.52f,.038f, 2.30f,6.00f,14.55f,.030f, 1.98f,6.60f,14.57f,.021f, 1.90f,7.35f,14.59f,.011f},
        // 4 short branch reaching toward the glass
        new[]{0,5,5,4,.026f, 3.30f,6.12f,14.45f,.020f, 3.52f,6.50f,14.40f,.014f, 3.74f,6.70f,14.37f,.008f},
        // 5 upper bough
        new[]{0,6,5,4,.042f, 3.62f,7.42f,14.54f,.032f, 4.00f,8.00f,14.56f,.026f, 4.48f,8.16f,14.58f,.020f, 4.76f,8.70f,14.60f,.014f, 5.18f,9.00f,14.62f,.008f},
        // 6 riser off the main bough, grazing the moon's left edge
        new[]{2,2,5,4,.040f, 3.98f,5.05f,14.53f,.031f, 4.16f,5.62f,14.56f,.026f, 4.06f,6.30f,14.58f,.021f, 4.20f,6.95f,14.60f,.015f, 4.10f,7.42f,14.62f,.009f},
        // 7 outward branch off the main bough, coming forward
        new[]{2,3,5,4,.022f, 5.02f,4.72f,14.49f,.019f, 5.36f,4.98f,14.44f,.014f, 5.74f,4.92f,14.40f,.008f},
        // 8 riser at the elbow, going back, clear of the moon
        new[]{2,4,5,4,.022f, 4.96f,6.02f,14.58f,.018f, 5.12f,6.50f,14.62f,.013f, 5.10f,7.12f,14.65f,.008f},
        // 9 riser off the low bough
        new[]{1,2,5,4,.026f, 4.10f,3.18f,14.34f,.021f, 4.34f,3.58f,14.33f,.015f, 4.36f,4.02f,14.33f,.009f},
        // 10-30 twigs: few, alternate, more toward the limb ends
        new[]{0,7,4,3,.016f, 2.86f,8.62f,14.57f,.012f, 2.78f,9.02f,14.58f,.008f},
        new[]{1,4,4,3,.016f, 5.14f,3.42f,14.33f,.012f, 5.34f,3.72f,14.34f,.008f},
        new[]{1,5,4,3,.013f, 5.62f,3.44f,14.32f,.010f, 5.86f,3.56f,14.33f,.008f},
        new[]{2,1,4,3,.015f, 3.52f,4.06f,14.49f,.012f, 3.68f,4.40f,14.50f,.008f},
        new[]{2,5,4,3,.013f, 5.50f,6.30f,14.58f,.010f, 5.62f,6.62f,14.59f,.008f},
        new[]{3,2,4,3,.016f, 2.52f,6.42f,14.54f,.013f, 2.58f,6.95f,14.53f,.010f, 2.74f,7.35f,14.52f,.008f},
        new[]{4,2,4,3,.012f, 3.48f,6.80f,14.39f,.009f, 3.56f,7.02f,14.38f,.007f},
        new[]{5,1,4,3,.015f, 3.52f,7.82f,14.55f,.011f, 3.56f,8.20f,14.56f,.008f},
        new[]{5,2,4,3,.014f, 4.06f,8.40f,14.57f,.010f, 4.22f,8.70f,14.58f,.008f},
        new[]{5,3,4,3,.013f, 4.74f,8.10f,14.59f,.010f, 4.98f,8.24f,14.60f,.008f},
        new[]{6,1,4,3,.014f, 3.74f,5.30f,14.54f,.011f, 3.66f,5.66f,14.55f,.008f},
        // 21 the one shoot that crosses the moon's lower right, with a spur (30)
        new[]{6,2,4,3,.015f, 4.36f,5.80f,14.57f,.013f, 4.52f,6.08f,14.58f,.010f, 4.74f,6.22f,14.59f,.008f},
        new[]{6,3,4,3,.013f, 4.30f,6.52f,14.59f,.010f, 4.44f,6.80f,14.60f,.008f},
        new[]{6,4,4,3,.011f, 4.42f,7.14f,14.61f,.009f, 4.52f,7.44f,14.62f,.007f},
        new[]{7,1,4,3,.012f, 5.20f,4.50f,14.47f,.010f, 5.46f,4.44f,14.46f,.008f},
        new[]{7,2,4,3,.011f, 5.44f,5.28f,14.43f,.009f, 5.60f,5.46f,14.42f,.007f},
        new[]{8,1,4,3,.012f, 5.20f,6.18f,14.59f,.010f, 5.34f,6.46f,14.60f,.008f},
        new[]{8,2,4,3,.010f, 4.92f,6.74f,14.63f,.009f, 4.84f,6.98f,14.64f,.007f},
        new[]{9,1,4,3,.013f, 3.92f,3.38f,14.34f,.010f, 3.84f,3.64f,14.35f,.008f},
        new[]{9,2,4,3,.011f, 4.58f,3.72f,14.33f,.009f, 4.74f,3.98f,14.34f,.007f},
        new[]{21,1,4,3,.009f, 4.52f,5.72f,14.575f,.008f, 4.64f,5.78f,14.58f,.007f}
    };
    // Radius along a limb, linear between the radii set at its control points.
    static float Girth(float[] girth,float progress)
    {
        int i=Mathf.Clamp(Mathf.FloorToInt(progress),0,girth.Length-2);
        return Mathf.Lerp(girth[i],girth[i+1],progress-i);
    }
    static Vector3 BranchPoint(Vector3[] points,float progress)
    {
        int i=Mathf.Min(points.Length-2,Mathf.FloorToInt(progress));float t=progress-i;
        var b=points[i];var c=points[i+1];var a=i>0?points[i-1]:2*b-c;var d=i+2<points.Length?points[i+2]:2*c-b;
        return .5f*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t*t*t);
    }
    void OnDestroy() {if(glass!=null) Destroy(glass);if(bark!=null)Destroy(bark);if(branches!=null)Destroy(branches);}
}
