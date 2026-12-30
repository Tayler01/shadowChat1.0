// Only the isolated iOS hosts bundle the store's account and policy pages.
declare const __SHADO_IOS_FULL__: boolean
export const IOS_FULL = typeof __SHADO_IOS_FULL__ !== 'undefined' && __SHADO_IOS_FULL__
