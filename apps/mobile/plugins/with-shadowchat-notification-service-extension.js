const {
  createRunOncePlugin,
  IOSConfig,
  withDangerousMod,
  withXcodeProject,
} = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

const sharedGroup = 'group.com.shadowchat.mobile.notifications';
const withExtension = (
  config,
  { targetName: TARGET_NAME, bundle: BUNDLE_IDENTIFIER, source: TEMPLATE_DIRECTORY, swift },
  streamlined
) => {
  config = withDangerousMod(config, [
    'ios',
    async (dangerousConfig) => {
      const platformRoot = path.resolve(dangerousConfig.modRequest.platformProjectRoot);
      const destination = path.resolve(platformRoot, TARGET_NAME);
      if (path.dirname(destination) !== platformRoot) {
        throw new Error('Unsafe notification service extension destination.');
      }
      const source = path.resolve(
        dangerousConfig.modRequest.projectRoot,
        'plugins',
        TEMPLATE_DIRECTORY
      );
      fs.rmSync(destination, { recursive: true, force: true });
      fs.cpSync(source, destination, { recursive: true });
      if (streamlined) {
        fs.copyFileSync(
          path.resolve(
            dangerousConfig.modRequest.projectRoot,
            'modules/shadowchat-notification-state/ios/ScopedNotificationPresentation.swift'
          ),
          path.join(destination, 'ScopedNotificationPresentation.swift')
        );
        fs.writeFileSync(
          path.join(destination, 'Notifications.entitlements'),
          require('@expo/plist').default.build({
            'com.apple.security.application-groups': [sharedGroup],
          })
        );
      }
      if (streamlined && TARGET_NAME === 'ShadowChatNotificationService') {
        fs.copyFileSync(
          path.resolve(
            dangerousConfig.modRequest.projectRoot,
            'plugins',
            'NotificationService.streamlined.swift'
          ),
          path.join(destination, 'NotificationService.swift')
        );
      }
      return dangerousConfig;
    },
  ]);

  return withXcodeProject(config, (xcodeConfig) => {
    const project = xcodeConfig.modResults;
    const existingTarget = IOSConfig.Target.getNativeTargets(project).find(
      ([, target]) => IOSConfig.XcodeUtils.unquote(target.name) === TARGET_NAME
    );

    // node-xcode only inserts dependencies into already existing PBX sections.
    project.hash.project.objects.PBXTargetDependency ??= {};
    project.hash.project.objects.PBXContainerItemProxy ??= {};
    const addedTarget = existingTarget
      ? { uuid: existingTarget[0], pbxNativeTarget: existingTarget[1] }
      : project.addTarget(TARGET_NAME, 'app_extension', TARGET_NAME, BUNDLE_IDENTIFIER);
    const targetId = addedTarget.uuid;
    if (!existingTarget) {
      project.addBuildPhase([], 'PBXSourcesBuildPhase', 'Sources', targetId);
      project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', targetId);
      project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', targetId);
    }
    IOSConfig.XcodeUtils.ensureGroupRecursively(project, TARGET_NAME);
    for (const file of streamlined ? [swift, 'ScopedNotificationPresentation.swift'] : [swift]) {
      const alreadyCompiled = addedTarget.pbxNativeTarget.buildPhases.some((phase) =>
        project.hash.project.objects.PBXSourcesBuildPhase[phase.value]?.files?.some(
          (ref) => ref.comment === file + ' in Sources'
        )
      );
      if (alreadyCompiled) continue;
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({
        filepath: `${TARGET_NAME}/${file}`,
        groupName: TARGET_NAME,
        project,
        targetUuid: targetId,
      });
    }

    const extensionConfigurations = IOSConfig.XcodeUtils.getBuildConfigurationsForListId(
      project,
      addedTarget.pbxNativeTarget.buildConfigurationList
    );
    const mainTarget = IOSConfig.XcodeUtils.getApplicationNativeTarget({
      project,
      projectName: xcodeConfig.modRequest.projectName,
    });
    if (
      !mainTarget.target.dependencies?.some(
        (dep) => project.hash.project.objects.PBXTargetDependency[dep.value]?.target === targetId
      )
    ) {
      project.addTargetDependency(mainTarget.uuid, [targetId]);
    }
    const mainConfigurations = new Map(
      IOSConfig.XcodeUtils.getBuildConfigurationsForListId(
        project,
        mainTarget.target.buildConfigurationList
      ).map(([, buildConfig]) => [IOSConfig.XcodeUtils.unquote(buildConfig.name), buildConfig])
    );

    for (const [, buildConfig] of extensionConfigurations) {
      const configurationName = IOSConfig.XcodeUtils.unquote(buildConfig.name);
      const mainBuildConfig = mainConfigurations.get(configurationName);
      Object.assign(buildConfig.buildSettings, {
        APPLICATION_EXTENSION_API_ONLY: 'YES',
        CLANG_ENABLE_MODULES: 'YES',
        CODE_SIGN_STYLE: 'Automatic',
        ...(streamlined
          ? { CODE_SIGN_ENTITLEMENTS: TARGET_NAME + '/Notifications.entitlements' }
          : {}),
        CURRENT_PROJECT_VERSION: String(xcodeConfig.ios?.buildNumber ?? '1'),
        GENERATE_INFOPLIST_FILE: 'NO',
        INFOPLIST_FILE: `${TARGET_NAME}/${TARGET_NAME}-Info.plist`,
        IPHONEOS_DEPLOYMENT_TARGET:
          mainBuildConfig?.buildSettings?.IPHONEOS_DEPLOYMENT_TARGET ??
          xcodeConfig.ios?.deploymentTarget ??
          '15.0',
        MARKETING_VERSION: String(xcodeConfig.version ?? '1.0.0'),
        PRODUCT_BUNDLE_IDENTIFIER: BUNDLE_IDENTIFIER,
        PRODUCT_NAME: `"${TARGET_NAME}"`,
        SKIP_INSTALL: 'YES',
        SWIFT_VERSION: '5.0',
        TARGETED_DEVICE_FAMILY: '"1,2"',
      });
    }

    return xcodeConfig;
  });
};

module.exports = createRunOncePlugin(
  (config) => {
    const streamlined = config.extra?.appEdition === 'streamlined';
    config = withExtension(
      config,
      {
        targetName: 'ShadowChatNotificationService',
        bundle: 'com.shadowchat.mobile.notification-service',
        source: 'notification-service-extension',
        swift: 'NotificationService.swift',
      },
      streamlined
    );
    return streamlined
      ? withExtension(
          config,
          {
            targetName: 'ShadowChatNotificationContent',
            bundle: 'com.shadowchat.mobile.notification-content',
            source: 'notification-content-extension',
            swift: 'NotificationViewController.swift',
          },
          true
        )
      : config;
  },
  'with-shadowchat-notification-service-extension',
  '1.0.0'
);
