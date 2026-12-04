import {
  authenticateAuthorization,
  cleanText,
  consumeShadowPinCreatorMediaBudget,
  createAdminClient,
  createImportedShadowPinItem,
  createUserScopedClient,
  deleteShadowPinDraftImageAssets,
  prepareShadowPinDraftImagePublish,
  publishShadowPinDraftImage,
  processShadowPinRowForUser,
  processShadowPinVideoPoster,
  processShadowPinDraftImage,
  rollbackShadowPinDraftImagePublish,
  reserveShadowPinDraftImage,
  stageShadowPinDraftImageFromUrl,
  updateImportedShadowPinCategoryCover,
  updateImportedShadowPinImage,
} from './_shared/shadow-pin-media.mjs'

const json = (body, statusCode = 200) => ({
  statusCode,
  headers: {
    'content-type': 'application/json',
    'cache-control': 'no-store',
  },
  body: JSON.stringify(body),
})

export async function handler(event) {
  if (event.httpMethod !== 'POST') {
    return json({ error: 'Method not allowed.' }, 405)
  }

  try {
    const admin = createAdminClient()
    const authorization = event.headers?.authorization || event.headers?.Authorization || ''
    const user = await authenticateAuthorization(authorization, admin)
    if (!user) {
      return json({ error: 'Authentication required.' }, 401)
    }

    const body = JSON.parse(event.body || '{}')
    const userClient = createUserScopedClient(authorization)
    const action = body?.action
    await consumeShadowPinCreatorMediaBudget(admin, user.id, action)

    if (action === 'process-video-poster') {
      const item = await processShadowPinVideoPoster({
        admin, userId: user.id, id: body?.id,
        expectedBunnyVideoId: body?.expectedBunnyVideoId,
      })
      return json({ ok: true, item })
    }

    if (action === 'reserve-draft-image') {
      if (body.cleanupWorkflow !== 'transient-v1') throw new Error('Unsupported upload workflow.')
      return json({ ok: true, ...await reserveShadowPinDraftImage({ admin, userId: user.id, draftId: body.draftId, expectedRevision: Number(body.expectedRevision), contentType: body.contentType, sizeBytes: Number(body.sizeBytes) }) })
    }

    if (action === 'process-draft-image') {
      const result = await processShadowPinDraftImage({
        admin,
        userId: user.id,
        draftId: body?.draftId,
        expectedRevision: Number(body?.expectedRevision),
        storagePath: body?.storagePath,
        contentType: body?.contentType,
        sizeBytes: Number(body?.sizeBytes),
      })
      return json({ ok: true, ...result })
    }

    if (action === 'stage-draft-image-from-url') {
      const result = await stageShadowPinDraftImageFromUrl({
        admin,
        userClient,
        userId: user.id,
        draftId: body?.draftId,
        expectedRevision: Number(body?.expectedRevision),
        url: body?.url,
        cleanupWorkflow: body?.cleanupWorkflow,
      })
      return json({ ok: true, ...result })
    }

    if (action === 'prepare-draft-image-publish') {
      const result = await prepareShadowPinDraftImagePublish({
        admin,
        userId: user.id,
        draftId: body?.draftId,
        expectedRevision: Number(body?.expectedRevision),
        assetId: body?.assetId || null,
      })
      return json({ ok: true, ...result })
    }

    if (action === 'publish-draft-image') {
      const result = await publishShadowPinDraftImage({
        admin,
        userClient: createUserScopedClient(authorization),
        userId: user.id,
        draftId: body?.draftId,
        expectedRevision: Number(body?.expectedRevision),
        assetId: body?.assetId,
        publishIdempotencyKey: body?.publishIdempotencyKey,
      })
      return json({ ok: true, ...result })
    }

    if (action === 'rollback-draft-image-publish') {
      const result = await rollbackShadowPinDraftImagePublish({
        admin,
        userId: user.id,
        draftId: body?.draftId,
        assetId: body?.assetId || null,
      })
      return json({ ok: true, ...result })
    }

    if (action === 'delete-draft-image-assets') {
      const result = await deleteShadowPinDraftImageAssets({
        admin,
        userId: user.id,
        draftId: body?.draftId,
        assetId: body?.assetId || null,
      })
      return json({ ok: true, ...result })
    }

    if (action === 'process-existing') {
      const targetType = body?.targetType
      const id = typeof body?.id === 'string' ? body.id : ''
      if (!id) return json({ error: 'Image record is required.' }, 400)

      const item = await processShadowPinRowForUser({
        admin,
        targetType,
        id,
        userId: user.id,
      })
      return json({ ok: true, item })
    }

    if (action === 'update-category-cover-from-url') {
      const title = cleanText(body?.title, 60, 'Title', true)
      const description = cleanText(body?.description, 300, 'Description', false)
      const category = await updateImportedShadowPinCategoryCover({
        admin,
        userClient,
        userId: user.id,
        categoryId: body?.categoryId,
        title,
        description,
        url: body?.url,
      })

      return json({ ok: true, category })
    }

    if (action === 'update-image-from-url') {
      const title = cleanText(body?.title, 80, 'Title', true)
      const description = cleanText(body?.description, 500, 'Description', false)
      const image = await updateImportedShadowPinImage({
        admin,
        userClient,
        userId: user.id,
        imageId: body?.imageId,
        title,
        description,
        url: body?.url,
      })

      return json({ ok: true, image })
    }

    if (action === 'create-category-from-url' || action === 'create-image-from-url') {
      const targetType = action === 'create-category-from-url' ? 'category' : 'image'
      const title = cleanText(body?.title, targetType === 'category' ? 60 : 80, 'Title', true)
      const description = cleanText(body?.description, targetType === 'category' ? 300 : 500, 'Description', false)
      const item = await createImportedShadowPinItem({
        admin,
        userClient,
        userId: user.id,
        targetType,
        categoryId: body?.categoryId,
        title,
        description,
        url: body?.url,
      })

      return json(targetType === 'category'
        ? { ok: true, category: item }
        : { ok: true, image: item })
    }

    return json({ error: 'Unsupported ShadowPin media action.' }, 400)
  } catch (error) {
    if (error?.code === 'PT422' && error.message === 'CONTENT_POLICY_REJECTED') {
      return json({ code: 'PT422', error: 'CONTENT_POLICY_REJECTED' }, 422)
    }
    const message = error instanceof Error ? error.message : 'ShadowPin media processing failed.'
    const statusCode = Number(error?.statusCode) || 400
    const response = json({ error: message }, statusCode)
    if (statusCode === 429 && error?.retryAfterSeconds) {
      response.headers['retry-after'] = String(error.retryAfterSeconds)
    }
    return response
  }
}
