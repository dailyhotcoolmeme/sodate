from pathlib import Path
import re,json
root=Path('/Users/ourmine/dev/sodate/docs/store-assets');src=root/'sogaetingmoa-sample-v6';p=root/'sogaetingmoa-store-2026-12-11'
base='/docs/store-assets/';outbase=base+p.name;shared=base+'sogaetingmoa-sample-v2/assets/'
names=['01-dating','02-filter','03-socialing','04-honsul','05-community']
def main(name):
 s=(src/(name+'.html')).read_text();s=s[s.index('<main'):]
 s=s.replace('../sogaetingmoa-sample-v2/assets/',shared).replace('assets/',base+'sogaetingmoa-sample-v6/assets/') if False else s
 s=re.sub(r'src="([^"]+)"',lambda m:'src="'+(shared+m[1].split('../sogaetingmoa-sample-v2/assets/')[-1] if m[1].startswith('../sogaetingmoa-sample-v2/assets/') else base+'sogaetingmoa-sample-v6/'+m[1])+'"',s)
 return s
phonepat=r'<div class="phone">.*?<div class="glass"></div></div>'
common='<meta charset="utf-8"><link rel="stylesheet" href="'+base+'sogaetingmoa-sample-v6/poster.css">'
for name in names:
 s=main(name);factor=1206/1290
 css=f'html,body{{width:1206px;height:2622px;overflow:hidden}}.poster{{height:{2622/factor}px;transform:scale({factor});transform-origin:top left}}'
 (p/'source'/('iphone-1206-'+name+'.html')).write_text(common+'<style>'+css+'</style>'+s)
 # Android: original MIT Devices.css Pixel frame with correct system navigation.
 im=re.search(r'<div class="screen"><img src="([^"]+)"',s)[1]
 device='<div class="android-phone"><div class="device device-google-pixel-6-pro device-black"><div class="device-frame"><div class="device-screen"><img class="ui-screen" src="'+im+'"><div class="android-system"><i class="back"></i><i class="home"></i><i class="recent"></i></div></div></div><div class="device-header"></div><div class="device-stripe"></div><div class="device-sensors"></div><div class="device-btns"></div><div class="device-power"></div></div></div>'
 android=re.sub(phonepat,device,s,flags=re.S)
 css='''html,body,.poster{width:1080px;height:1920px}.brand{width:210px;left:435px;top:50px}.headline{top:145px;font-size:82px;line-height:1.21;left:40px;right:40px;letter-spacing:-4px}.sub{top:375px;left:40px;right:40px;font-size:30px;line-height:1.6}.android-phone{position:absolute;left:212.76px;top:465px;width:654.48px;height:1396.44px;filter:drop-shadow(18px 28px 24px #29132238)}.android-phone .device{transform:scale(1.62);transform-origin:top left}.device-screen{overflow:hidden}.ui-screen{width:100%;height:100%;object-fit:cover;display:block}.android-system{position:absolute;left:0;right:0;bottom:0;height:24px;background:#F5F5F5;display:flex;align-items:center;justify-content:space-evenly}.android-system i{position:relative;display:block}.back{width:0;height:0;border-top:5px solid transparent;border-bottom:5px solid transparent;border-right:9px solid #727272}.home{width:10px;height:10px;border:1.4px solid #727272;border-radius:50%}.recent{width:9px;height:9px;border:1.4px solid #727272}.floating{left:73px;top:1160px;width:934px;border-width:9px;border-radius:24px;box-shadow:0 22px 38px #3e1c2b32}.filter .region-float{left:50px;top:900px;width:620px}.filter .age-float{left:73px;top:1370px;width:934px}.filter .color-block{top:1540px;height:380px}.community .post-float{top:1120px}.community .composer-float{top:1625px}'''
 (p/'source'/('android-'+name+'.html')).write_text(common+'<link rel="stylesheet" href="../assets/devices.css"><style>'+css+'</style>'+android)
 # Tablet screen assets are separately rendered at 1032x1376, never stretched phone captures.
 ipad=s
 screen={'01-dating':'dating','02-filter':'filter','03-socialing':'socialing','04-honsul':'honsul','05-community':'community'}[name]
 device='<div class="tablet-wrap"><div class="device device-ipad-pro"><div class="device-frame"><div class="device-screen"><img class="ui-screen" src="'+outbase+'/assets/ipad-'+screen+'-screen.png"></div></div><div class="device-btns"></div><div class="device-sensors"></div></div></div>'
 ipad=re.sub(phonepat,device,ipad,flags=re.S)
 for token,new in [('event-card.png','ipad-dating-zoom.png'),('region-block.png','ipad-region-zoom.png'),('age-block.png','ipad-age-zoom.png'),('socialing-zoom.png','ipad-socialing-zoom.png'),('honsul-zoom.png','ipad-honsul-zoom.png'),('community-zoom.png','ipad-community-zoom.png'),('composer-zoom.png','ipad-composer-zoom.png')]:
  ipad=re.sub(r'src="[^"]*/'+re.escape(token)+'"','src="'+outbase+'/assets/'+new+'"',ipad)
 css='''html,body,.poster{width:2064px;height:2752px}.brand{left:857px;top:88px;width:350px}.headline{left:100px;right:100px;top:230px;font-size:140px;line-height:1.25}.sub{top:630px;left:100px;right:100px;font-size:44px;line-height:1.6}.tablet-wrap{position:absolute;left:332px;top:810px;width:1400px;height:1821.667px;filter:drop-shadow(20px 38px 28px #29132238)}.tablet-wrap .device{transform:scale(2.5);transform-origin:top left}.device-ipad-pro,.device-ipad-pro .device-frame{height:728.667px}.device-ipad-pro .device-screen{height:674.667px}.device-screen{overflow:hidden}.ui-screen{display:block;width:100%;height:100%;object-fit:contain}.floating{left:262px;top:1750px;width:1540px;border-width:14px;border-radius:32px}.filter .region-float{left:160px;top:1560px;width:1350px}.filter .age-float{left:442px;top:2180px;width:1460px}.filter .color-block{top:2260px;height:492px}.community .post-float{top:1710px}.community .composer-float{top:2360px}'''
 (p/'source'/('ipad-'+name+'.html')).write_text(common+'<link rel="stylesheet" href="../assets/devices.css"><style>'+css+'</style>'+ipad)
feature=common+'''<style>html,body,.poster{width:1024px;height:500px}.brand{width:180px;left:422px;top:28px}.headline{left:50px;right:50px;top:100px;font-size:52px;line-height:1.2;letter-spacing:-2px}.sub{top:244px;left:50px;right:50px;font-size:19px;line-height:1.5}.floating{left:232px;top:304px;width:560px;border-width:7px;border-radius:16px;box-shadow:0 12px 24px #3e1c2b22}</style><main class="poster hero"><img class="brand" src="'''+shared+'''logo-dating-wordmark.png"><h1 class="headline"><span>소개팅 일정,</span><span>한 번에 모아보기</span></h1><p class="sub">여러 업체의 일정을 한 화면에서</p><img class="floating" src="'''+shared+'''event-card.png"></main>'''
(p/'source'/'play-feature-graphic.html').write_text(feature)
(p/'export-plan.json').write_text(json.dumps({'source_approved':'sogaetingmoa-sample-v6','pages':names,'sets':{'iphone-1290x2796':[1290,2796],'iphone-1206x2622':[1206,2622],'android-1080x1920':[1080,1920],'ipad-2064x2752':[2064,2752]},'feature_graphic':[1024,500],'official_sources':['https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/','https://support.google.com/googleplay/android-developer/answer/9866151?hl=en'],'ipad_source_viewport':[1032,1376],'device_css_source':'https://github.com/picturepan2/devices.css','native_build_created':False,'console_upload_performed':False,'review_submitted':False,'production_released':False},ensure_ascii=False,indent=2)+'\n')
print('15 responsive layouts + feature graphic prepared')
