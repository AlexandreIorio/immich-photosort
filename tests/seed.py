"""Seed only the disposable Compose project on loopback."""
import requests, subprocess
base = 'http://127.0.0.1:32883/api'
password = 'DisposableTest!2026'
def call(method, path, user=None, **args):
    headers = {'Authorization':'Bearer '+user['accessToken']} if user else {}
    r = requests.request(method,base+path,headers=headers,timeout=20,**args)
    if not r.ok:
        print(path,r.status_code,r.text[:180])
        r.raise_for_status()
    return r.json() if r.content else None

users=[]
for name in ['Julien','Marie','Paul','Lea']:
    data = dict(email=name.lower()+'@example.org',password=password)
    if not users:
        if not requests.get(base+'/server/config').json()['isInitialized']:
            call('POST','/auth/admin-sign-up',json=dict(name=name,**data))
    elif not any(x['email']==data['email'] for x in call('GET','/admin/users',users[0])):
        call('POST','/admin/users',users[0],json=dict(name=name,shouldChangePassword=False,**data))
    if not users:
        admin=call('POST','/auth/login',json=data)
        if admin['shouldChangePassword']:
            call('POST','/auth/change-password',admin,json=dict(password=password,newPassword=password+'new'))
            call('POST','/auth/change-password',admin,json=dict(password=password+'new',newPassword=password))
    users.append(call('POST','/auth/login',json=data))
j,m,p,l=users
ids=[]
for i,color in enumerate(['gold','orange','orchid','cyan','navy','purple']):
    image=subprocess.check_output(['magick','-size','600x400','gradient:'+color+'-white','jpg:-'])
    date=f'2026-01-02T03:04:0{i}.000Z'
    ids.append(call('POST','/assets',m if i==4 else j,files={'assetData':(color+'.jpg',image,'image/jpeg')},data=dict(fileCreatedAt=date,fileModifiedAt=date,isFavorite=str(i==0).lower()))['id'])
albums=call('GET','/albums',j)
for name,assets in [('Vacation',ids),('Family',ids[:2]),('Weekend',ids[1:3]),('Private',[ids[0]])]:
    if any(a['albumName']==name for a in albums):continue
    roles=[] if name=='Private' else [dict(userId=u['userId'],role='viewer' if u==l else 'editor') for u in users[1:]]
    call('POST','/albums',j,json=dict(albumName=name,assetIds=assets,albumUsers=roles))
for user in [j,m,l]:
    a=next(a for a in call('GET','/albums',user) if a['albumName']=='Vacation')
    params=dict(albumId=a['id'],withStacked='false',withCoordinates='true')
    periods=call('GET','/timeline/buckets',user,params=params)
    print(user['name'],a['assetCount'],periods,[x['role'] for x in a['albumUsers']])
    for period in periods:
        b=call('GET','/timeline/bucket',user,params=dict(timeBucket=period['timeBucket'],**params))
        print(len(b['id']),b['fileCreatedAt'][0],b['isFavorite'])
vacation=next(a for a in call('GET','/albums',m) if a['albumName']=='Vacation')
call('PUT','/albums/'+vacation['id']+'/assets',m,json={'ids':[ids[4]]})
