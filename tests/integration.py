"""Integration checks against tests/immich.yml and a fresh PhotoSort database."""
import requests
from time import sleep
root='http://127.0.0.1:32890/api/'
def login(name):
    c=requests.Session()
    c.headers.update({'X-Requested-With':'XMLHttpRequest'})
    data=dict(email=name+'@example.org',password='DisposableTest!2026')
    c.post(root+'login',json=data).raise_for_status()
    return c

m,j,l=[login(n) for n in ['marie','julien','lea']]
a=next(a for a in m.get(root+'albums').json() if a['name']=='Vacation')
aid=a['id']
rows=m.get(root+'album/'+aid).json()['rows']
uid=j.get(root+'me').json()['user']
r=next(x for x in rows if x['ownerId']==uid)
immich='http://127.0.0.1:32883/api/'
auth=requests.post(immich+'auth/login',json={'email':'julien@example.org','password':'DisposableTest!2026'}).json()
assert uid==auth['userId'] and auth['isAdmin'] and auth['shouldChangePassword']
headers={'Authorization':'Bearer '+auth['accessToken']}
# Unlike the initial administrator, a new member must change their temporary password.
temporary=dict(email='first-login@example.org',password='DisposableTest!2026')
if not any(u['email']==temporary['email'] for u in requests.get(immich+'admin/users',headers=headers).json()):
    requests.post(immich+'admin/users',headers=headers,json=dict(name='First login',shouldChangePassword=True,**temporary)).raise_for_status()
blocked=requests.post(root+'login',headers={'X-Requested-With':'XMLHttpRequest'},json=temporary)
assert blocked.status_code==400 and blocked.json()=={'error':'password'} and 'ps' not in blocked.cookies
raw=requests.post(immich+'api-keys',headers=headers,json=dict(name='test',permissions=['asset.delete','asset.read'])).json()
data=dict(consent=True,secret=raw['secret'])
assert not m.post(root+'key/import',json=data).ok
assert 'warning' in j.post(root+'key/import',json=data).json()
requests.delete(immich+'api-keys/'+raw['id'],headers=headers).raise_for_status()
assert 'Private' not in m.get(root+'info/'+r['id']).json()['albums']
def action(c,mode,rev):
    response=c.post(root+'action/'+aid+'/'+mode,json={'items':[dict(id=r['id'],rev=rev,value='reject')]})
    print(mode,response.status_code,response.text[:90])
    return response
def mark():
    return m.post(root+'sync/'+aid,json=dict(tab='00000000-0000-0000-0000-000000000001',owners=[])).json()['marks'].get(r['id'])
assert action(l,'edit',0).status_code==403
rev=action(m,'edit',mark()['rev'] or 0).json()[0]
assert action(j,'edit',0).status_code==409
action(m,'mine',rev).raise_for_status()
assert mark()['result']=='missing'
key=j.post(root+'key/generate',json={'consent':True})
print('key',key.status_code,key.text[:90])
key.raise_for_status()
j.post(root+'key/rotate',json={'consent':True}).raise_for_status()
sleep(2)
assert mark()['result']=='missing'
action(m,'mine',mark()['rev']).raise_for_status()
sleep(3)
print(mark())
assert mark() is None
j.post(root+'key/revoke',json={'consent':True}).raise_for_status()
assert requests.get(immich+'assets/'+r['id'],headers=headers).json()['isTrashed']
requests.post(immich+'trash/restore/assets',headers=headers,json=dict(ids=[r['id']])).raise_for_status()
j.get(root+'album/'+aid).raise_for_status()
assert mark()['value'] is None
