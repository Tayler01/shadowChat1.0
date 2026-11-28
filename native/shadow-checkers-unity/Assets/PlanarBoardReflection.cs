using UnityEngine;

// Real scene reflection on the board, at a bounded resolution for phone GPUs.
[RequireComponent(typeof(Camera))]
public class PlanarBoardReflection : MonoBehaviour
{
    Camera source, mirror;
    RenderTexture texture;
    bool rendering;
    float nextRefresh;
    int refreshedFrame=-2;
    // Set by the board while a piece, capture or ripple is animating, and for
    // the frame after: those frames always get a fresh mirror.
    public bool sceneInMotion;
    // The next visible frame re-renders the mirror regardless of the throttle.
    public void Invalidate() { nextRefresh=0; refreshedFrame=-2; }
    Matrix4x4 reflectedView, reflectedProjection;
    readonly Plane[] viewPlanes=new Plane[6];
    // Only the two tile meshes sample this texture. Include their bevels and
    // a small margin so reflection rendering resumes before an edge is visible.
    static readonly Bounds reflectiveBoard=new Bounds(new Vector3(0,.175f,0),new Vector3(8.3f,.3f,8.3f));
    bool BoardInView()
    {
        GeometryUtility.CalculateFrustumPlanes(source,viewPlanes);
        return GeometryUtility.TestPlanesAABB(viewPlanes,reflectiveBoard);
    }
    void OnEnable() { source=GetComponent<Camera>(); }
    void OnPreCull()
    {
        if(rendering || source==null) return;
        if(!BoardInView()) {
            Shader.SetGlobalFloat("_HasBoardReflection",0);
            Invalidate();
            return;
        }
        // Camera and piece motion need a fresh reflection immediately. At rest
        // the mirror is reused for at most one presented frame: the 30 Hz clock
        // covers fast devices, and the frame count keeps the same 2:1 ratio on
        // devices whose frames are longer than that clock.
        if(texture!=null && !sceneInMotion &&
           (Time.unscaledTime<nextRefresh || Time.frameCount-refreshedFrame<2) &&
           source.worldToCameraMatrix==reflectedView && source.projectionMatrix==reflectedProjection) {
            Shader.SetGlobalTexture("_BoardReflection",texture);
            Shader.SetGlobalFloat("_HasBoardReflection",1);
            return;
        }
        if(mirror==null)
        {
            var o=new GameObject("Board reflection camera"); o.hideFlags=HideFlags.HideAndDontSave;
            mirror=o.AddComponent<Camera>(); mirror.enabled=false;
            const int size=512;
            texture=new RenderTexture(size,size,16,RenderTextureFormat.ARGB32); texture.name="Actual board reflection";
        }
        rendering=true;
        mirror.CopyFrom(source); mirror.enabled=false; mirror.targetTexture=texture;
        mirror.cullingMask=source.cullingMask & ~(1<<8);
        mirror.allowMSAA=false;
        const float height=.175f;
        var reflection=Matrix4x4.identity; reflection.m11=-1; reflection.m13=2*height;
        var pos=source.transform.position; pos.y=2*height-pos.y;
        mirror.transform.position=pos;
        mirror.worldToCameraMatrix=source.worldToCameraMatrix*reflection;
        var point=mirror.worldToCameraMatrix.MultiplyPoint(new Vector3(0,height+.005f,0));
        var normal=mirror.worldToCameraMatrix.MultiplyVector(Vector3.up).normalized;
        var clip=new Vector4(normal.x,normal.y,normal.z,-Vector3.Dot(point,normal));
        mirror.projectionMatrix=source.CalculateObliqueMatrix(clip);
        bool previous=GL.invertCulling;
        try { GL.invertCulling=!previous; Shader.SetGlobalFloat("_HasBoardReflection",0); mirror.Render(); }
        finally { GL.invertCulling=previous; rendering=false; }
        Shader.SetGlobalTexture("_BoardReflection",texture);
        Shader.SetGlobalFloat("_HasBoardReflection",1);
        reflectedView=source.worldToCameraMatrix;reflectedProjection=source.projectionMatrix;
        nextRefresh=Time.unscaledTime+1f/30;refreshedFrame=Time.frameCount;
    }
    void OnDisable()
    {
        if(mirror!=null) Destroy(mirror.gameObject);
        if(texture!=null) { texture.Release(); Destroy(texture); }
        Invalidate();
        Shader.SetGlobalFloat("_HasBoardReflection",0);
    }
}
