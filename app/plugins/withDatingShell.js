const {
  withAndroidManifest,
  withAndroidStyles,
  AndroidConfig,
  withEntitlementsPlist,
  withInfoPlist,
} = require('expo/config-plugins')

// Keep direct-device builds and future native rebuilds consistent with the approved single-home app.
module.exports = function withDatingShell(config) {
  config = withInfoPlist(config, (mod) => {
    for (const key of Object.keys(mod.modResults)) {
      if (/^NS(Photo|Location|UserTracking|Camera|Microphone)/.test(key))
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
    mod.modResults = AndroidConfig.Styles.assignStylesValue(mod.modResults, {
      add: true,
      parent: AndroidConfig.Styles.getAppThemeGroup(),
      name: 'android:navigationBarDividerColor',
      value: '@android:color/transparent',
    })
    return mod
  })
  return withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application[0]
    const flags = [
      'firebase_messaging_auto_init_enabled',
      'firebase_analytics_collection_enabled',
      'google_analytics_adid_collection_enabled',
    ]
    app['meta-data'] = (app['meta-data'] || []).filter(
      (x) => !flags.includes(x.$['android:name']),
    )
    for (const name of flags)
      app['meta-data'].push({
        $: { 'android:name': name, 'android:value': 'false' },
      })
    app.provider = (app.provider || []).filter(
      (x) =>
        x.$['android:name'] !==
        'com.google.android.gms.ads.MobileAdsInitProvider',
    )
    app.provider.push({
      $: {
        'android:name': 'com.google.android.gms.ads.MobileAdsInitProvider',
        'tools:node': 'remove',
      },
    })
    return mod
  })
}
