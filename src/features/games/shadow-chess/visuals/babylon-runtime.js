// Coordinator-owned Babylon 9.27.1 compatibility surface for Fable's scene.
// No visual settings. Use: import * as B from './babylon-runtime.js';
export { Engine } from '@babylonjs/core/Engines/engine.js';
export { Scene } from '@babylonjs/core/scene.js';
export { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera.js';
export { Axis } from '@babylonjs/core/Maths/math.axis.js';
export { Vector3, Quaternion, Matrix } from '@babylonjs/core/Maths/math.vector.js';
export { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
export { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration.js';
export { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
export { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
export { Light } from '@babylonjs/core/Lights/light.js';
export { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
export { PointLight } from '@babylonjs/core/Lights/pointLight.js';
export { SpotLight } from '@babylonjs/core/Lights/spotLight.js';
export { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator.js';
export { GlowLayer } from '@babylonjs/core/Layers/glowLayer.js';
export { SceneLoader } from '@babylonjs/core/Loading/sceneLoader.js';
import { importChessMeshes } from './scoped-meshopt.js';

// Preserve the app's local, retryable decoder and atomic model loading.
export function ImportMeshAsync(source, scene, options) {
  return importChessMeshes(source, scene, options, '/games/shadow-chess/decoder/meshopt_decoder-1.3.0-local-worker.mjs');
}

// Round 5 integration (Fable): the four classes the flame module is handed by scene.js. Same package, no new
// dependency. flame-runtime.js itself imports nothing. The app's own facade needs the same four lines.
//   ShaderMaterial, Mesh, VertexData: the flame cards and their shaders
//   Texture: the filmed-fire sheet only. Without it the hearth falls back to the shader fire by itself.
export { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
export { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
export { Mesh } from '@babylonjs/core/Meshes/mesh.js';
export { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';

// Preserve the three MeshBuilder methods actually used without the all-builders barrel.
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder.js';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder.js';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder.js';
export const MeshBuilder = Object.freeze({ CreateGround, CreateCylinder, CreateTorus });

// Required prototype/component registration, formerly supplied by the broad barrel.
import '@babylonjs/core/Culling/ray.js';
import '@babylonjs/core/Meshes/thinInstanceMesh.js';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent.js';
import '@babylonjs/core/Layers/effectLayerSceneComponent.js';

// GLB/glTF 2.0 registration and the extension used by the castle.
// New imported assets must have their extensions inspected before expanding this list.
// Do not also import @babylonjs/loaders/glTF: that includes legacy 1.0/all extensions.
import '@babylonjs/loaders/glTF/2.0/glTFLoader.js';
import '@babylonjs/loaders/glTF/2.0/Extensions/KHR_materials_emissive_strength.js';
