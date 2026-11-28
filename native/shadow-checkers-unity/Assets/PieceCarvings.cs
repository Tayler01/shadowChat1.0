using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

// Low relief metalwork on the existing marble caps. All tokens of a rank share
// one mesh; each faction shares one instanced material. No lights or textures.
public static class PieceCarvings
{
    static Mesh regular, king;
    static Material silverBlue, darkGold;
    static Color Tone(float value) { return new Color(value, value, value, 0); }

    sealed class Geometry
    {
        readonly List<Vector3> vertices = new List<Vector3>();
        readonly List<Color> colors = new List<Color>();
        readonly List<int> triangles = new List<int>();

        public void Relief(Vector2[] outline, float bottom, float top, Color shade)
        {
            int first = vertices.Count;
            Vector2 center = Vector2.zero;
            foreach (var point in outline) center += point;
            center /= outline.Length;
            float signedArea = 0;
            for (int i = 0; i < outline.Length; i++) {
                var a = outline[i]; var b = outline[(i + 1) % outline.Length];
                signedArea += a.x * b.y - b.x * a.y;
            }
            // Three rings make a real bevel and raised face, not a flat decal.
            for (int ring = 0; ring < 3; ring++) {
                float inset = ring == 0 ? 1f : ring == 1 ? .91f : .83f;
                float height = ring == 0 ? bottom : ring == 1 ? top - .005f : top;
                Color tint = shade * (ring == 0 ? .53f : ring == 1 ? .82f : 1f);
                tint.a = shade.a;
                for (int i = 0; i < outline.Length; i++) {
                    var point = outline[signedArea > 0 ? outline.Length - 1 - i : i];
                    Vector2 p = center + (point - center) * inset;
                    vertices.Add(new Vector3(p.x, height, p.y));
                    colors.Add(tint);
                }
            }
            int count = outline.Length;
            for (int ring = 0; ring < 2; ring++) for (int i = 0; i < count; i++) {
                int a = first + ring * count + i, b = first + ring * count + (i + 1) % count;
                triangles.AddRange(new[] { a, b, a + count, b, b + count, a + count });
            }
            int middle = vertices.Count;
            vertices.Add(new Vector3(center.x, top + .001f, center.y));
            colors.Add(shade);
            for (int i = 0; i < count; i++)
                triangles.AddRange(new[] { middle, first + 2 * count + i, first + 2 * count + (i + 1) % count });
        }

        public void Bar(Vector2 center, float length, float width, float angle, float bottom, float top, Color tint)
        {
            Vector2 along = new Vector2(Mathf.Cos(angle), Mathf.Sin(angle)) * length * .5f;
            Vector2 across = new Vector2(-Mathf.Sin(angle), Mathf.Cos(angle)) * width * .5f;
            Relief(new[] { center - along - across, center + along - across,
                center + along + across, center - along + across }, bottom, top, tint);
        }

        public void Diamond(Vector2 center, float radius, float bottom, float top, Color tint)
        {
            Relief(new[] { center + Vector2.up * radius, center + Vector2.right * radius * .75f,
                center - Vector2.up * radius, center - Vector2.right * radius * .75f }, bottom, top, tint);
        }

        public void Stroke(Vector2[] path, float width, float bottom, float top, Color tint, bool closed = false)
        {
            for (int i = 0; i < path.Length - (closed ? 0 : 1); i++) {
                Vector2 a = path[i], b = path[(i + 1) % path.Length];
                Vector2 delta = b - a;
                Bar((a + b) * .5f, delta.magnitude + width * .25f, width,
                    Mathf.Atan2(delta.y, delta.x), bottom, top, tint);
            }
        }

        // inset moves the same turned profile toward the centre; glow is the
        // share of the faction edge light its outside edge carries.
        public void Rim(float y, float inset = 0f, float glow = .7f)
        {
            const int segments = 32;
            int first = vertices.Count;
            for (int ring = 0; ring < 3; ring++) {
                float radius = (ring == 0 ? .292f : ring == 1 ? .307f : .296f) - inset;
                float height = y + (ring == 1 ? .003f : ring == 2 ? .012f : 0f);
                for (int i = 0; i < segments; i++) {
                    float a = i * Mathf.PI * 2 / segments;
                    vertices.Add(new Vector3(Mathf.Cos(a) * radius, height, Mathf.Sin(a) * radius));
                    // Only the narrow outside edge carries the faction glow.
                    Color tint = Tone(ring == 1 ? .62f : .93f);
                    tint.a = ring == 1 ? glow : 0f;
                    colors.Add(tint);
                }
            }
            for (int ring = 0; ring < 2; ring++) for (int i = 0; i < segments; i++) {
                int a = first + ring * segments + i, b = first + ring * segments + (i + 1) % segments;
                triangles.AddRange(new[] { a, a + segments, b, b, a + segments, b + segments });
            }
        }

        public Mesh Finish(string name)
        {
            var mesh = new Mesh { name = name };
            mesh.SetVertices(vertices); mesh.SetColors(colors); mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals(); mesh.RecalculateBounds(); mesh.UploadMeshData(true);
            return mesh;
        }
    }

    static Mesh CreateRegular()
    {
        var g = new Geometry();
        g.Rim(.293f);
        // One bold compass rose instead of fine shield linework: four long
        // cardinal rays and four short ones still read when the whole piece is
        // thirty pixels wide, and the marble stays visible between the rays.
        // Heights are in this mesh's space; the stone face sits at .2845.
        var star = new Vector2[16];
        for (int i = 0; i < star.Length; i++) {
            float a = i * Mathf.PI / 8;
            float r = i % 2 == 1 ? .052f : i % 4 == 0 ? .225f : .13f;
            star[i] = new Vector2(Mathf.Sin(a) * r, Mathf.Cos(a) * r);
        }
        g.Relief(star, .279f, .309f, Tone(.92f));
        var boss = new Vector2[8];
        for (int i = 0; i < boss.Length; i++) {
            float a = i * Mathf.PI / 4;
            boss[i] = new Vector2(Mathf.Sin(a), Mathf.Cos(a)) * .044f;
        }
        g.Relief(boss, .305f, .322f, Tone(1f));
        foreach (var point in new[] { Vector2.up, Vector2.down, Vector2.left, Vector2.right })
            g.Diamond(point * .303f, .022f, .278f, .295f, Tone(.94f));
        return g.Finish("Carved compass rose");
    }

    static Mesh CreateKing()
    {
        var g = new Geometry();
        g.Rim(.517f);
        // Rank without reading the symbol: a king wears a second, inner ring
        // close inside the first. From straight overhead the pair reads as one
        // heavy double band against the single fine ring of a regular piece,
        // and it encloses the crown (which reaches .236) with stone between.
        g.Rim(.517f, .042f, .45f);
        // A solid heraldic crown: one broad band and three filled points with
        // jewels. Solid shapes survive phone size where the former scalloped
        // linework dissolved. The king's stone face sits at .5075 in this space.
        g.Bar(new Vector2(0,-.095f), .40f, .06f, 0, .502f, .534f, Tone(.90f));
        g.Relief(new[] { new Vector2(-.20f,-.065f), new Vector2(-.085f,-.065f), new Vector2(-.19f,.085f) }, .502f, .534f, Tone(.88f));
        g.Relief(new[] { new Vector2(-.07f,-.065f), new Vector2(.07f,-.065f), new Vector2(0,.20f) }, .502f, .534f, Tone(.92f));
        g.Relief(new[] { new Vector2(.085f,-.065f), new Vector2(.20f,-.065f), new Vector2(.19f,.085f) }, .502f, .534f, Tone(.88f));
        foreach (var tip in new[] { new Vector2(-.19f,.085f), new Vector2(0,.20f), new Vector2(.19f,.085f) })
            g.Diamond(tip, tip.x == 0 ? .032f : .026f, .526f, .550f, Tone(.97f));
        g.Diamond(new Vector2(0,-.095f), .040f, .534f, .556f, Tone(1f));
        foreach (var point in new[] { Vector2.up, Vector2.down, Vector2.left, Vector2.right })
            g.Diamond(point * .303f, .023f, .502f, .519f, Tone(.94f));
        return g.Finish("Raised heraldic crown");
    }

    static Material Finish(string name, Color color, Color baseMetal, float glow)
    {
        // A serialized instanced material retains the player's instancing variant;
        // setting the flag only on runtime-created materials can strip it at build.
        var material = new Material(Resources.Load<Material>("InstancedPieceCarving"));
        material.name = name; material.color = color;
        material.SetColor("_Base", baseMetal);
        material.SetFloat("_Glow", glow); material.enableInstancing = true;
        return material;
    }

    // Comfort presentation. Changes properties on the two shared materials
    // only; renderers keep their material, so batches are unchanged.
    static bool highContrast;
    public static void SetHighContrast(bool strong)
    {
        highContrast = strong;
        if (silverBlue != null) {
            // Normal: blued steel, dark enough to stand off the pale stone.
            // Strong: flat ink symbol and ring, no glow to soften the edge.
            silverBlue.SetColor("_Base", strong ? new Color(.06f,.09f,.18f) : new Color(.31f,.39f,.56f));
            silverBlue.SetFloat("_Glow", strong ? 0f : 1.3f);
            silverBlue.SetFloat("_Ink", 0f);
        }
        if (darkGold != null) {
            // Strong: the gold mark is self-lit, independent of the room light.
            darkGold.SetColor("_Base", strong ? new Color(1f,.80f,.32f) : new Color(.86f,.64f,.28f));
            darkGold.SetFloat("_Glow", strong ? 1.6f : 1.3f);
            darkGold.SetFloat("_Ink", strong ? .5f : 0f);
        }
    }

    public static Bounds Attach(Transform tokenRoot, bool isKing, bool isSilver)
    {
        if (regular == null) regular = CreateRegular();
        if (king == null) king = CreateKing();
        // Blued steel with a moonlit edge on silver stone, antique gold with a
        // candle-warm edge on dark stone. Each relief is the opposite value of
        // the stone it sits on, so the rank mark never depends on the ring.
        // SetHighContrast owns the relief colour and glow for both modes.
        bool created = silverBlue == null || darkGold == null;
        if (silverBlue == null) silverBlue = Finish("Blued steel relief with moonlit perimeter",
            new Color(.26f,.52f,.92f), new Color(.31f,.39f,.56f), 1.3f);
        if (darkGold == null) darkGold = Finish("Gold relief with candle-warm perimeter",
            new Color(1f,.62f,.22f), new Color(.86f,.64f,.28f), 1.3f);
        if (created) SetHighContrast(highContrast);
        var child = new GameObject(isKing ? "Carved crown relief" : "Carved shield relief");
        child.transform.SetParent(tokenRoot, false);
        child.transform.localPosition = Vector3.down * .025f;
        child.layer = 9; // the board's moving-piece reflection layer
        Mesh mesh = isKing ? king : regular;
        child.AddComponent<MeshFilter>().sharedMesh = mesh;
        var renderer = child.AddComponent<MeshRenderer>();
        renderer.sharedMaterial = isSilver ? silverBlue : darkGold;
        renderer.shadowCastingMode = ShadowCastingMode.Off;
        renderer.receiveShadows = true;
        var bounds = mesh.bounds;
        bounds.center += child.transform.localPosition;
        return bounds;
    }

    public static void Dispose()
    {
        if (regular != null) Object.Destroy(regular); regular = null;
        if (king != null) Object.Destroy(king); king = null;
        if (silverBlue != null) Object.Destroy(silverBlue); silverBlue = null;
        if (darkGold != null) Object.Destroy(darkGold); darkGold = null;
        highContrast = false;
    }
}
