using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

// A furnished far side of the table, assembled once into three shared-material
// meshes. The chair reuses the existing wood, leather and brass materials.
public sealed class StudyChair : MonoBehaviour
{
    readonly List<Mesh> owned=new List<Mesh>();

    sealed class Geometry
    {
        public readonly List<Vector3> vertices=new List<Vector3>();
        public readonly List<Vector2> uv=new List<Vector2>();
        public readonly List<Color> colors=new List<Color>();
        public readonly List<int> indices=new List<int>();

        public void Box(Vector3 position,Vector3 size,float bevel,Color tint,Quaternion rotation)
        {
            var shape=StoneBaseMesh.Create(size,bevel);
            int first=vertices.Count;
            foreach(var vertex in shape.vertices) {
                var p=position+rotation*vertex;
                vertices.Add(p);uv.Add(new Vector2(p.x*.32f+p.z*.17f,p.y*.38f+p.z*.24f));colors.Add(tint);
            }
            foreach(int index in shape.triangles)indices.Add(first+index);
            Object.Destroy(shape);
        }

        public void Turn(Vector3 position,Vector2[] profile,Color tint,Quaternion rotation,int sides=12)
        {
            int first=vertices.Count;
            for(int ring=0;ring<profile.Length;ring++)for(int side=0;side<=sides;side++) {
                float angle=side*Mathf.PI*2/sides;
                var p=new Vector3(Mathf.Cos(angle)*profile[ring].x,profile[ring].y,Mathf.Sin(angle)*profile[ring].x);
                vertices.Add(position+rotation*p);uv.Add(new Vector2(side/(float)sides,profile[ring].y*.6f));colors.Add(tint);
                if(ring<profile.Length-1&&side<sides) {
                    int a=first+ring*(sides+1)+side,b=a+sides+1;
                    indices.AddRange(new[]{a,b,a+1,a+1,b,b+1});
                }
            }
            for(int end=0;end<2;end++) {
                int ring=end*(profile.Length-1),cap=vertices.Count;
                vertices.Add(position+rotation*(Vector3.up*profile[ring].y));uv.Add(new Vector2(.5f,.5f));colors.Add(tint);
                for(int side=0;side<sides;side++) {
                    int a=first+ring*(sides+1)+side;
                    indices.AddRange(end==0?new[]{cap,a,a+1}:new[]{cap,a+1,a});
                }
            }
        }

        public void Reserve(int vertexCount,int indexCount)
        {
            vertices.Capacity=vertexCount;uv.Capacity=vertexCount;colors.Capacity=vertexCount;indices.Capacity=indexCount;
        }

        void Tri(int a,int b,int c) {indices.Add(a);indices.Add(b);indices.Add(c);}

        void Put(Vector3 point,Vector2 map,Color tint) {vertices.Add(point);uv.Add(map);colors.Add(tint);}

        // Seals two edge runs of different density with a single fan-marched
        // strip, so a coarse hidden face can close against a detailed one.
        void Bridge(int a,int aStep,int aCount,int b,int bStep,int bCount,bool flip)
        {
            int i=0,j=0;
            while(i<aCount||j<bCount) {
                int p=a+i*aStep,q=b+j*bStep;
                if(j>=bCount||(i<aCount&&(i+1)*bCount<=(j+1)*aCount)) {
                    if(flip)Tri(p,q,p+aStep);else Tri(p,p+aStep,q);
                    i++;
                } else {
                    if(flip)Tri(p,q,q+bStep);else Tri(p,q+bStep,q);
                    j++;
                }
            }
        }

        public void Back(Color tint)
        {
            // Grid lines follow the button lattice: every button is a vertex,
            // lines crowd towards each pocket and each quad is split along the
            // pleat that would cross it, so creases are edges, not sampled noise.
            const int left=-7,right=47,low=-5,high=30,stride=right-left+1,rows=high-low,columns=right-left;
            int first=vertices.Count;
            for(int ky=low;ky<=high;ky++) {
                float y=ky==low?2.5f:ky==high?5.35f:FirstY+Rise*Station(ky);
                for(int kx=left;kx<=right;kx++) {
                    float x=kx==left?-1.4f:kx==right?1.4f:FirstX+Pitch*Station(kx);
                    float tone;
                    var point=Hide(x,y,out tone);
                    Put(point,new Vector2((x+1.4f)/2.8f,(y-2.5f)/2.85f),tint*tone);
                    if(kx<right&&ky<high) {
                        int a=first+(ky-low)*stride+(kx-left),b=a+1,c=a+stride,d=c+1;
                        if(((kx&7)<4)==((ky&7)<4)) {Tri(a,c,d);Tri(a,d,b);}
                        else {Tri(a,c,b);Tri(b,c,d);}
                    }
                }
            }
            // The rear is a flat board against the wall side of the room: nine
            // stations hold the arched top, nothing else needs tessellation.
            int rear=vertices.Count;
            for(int row=0;row<2;row++)for(int column=0;column<=8;column++) {
                float u=column/8f,y=row==0?2.5f:5.35f;
                Put(new Vector3(-1.4f+2.8f*u,y+(row==0?0:.20f*Mathf.Sin(u*Mathf.PI)),1.04f+(y-2.5f)*.085f+.13f),new Vector2(u,row),tint);
                if(row==0&&column<8) {
                    int a=rear+column,b=a+1,c=a+9,d=c+1;
                    Tri(a,b,c);Tri(b,d,c);
                }
            }
            // Outward-facing edge bands share the border vertices, so the pad
            // rolls over into its sides and the panel stays sealed.
            Bridge(first,1,columns,rear,1,8,false);
            Bridge(first+rows*stride,1,columns,rear+9,1,8,true);
            Bridge(first,stride,rows,rear,9,1,true);
            Bridge(first+columns,stride,rows,rear+8,9,1,false);
        }

        // A loose stuffed cushion over the rigid seat frame: rolled rim, low
        // crown and a slight sat-in hollow, with no pleats scored into it.
        public void Seat(Color tint)
        {
            const int stride=SeatAcross+1,around=2*(SeatAcross+SeatDeep);
            int first=vertices.Count;
            for(int k=0;k<=SeatDeep;k++)for(int i=0;i<=SeatAcross;i++) {
                // Sine spacing gathers the rows where the rim turns over.
                float sx=Mathf.Sin((i/(float)SeatAcross-.5f)*Mathf.PI),sz=Mathf.Sin((k/(float)SeatDeep-.5f)*Mathf.PI);
                float x=1.425f*sx,z=SeatDepth(sx,sz),settled=z-.1f;
                float rim=Roll((1-Mathf.Abs(sx))*3.17f)*Roll((1-Mathf.Abs(sz))*2.48f);
                float y=2.27f+.14f*rim+.025f*(1-sx*sx)*(1-sz*sz)-.022f*Mathf.Exp(-(x*x*.9f+settled*settled*1.4f));
                var point=new Vector3(x,y,z);
                // The turned-over rim is where hands and sleeves rub the dye.
                Put(point,SolidMap(point),tint*(1f+.10f*(1-rim)));
                if(i<SeatAcross&&k<SeatDeep) {
                    int a=first+k*stride+i,b=a+1,c=a+stride,d=c+1;
                    Tri(a,c,b);Tri(b,c,d);
                }
            }
            int ring=vertices.Count;
            for(int r=0;r<around;r++) {
                var top=vertices[first+SeatRim(r)];
                var point=new Vector3(top.x,2f,top.z);
                Put(point,SolidMap(point),tint*.9f);
            }
            int hub=vertices.Count;
            var centre=new Vector3(0,2f,-.02f);
            Put(centre,SolidMap(centre),tint*.9f);
            for(int r=0;r<around;r++) {
                int next=(r+1)%around,p=first+SeatRim(r),q=first+SeatRim(next);
                Tri(p,q,ring+r);Tri(q,ring+next,ring+r);Tri(hub,ring+r,ring+next);
            }
        }

        static Vector2 SolidMap(Vector3 p) {return new Vector2(p.x*.32f+p.z*.17f,p.y*.38f+p.z*.24f);}

        // Walks the cushion's top border once: front, right, back, left.
        static int SeatRim(int r)
        {
            const int stride=SeatAcross+1;
            if(r<SeatAcross)return r;
            r-=SeatAcross;
            if(r<SeatDeep)return r*stride+SeatAcross;
            r-=SeatDeep;
            if(r<SeatAcross)return SeatDeep*stride+SeatAcross-r;
            return (SeatDeep-(r-SeatAcross))*stride;
        }

        public void Crest(Color tint,float radiusY,float radiusZ,float depth)
        {
            const int rings=24,sides=12;
            int first=vertices.Count;
            for(int ring=0;ring<=rings;ring++)for(int side=0;side<=sides;side++) {
                float x=-1.5f+3f*ring/rings,a=side*Mathf.PI*2/sides;
                float y=5.47f+.23f*Mathf.Cos(x/1.5f*Mathf.PI*.5f);
                var up=new Vector3(.23f*Mathf.PI/3*Mathf.Sin(x*Mathf.PI/3),1,0).normalized;
                vertices.Add(new Vector3(x,y,depth)+up*(Mathf.Cos(a)*radiusY)+Vector3.forward*(Mathf.Sin(a)*radiusZ));
                uv.Add(new Vector2(x*.32f,side/(float)sides));colors.Add(tint);
                if(ring<rings&&side<sides) {
                    int i=first+ring*(sides+1)+side,j=i+sides+1;
                    indices.AddRange(new[]{i,i+1,j,i+1,j+1,j});
                }
            }
            for(int end=0;end<2;end++) {
                int cap=vertices.Count,start=first+end*rings*(sides+1);
                vertices.Add(new Vector3(end==0?-1.5f:1.5f,5.47f,depth));uv.Add(Vector2.zero);colors.Add(tint);
                for(int side=0;side<sides;side++)indices.AddRange(end==0?new[]{cap,start+side+1,start+side}:new[]{cap,start+side,start+side+1});
            }
        }

        public Mesh Finish(string name)
        {
            var mesh=new Mesh {name=name};mesh.SetVertices(vertices);mesh.SetUVs(0,uv);mesh.SetColors(colors);
            mesh.SetTriangles(indices,0);mesh.RecalculateNormals();mesh.RecalculateTangents();mesh.RecalculateBounds();return mesh;
        }
    }

    // Twelve buttons on a diamond lattice: six half-columns, four rows, a
    // button wherever column and row share parity.
    const float FirstX=-.975f,Pitch=.39f,FirstY=2.92f,Rise=.64f;
    const int SeatAcross=18,SeatDeep=12;
    static readonly float[] Ease={0,.07f,.17f,.32f,.5f,.68f,.83f,.93f};

    // Eight grid lines per lattice step, close together beside each button.
    static float Station(int k) {return (k>>3)+Ease[k&7];}

    static float Roll(float r) {return r>=1?1:r<=0?0:r*(2-r);}

    // Integer hash: each button keeps the same hand-set character on every
    // platform and every launch.
    static float Vary(int i,int j,int salt)
    {
        unchecked {
            uint h=(uint)(i*73856093)^(uint)(j*19349663)^(uint)(salt*83492791);
            h^=h>>13;h*=0x5bd1e995u;h^=h>>15;
            return (h&0xffffu)/65535f;
        }
    }

    // One pleat running out of a button: deepest just clear of the shank,
    // narrow there, widening and dying before it reaches the next button.
    static float Fold(float along,float across,float length)
    {
        if(along<=0||along>=length)return 0;
        float fade=1-along/length;
        return Mathf.Min(1,along*14f)*fade*fade*Mathf.Exp(-Mathf.Abs(across)/(.03f+.16f*along));
    }

    // The upholstered face of the back. Stuffing stands in one broad pad that
    // rolls over at the frame; each button draws a tight pocket, a wider
    // settling of the pad around it and four tapered pleats towards its
    // neighbours. Buttons were set by hand, so each sits a little off the
    // lattice and pulls with its own tension. The tacks are seated with the
    // same function, so brass and hide cannot drift apart.
    static Vector3 Hide(float x,float y,out float tone)
    {
        float u=(x+1.4f)/2.8f,v=(y-2.5f)/2.85f;
        float rim=Roll((1.4f-Mathf.Abs(x))/.30f)*Roll(Mathf.Min(y-2.5f,5.35f-y)/.26f);
        float height=.07f+.145f*rim+.028f*Mathf.Sin(u*Mathf.PI)*Mathf.Sin(v*Mathf.PI)
            +.012f*rim*Mathf.Sin(x*2.3f+.7f)*Mathf.Sin(y*1.9f+2.1f);
        float crown=height,pocket=0,crease=0,shiftX=0,shiftY=0;
        for(int j=0;j<4;j++)for(int i=j&1;i<6;i+=2) {
            float dx=x-(FirstX+Pitch*i),dy=y-(FirstY+Rise*j),r2=dx*dx+dy*dy;
            if(r2>.5f)continue;
            float reach=.115f+.03f*Vary(i,j,1);
            float pit=Mathf.Exp(-r2/(reach*reach)),settle=Mathf.Exp(-r2/.09f);
            float p=(dx/Pitch+dy/Rise)*.5f,q=(dx/Pitch-dy/Rise)*.5f;
            float folds=Fold(p,q,.6f+.3f*Vary(i,j,4))+Fold(-p,q,.6f+.3f*Vary(i,j,5))
                +Fold(q,p,.6f+.3f*Vary(i,j,6))+Fold(-q,p,.6f+.3f*Vary(i,j,7));
            height-=(.86f+.28f*Vary(i,j,0))*(.092f*pit+.034f*settle+.05f*folds);
            pocket+=pit;crease+=folds;
            shiftX+=settle*(Vary(i,j,2)-.5f)*.08f;shiftY+=settle*(Vary(i,j,3)-.5f)*.07f;
        }
        height=Mathf.Max(height,.03f);
        // Sheltered pockets and pleats hold shade and old polish; the proud
        // pads and the turned-over rim are rubbed a little lighter.
        tone=.96f+.07f*Mathf.Clamp01((height-crown+.03f)*30f)+.10f*(1-rim)
            -.24f*Mathf.Min(1,pocket)-.12f*Mathf.Min(1,crease);
        return new Vector3(x+shiftX*rim,y+shiftY*rim+.20f*Mathf.Sin(u*Mathf.PI)*v*v,1.04f+(y-2.5f)*.085f-height);
    }

    // The cushion's plan: straight sides under the arms, front and back
    // bowed so the corners sit a little behind the middle.
    static float SeatDepth(float sx,float sz) {return -.02f+1.115f*sz*(1-.05f*sx*sx*sz*sz);}

    public void Build(Material walnut,Material leather,Material brass)
    {
        transform.localPosition=new Vector3(0,-4.625f,10.15f);
        transform.localRotation=Quaternion.Euler(0,-7,0);
        var frame=new Geometry();var upholstery=new Geometry();var nails=new Geometry();
        var identity=Quaternion.identity;var oak=new Color(.84f,.75f,.65f);var hide=new Color(.19f,.062f,.042f);
        var leg=new[]{new Vector2(.20f,0),new Vector2(.23f,.10f),new Vector2(.16f,.25f),new Vector2(.115f,.63f),new Vector2(.23f,.87f),new Vector2(.23f,1),new Vector2(.13f,1.22f),new Vector2(.15f,1.70f),new Vector2(.22f,1.87f)};
        foreach(float x in new[]{-1.42f,1.42f})foreach(float z in new[]{-.98f,.98f})frame.Turn(new Vector3(x,0,z),leg,oak,identity);
        foreach(float x in new[]{-1.44f,1.44f}) {
            frame.Box(new Vector3(x,1.92f,0),new Vector3(.25f,.40f,2.38f),.06f,oak,identity);
            frame.Box(new Vector3(x,.65f,0),new Vector3(.13f,.13f,2.02f),.04f,oak,identity);
            frame.Box(new Vector3(x,3.86f,1.17f),new Vector3(.24f,3.90f,.29f),.08f,oak,Quaternion.Euler(5,0,0));
            frame.Turn(new Vector3(x,2.14f,-.8f),new[]{new Vector2(.15f,0),new Vector2(.18f,.12f),new Vector2(.09f,.35f),new Vector2(.11f,.82f),new Vector2(.18f,1.08f)},oak,identity);
            frame.Box(new Vector3(x,3.28f,.05f),new Vector3(.40f,.23f,2.47f),.10f,oak,Quaternion.Euler(-3,0,0));
        }
        foreach(float z in new[]{-1.04f,1.04f})frame.Box(new Vector3(0,1.94f,z),new Vector3(2.89f,.39f,.25f),.06f,oak,identity);
        frame.Box(new Vector3(0,.65f,0),new Vector3(2.84f,.14f,.14f),.04f,oak,identity);
        // Narrow inset rails and carved stops give the frame depth without a
        // separate draw call or dense sculpting across the chair silhouette.
        foreach(float x in new[]{-1.44f,1.44f}) {
            frame.Box(new Vector3(x,4.06f,.98f),new Vector3(.09f,2.60f,.075f),.024f,oak*.79f,Quaternion.Euler(5,0,0));
            foreach(float y in new[]{2.60f,5.31f})
                frame.Box(new Vector3(x,y,1.02f),new Vector3(.38f,.10f,.11f),.025f,oak,identity);
        }
        frame.Box(new Vector3(0,2.51f,.99f),new Vector3(2.68f,.09f,.10f),.025f,oak*.86f,identity);
        // Continuous curved molding, with a fine bead carved along its front.
        frame.Crest(oak,.14f,.18f,1.33f);frame.Crest(oak,.028f,.035f,1.155f);
        // 2498 vertices, 4820 triangles: tufted face, flat rear, cushion, welts.
        upholstery.Reserve(2498,14460);
        upholstery.Back(hide);
        upholstery.Seat(hide);
        // Welt seams lie in the junction where the pad turns into the stiles.
        foreach(float x in new[]{-1.30f,1.30f})
            upholstery.Box(new Vector3(x,3.92f,1.005f),new Vector3(.03f,2.55f,.03f),.008f,hide*1.12f,Quaternion.Euler(5,0,0));
        var button=new[]{new Vector2(.053f,0),new Vector2(.061f,.02f),new Vector2(.038f,.043f)};
        // Each button stands on the panel's own slope at the floor of its
        // pocket, its foot pressed just into the hide that rises around it.
        var bedded=new Vector3(0,0,.005f);var leaning=Quaternion.Euler(-85.1f,0,0);
        for(int j=0;j<4;j++)for(int i=j&1;i<6;i+=2) {
            float tone;
            nails.Turn(Hide(FirstX+Pitch*i,FirstY+Rise*j,out tone)+bedded,button,Color.white,leaning,8);
        }
        // The tack line follows the bowed front of the cushion.
        for(int i=0;i<19;i++) {
            float x=-1.3f+i*2.6f/18;
            nails.Turn(new Vector3(x,2.18f,SeatDepth(x/1.425f,-1)+.004f),button,Color.white,Quaternion.Euler(-90,0,0),8);
        }
        Add("Turned walnut chair frame",frame,walnut,true);Add("Worn oxblood upholstery",upholstery,leather,true);Add("Antique upholstery tacks",nails,brass,false);
    }

    void Add(string name,Geometry geometry,Material material,bool shadows)
    {
        var mesh=geometry.Finish(name);owned.Add(mesh);
        var part=new GameObject(name);part.transform.SetParent(transform,false);part.AddComponent<MeshFilter>().sharedMesh=mesh;
        var renderer=part.AddComponent<MeshRenderer>();renderer.sharedMaterial=material;renderer.receiveShadows=true;
        renderer.shadowCastingMode=shadows?ShadowCastingMode.On:ShadowCastingMode.Off;
    }
    void OnDestroy() {foreach(var mesh in owned)if(mesh!=null)Destroy(mesh);}
}
