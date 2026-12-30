const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');
const React = require('react');
const { createRoot } = require('react-dom/client');
const { JSDOM } = require('jsdom');
function load(relative, imports = {}) {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', relative), 'utf8'), { fileName: relative, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText,
    { module, exports: module.exports, URL, atob, process: {env:{}}, setTimeout, clearTimeout, setInterval, clearInterval,
      require: name => { assert.ok(Object.hasOwn(imports,name), name); return imports[name]; } });
  return module.exports;
}
const noopClear=()=>{};
const transport = load('src/lib/notifications/transportData.ts');
const parser = load('src/types/notification-envelope-v2.ts');
const bindings = load('src/community/communityBindings.ts', {
  'expo-constants': { __esModule:true, default:{} }, '../lib/appConfiguration': {resolveAppConfiguration:()=>({})},
  './communityRuntime': {createCommunityRuntime:()=>null,resolveCommunityRegistry:()=>{throw Error('test registry')}},
  './communityStartup': {createCommunityStartup:()=>()=>null},
});
const uid='2c624c83-d204-4e8b-8cf2-24f01c56fb36', key='a4635c1b-e14e-4caa-98e9-d979674788f7';
const scope={version:1,projectRef:'lzmbwrbvtugqnmuefdrm',userId:uid,installationKey:key};
const context={community:{projectRef:scope.projectRef,origin:'https://demo.example.com'},generation:1};
const identity={userId:uid,installationKey:key,credential:'a'.repeat(64)};
const appRuntime={streamlined:true,origin:context.community.origin,fallbackRoute:'/?view=chat'};
const route='/?view=dms&conversation=b3b22b6b-193a-4913-8b50-594ee760d692&message=39273ba2-965a-49b0-87a0-0401f659804f';
const builder=load('../../supabase/functions/_shared/notification-envelope-v2.ts');
// Mirrors the actual persisted synthetic DM row, including PostgreSQL precision.
const envelope=builder.buildNotificationDeliveryEnvelopeV2({event_id:'a278bac9-2e85-4fba-972c-6c884246c169',user_id:uid,category_key:'dm',title:'Demo Member',body:'Synthetic route check',private_title:'New ShadowChat notification',private_body:'Open ShadowChat to view it.',actor_id:null,route,group_key:'dm:b3b22b6b-193a-4913-8b50-594ee760d692',priority:'high',action_keys:['open','mark_read'],sound_id:'shadow_whisper',android_channel_key:'messages_v1',badge_category:'dm',media_ref:null,created_at:'2026-10-29T22:46:03.691902+00:00',expires_at:'2026-10-29T22:47:33.691902+00:00'}, {previewMode:'full',actor:null,media:null,eventType:'dm_message',entityId:'39273ba2-965a-49b0-87a0-0401f659804f'});
const data={envelopeV2:envelope,communityScope:scope};

test('iOS APNs body and Android serialized data resolve one scope/envelope container; cross-container scope substitution is rejected',()=>{
  for(const wire of [data,{body:data},{body:JSON.stringify(data)},{dataString:JSON.stringify(data)},{envelopeV2:JSON.stringify(envelope),communityScope:JSON.stringify(scope)}]){
    const decoded=transport.readNativeNotificationData(wire);
    assert.equal(bindings.scopeMatchesInstallation(context.community,identity,decoded),true);
    assert.equal(parser.parseNotificationEnvelopeV2(transport.readNativeNotificationEnvelope(decoded),{interaction:true}).route,route);
  }
  assert.equal(parser.parseNotificationEnvelopeV2(transport.readNativeNotificationEnvelope(transport.readNativeNotificationData(envelope)),{interaction:true}).route,route, 'legacy direct raw envelopes remain supported');
  const mixed={communityScope:scope,body:{envelopeV2:envelope,communityScope:{...scope,projectRef:'foreign'}}};
  assert.equal(bindings.scopeMatchesInstallation(context.community,identity,transport.readNativeNotificationData(mixed)),false);
  for (const changed of [{userId:'11111111-1111-4111-8111-111111111111'},{installationKey:'22222222-2222-4222-8222-222222222222'}]) assert.equal(bindings.scopeMatchesInstallation(context.community,identity,transport.readNativeNotificationData({body:{...data,communityScope:{...scope,...changed}}})),false);
  for(const wire of [{body:'not json'},{body:[]},{body:' '.repeat(32769)},null]) assert.equal(transport.readNativeNotificationData(wire),null);
});

test('real provider consumes iOS Notifee PRESS after auth restoration and routes exact DM once; wrong community is refused', async()=>{
  const dom=new JSDOM('<div id="root"></div>'); const prior={window:global.window,document:global.document,act:global.IS_REACT_ACT_ENVIRONMENT};
  global.window=dom.window;global.document=dom.window.document;global.IS_REACT_ACT_ENVIRONMENT=true;
  const root=createRoot(document.getElementById('root'));
  let foreground, authCallback, sdkResponse, notifier; const routes=[];
  const active={active:true,generation:3,activeSince:Date.now()};
  let observation='unknown', owner='push_owned', pauseObservation; const grants=[];
  const foregroundLogic=load('src/lib/notifications/foregroundArbitration.ts',{'expo':{requireOptionalNativeModule:()=>null},'react-native':{Platform:{OS:'ios'}},'../appRuntime':{appRuntime}});
  const session={user:{id:uid}};
  const presented = [], dismissed = [], queried = [], badges = [];
  const terminal = new Set();
  let badgeTotal = 0;
  const noop=async()=>{}; const removable=()=>({remove(){}});
  const notifee={onForegroundEvent:fn=>{foreground=fn;return()=>{}},getInitialNotification:async()=>null,getDisplayedNotifications:async()=>[],setBadgeCount:noop,cancelNotification:noop,cancelAllNotifications:noop};
  const channel={on(){return this},subscribe(){return this}};
  const client={
    rpc:async()=>({data:{total:badgeTotal},error:null}),channel:()=>channel,removeChannel:noop,
    from(table) {
      assert.equal(table,'notification_events');
      return { select() { return this; }, eq(column, value) { assert.equal(column,'user_id'); assert.equal(value,uid); return this; },
        async in(column, ids) {
          assert.equal(column,'id'); queried.push(...ids);
          return {data:ids.map(id=>({id,read_at:terminal.has(id)?'2026-12-01':null,resolved_at:null})),error:null};
        } };
    },
    auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:fn=>{
      authCallback=fn;return {data:{subscription:{unsubscribe(){}}}};
    }},
  };
  const registration={getNativeNotificationInstallationCredential:async()=>identity,getNativeNotificationDeviceOptOut:async()=>false,reconcileNativeNotificationInstallation:async()=>false,updateNativeNotificationForegroundLease:noop};
  registration.authorizeForegroundPresentation=(user,eventId,_requestId,current)=>foregroundLogic.arbitrateForegroundEvent(user,{
    current,device:async()=>({identity,pending:false,enabled:true}), enable:async()=>true,
    observe:async()=>{if(pauseObservation)await pauseObservation;return observation;},
    claim:async(_identity,suppressed)=>{grants.push([eventId,suppressed]);if(owner==='push_owned' && suppressed){owner='already_claimed';return 'granted';}return owner;}
  });
  const presenter=load('src/lib/notifications/androidPresenter.ts',{'./richPolicy':{},'@notifee/react-native':{__esModule:true,default:notifee},'./config':{},'./transportData':transport,'../appRuntime':{appRuntime},'../../community/communityBindings':{currentTransportScope:()=>scope,readTransportScope:bindings.readTransportScope},'@/types/notification-envelope-v2':parser});
  const provider=load('src/hooks/useNativeNotifications.tsx',{
    react:React,'react/jsx-runtime':require('react/jsx-runtime'),'@notifee/react-native':{__esModule:true,default:notifee,EventType:{PRESS:1,ACTION_PRESS:2}},
    'expo-notifications':{getPermissionsAsync:async()=>({status:'denied'}),addPushTokenListener:removable,addNotificationReceivedListener:removable,addNotificationResponseReceivedListener:fn=>{sdkResponse=fn;return removable()},getLastNotificationResponseAsync:async()=>null,clearLastNotificationResponseAsync:noop,getPresentedNotificationsAsync:async()=>presented,setBadgeCountAsync:async count=>badges.push(count),getBadgeCountAsync:async()=>badges.at(-1)??0,dismissNotificationAsync:async id=>dismissed.push(id)},
    'react-native':{Platform:{OS:'ios'},AppState:{currentState:'active',addEventListener:removable},StyleSheet:{create:v=>v}},'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:0})},
    '@/lib/supabase':{getSupabase:()=>client,isSupabaseConfigured:true,nativeRealtimeTopic:v=>v},'@/lib/appRuntime':{appRuntime},'@/community/NativeCommunityBoundary':{useCommunityBinding:()=>({context})},
    '@/community/communityBindings':{isCurrentCommunity:()=>true,runCommunityOperation:(_c,fn)=>fn(),scopeMatchesInstallation:bindings.scopeMatchesInstallation,rememberedInstallation:()=>identity},
    '@/lib/notifications/config':{configureNativeNotifications:noop},'@/lib/notifications/registration':{bindCommunityRegistration:()=>registration,isNativeNotificationCredentialRejectedError:()=>false},
    '@/lib/notifications/androidPresenter':presenter,'@/lib/nativeAppBridge':{publishNativeNotificationRoute:url=>routes.push(url)},'@/lib/notifications/routes':load('src/lib/notifications/routes.ts',{'../appRuntime':{appRuntime}}),
    '@/lib/notifications/foregroundArbitration':{currentForegroundLifecycle:()=>active},'@/lib/notifications/androidResponses':{},'@/lib/notifications/richPolicy':{readRichBinding:()=>null},'@/lib/notifications/replyDraft':{}, './useRichNotificationPolicy':{useRichNotificationPolicy:()=>({clear:noopClear,change:noopClear})},'@/lib/notifications/actionLedger':load('src/lib/notifications/actionLedger.ts'),'@/lib/notifications/transportData':transport,'@/types/notification-envelope-v2':parser,'@/lib/notifications/registrationPipeline':{},'@/lib/notifications/badgeSynchronizer':load('src/lib/notifications/badgeSynchronizer.ts'),
    '@/lib/notifications/deliveredReadState':load('src/lib/notifications/deliveredReadState.ts'), '@/lib/notifications/badgeLifecycle':load('src/lib/notifications/badgeLifecycle.ts'), '@/lib/notifications/badgeDiagnostics':load('src/lib/notifications/badgeDiagnostics.ts'),
  });
  try{
    function Probe(){notifier=provider.useNativeNotifications();return null;}
    await React.act(async()=>{root.render(React.createElement(provider.NativeNotificationsProvider,null,React.createElement(Probe)));});
    const candidate={requestId:'33333333-3333-4333-8333-333333333333',userId:uid,eventId:'22222222-2222-4222-8222-222222222222',generation:3};
    assert.equal(await notifier.authorizeForeground(candidate),'wait','foreground WebView must wait for native account verification');
    const press={type:1,detail:{notification:{id:'apns-test',data:{body:data}},pressAction:{id:'default'}}};
    await React.act(async()=>{foreground(press);await Promise.resolve()});
    assert.equal(routes.length,0,'must wait for authenticated caller');
    await React.act(async()=>{authCallback('SIGNED_IN',session);});
    assert.deepEqual(routes,[route]);
    observation='system';
    assert.equal(await notifier.authorizeForeground(candidate),'system','system push already delivered/tapped before JS');
    assert.equal(grants.length,0,'tray or tap receipt rejects before server prepaint');
    observation='unknown';
    assert.equal(await notifier.authorizeForeground(candidate),'wait','push was dispatched but might still arrive');
    assert.deepEqual(grants.pop(),[candidate.eventId,false],'absence from tray grants no transfer');
    observation='suppressed';
    assert.equal(await notifier.authorizeForeground(candidate),'granted','actual native [] transfers exactly one display to the WebView');
    assert.deepEqual(grants.pop(),[candidate.eventId,true]);
    assert.equal(await notifier.authorizeForeground(candidate),'system','reopens cannot repaint a consumed event');
    let release;
    pauseObservation=new Promise(resolve=>{release=resolve});
    const pending=notifier.authorizeForeground(candidate);
    active.active=false; active.generation++; release();
    assert.equal(await pending,'wait','inactivation during native query cancels grant');
    active.active=true;active.generation++;
    assert.equal(await notifier.authorizeForeground(candidate),'wait','a stale JS generation cannot issue a claim');

    await React.act(async()=>{foreground(press);}); assert.equal(routes.length,1,'duplicate PRESS is consumed once');
    await React.act(async()=>{foreground({...press,detail:{...press.detail,notification:{id:'foreign',data:{body:{...data,communityScope:{...scope,projectRef:'foreign'}}}}}});});
    assert.equal(routes.length,1);
    await React.act(async()=>{sdkResponse({actionIdentifier:'default',notification:{request:{identifier:'expo-test',content:{data}}}});});
    assert.equal(routes.at(-1),route,'Expo direct-data path remains valid');
    // A committed room read missed by both realtime channels. Only the web
    // refresh hint arrives; the native provider must repair the tray as well.
    const unreadId='ef124281-774d-4900-a096-dcadb083abcd';
    const readGroupId='c1a28281-774d-4900-a096-dcadb083abce';
    const foreignId='c428f619-e9b8-4e79-9e49-1c1c3d780f50';
    function tray(id, body) { return {request:{identifier:id,content:{data:{body}}}}; }
    presented.push(tray('read-dm',data),
      tray('read-group',{...data,envelopeV2:{...envelope,type:'group_message',category:'general_chat',badgeCategory:'group',groupKey:'group:general',route:'/?view=chat',eventId:readGroupId,eventIds:[readGroupId]}}),
      tray('mixed-group',{...data,envelopeV2:{...envelope,eventIds:[envelope.eventId,unreadId]}}),
      tray('foreign-community',{envelopeV2:{...envelope,eventId:foreignId,eventIds:[foreignId]},communityScope:{...scope,projectRef:'foreign'}}));
    terminal.add(envelope.eventId); terminal.add(readGroupId);
    badgeTotal=1;
    await React.act(async()=>{await notifier.refreshBadge();});
    assert.deepEqual(dismissed,['read-dm','read-group']);
    assert.ok(queried.includes(unreadId) && !queried.includes(foreignId));
    assert.equal(badges.at(-1),1,'unread sibling remains on the canonical icon');
    terminal.add(unreadId); badgeTotal=0;
    await React.act(async()=>{await notifier.refreshBadge();});
    assert.ok(dismissed.includes('mixed-group') && !dismissed.includes('foreign-community'));
    assert.equal(badges.at(-1),0);
  }finally{await React.act(async()=>root.unmount());global.window=prior.window;global.document=prior.document;global.IS_REACT_ACT_ENVIRONMENT=prior.act;dom.window.close()}
});
