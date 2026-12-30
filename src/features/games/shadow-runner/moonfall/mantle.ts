import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js'
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js'
import type { City } from './city'

/** Rigid armour follows the same chest joint as the skinned breastplate. */
export class Mantle {
  private readonly chest: TransformNode
  private readonly inverseBind: Matrix
  private readonly matrix = Matrix.Identity()
  private readonly rotation = Quaternion.Identity()
  private readonly angles = Vector3.Zero()
  private readonly scale = Vector3.One()
  private readonly position = Vector3.Zero()

  constructor(root: TransformNode) {
    const skeleton = root.getChildMeshes().find(mesh => mesh.skeleton)?.skeleton
    const bone = skeleton?.bones.find(b => b.name === 'Chest')
    const node = bone?.getTransformNode()
    if (!bone || !node) throw Error('Missing sentry chest attachment')
    this.chest = node
    this.inverseBind = bone.getAbsoluteInverseBindMatrix()
  }

  place(city: City, crown: 'Jester' | 'Captain' | 'Sovereign') {
    // Armour and sentry share their rest origin at the feet. Remove the bind
    // transform before applying the posed joint, including the actor's yaw.
    this.inverseBind.multiplyToRef(this.chest.computeWorldMatrix(true), this.matrix)
    this.matrix.decompose(this.scale, this.rotation, this.position)
    this.rotation.toEulerAnglesToRef(this.angles)
    const { x, y, z } = this.position
    // The actor is already in world space. City adds the bridge bend itself.
    city.place(crown, x - city.offset(z), y, z, this.scale.x, this.angles.y, this.angles.z, this.angles.x)
  }
}
