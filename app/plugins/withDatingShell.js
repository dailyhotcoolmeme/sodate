const {
  withAndroidManifest,
  withAndroidStyles,
  AndroidConfig,
  withEntitlementsPlist,
  withInfoPlist,
  withMainApplication,
  withMainActivity,
  withAppDelegate,
  withDangerousMod,
  withGradleProperties,
  withAppBuildGradle,
  withProjectBuildGradle,
} = require('expo/config-plugins')

// Keep this plugin first in app.json: its mod overrides must run after the Expo splash mods.
// Keep direct-device builds and future native rebuilds consistent with the approved single-home app.
module.exports = function withDatingShell(config) {
  config = withGradleProperties(config, (mod) => {
    mod.modResults = mod.modResults.filter((entry) => entry.key !== 'android.extraMavenRepos')
    return mod
  })
  config = withAppBuildGradle(config, (mod) => {
    mod.modResults.contents = mod.modResults.contents.replace(/^apply plugin: ['"]com\.google\.gms\.google-services['"]\s*$/gm, '')
    return mod
  })
  config = withProjectBuildGradle(config, (mod) => {
    mod.modResults.contents = mod.modResults.contents.replace(/^\s*classpath ['"]com\.google\.gms:google-services:[^'"]+['"]\s*$/gm, '')
    return mod
  })
  config = withDangerousMod(config, [
    'android',
    async (mod) => {
      const fs = require('fs')
      const path = require('path')
      const target = path.join(
        mod.modRequest.platformProjectRoot,
        'app/src/main/res/drawable-nodpi',
      )
      fs.mkdirSync(target, { recursive: true })
      fs.copyFileSync(
        path.join(
          mod.modRequest.projectRoot,
          'assets/logo-dating-wordmark.png',
        ),
        path.join(target, 'dating_splash_wordmark.png'),
      )
      return mod
    },
  ])
  config = withMainActivity(config, (mod) => {
    mod.modResults.contents = mod.modResults.contents
      .replace(
        'SplashScreenManager.registerOnActivity(this)',
        '// Native horizontal wordmark cover replaces the system icon mask.',
      )
      .replace(
        '    // setTheme(R.style.AppTheme);',
        '    setTheme(R.style.AppTheme);',
      )
    if (
      !mod.modResults.contents.includes(
        'DatingSplash.show(this, R.drawable.dating_splash_wordmark)',
      )
    )
      mod.modResults.contents = mod.modResults.contents.replace(
        '    super.onCreate(null)',
        '    super.onCreate(null)\n    expo.modules.datingappearance.DatingSplash.show(this, R.drawable.dating_splash_wordmark)',
      )
    return mod
  })
  config = withMainApplication(config, (mod) => {
    const marker = '// dating-saved-appearance'
    if (!mod.modResults.contents.includes(marker))
      mod.modResults.contents = mod.modResults.contents.replace(
        '    super.onCreate()',
        `    super.onCreate()
    ${marker}
    when (getSharedPreferences("sodate_appearance", MODE_PRIVATE).getString("theme", null)) {
      "dark" -> androidx.appcompat.app.AppCompatDelegate.setDefaultNightMode(androidx.appcompat.app.AppCompatDelegate.MODE_NIGHT_YES)
      "light" -> androidx.appcompat.app.AppCompatDelegate.setDefaultNightMode(androidx.appcompat.app.AppCompatDelegate.MODE_NIGHT_NO)
    }`,
      )
    return mod
  })
  config = withAppDelegate(config, (mod) => {
    const marker = '// dating-saved-appearance'
    if (!mod.modResults.contents.includes(marker))
      mod.modResults.contents = mod.modResults.contents.replace(
        '    window = UIWindow(frame: UIScreen.main.bounds)',
        `    window = UIWindow(frame: UIScreen.main.bounds)
    ${marker}
    if let theme = UserDefaults.standard.string(forKey: "sodateAppearance") {
      window?.overrideUserInterfaceStyle = theme == "dark" ? .dark : .light
    }`,
      )
    return mod
  })
  config = withInfoPlist(config, (mod) => {
    // Preserve AdMob app ID and attribution settings supplied by its plugin.
    for (const key of Object.keys(mod.modResults)) {
      if (/^NS(Photo|Location|Camera|Microphone)/.test(key))
        delete mod.modResults[key]
    }
    delete mod.modResults.UIBackgroundModes
    return mod
  })
  config = withEntitlementsPlist(config, (mod) => {
    delete mod.modResults['aps-environment']
    return mod
  })
  config = withAndroidStyles(config, (mod) => {
    for (const [name, value] of [
      ['android:windowIsTranslucent', 'true'],
      ['android:windowDisablePreview', 'true'],
    ])
      mod.modResults = AndroidConfig.Styles.assignStylesValue(mod.modResults, {
        add: true,
        parent: { name: 'Theme.App.SplashScreen' },
        name,
        value,
      })
    mod.modResults = AndroidConfig.Styles.assignStylesValue(mod.modResults, {
      add: true,
      parent: AndroidConfig.Styles.getAppThemeGroup(),
      name: 'android:navigationBarDividerColor',
      value: '@android:color/transparent',
    })
    return mod
  })
  return withAndroidManifest(config, (mod) => {
    // prebuild reuses native folders: remove stale removal markers left by slimming.
    const advertisingPermissions = new Set([
      'com.google.android.gms.permission.AD_ID',
      'android.permission.ACCESS_ADSERVICES_AD_ID',
      'android.permission.ACCESS_ADSERVICES_ATTRIBUTION',
      'android.permission.ACCESS_ADSERVICES_TOPICS',
    ])
    mod.modResults.manifest['uses-permission'] = (mod.modResults.manifest['uses-permission'] || []).filter(
      (entry) => !(advertisingPermissions.has(entry.$['android:name']) && entry.$['tools:node'] === 'remove'),
    )
    const app = mod.modResults.manifest.application[0]
    app['meta-data'] = (app['meta-data'] || []).filter(
      (x) => !/^(com\.naver\.|firebase_|google_analytics_|expo\.modules\.notifications)/.test(x.$['android:name']),
    )
    return mod
  })
}
