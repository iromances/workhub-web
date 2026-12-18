import shutil
from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlsplit
import json, mimetypes
dist=Path(__file__).resolve().parents[1] / 'dist'
Path('evidence').mkdir(exist_ok=True)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True,args=['--disable-background-networking','--disable-sync'])
 for role in ['none','read','review']:
    page=browser.new_page(viewport={'width':1360,'height':820},service_workers='block')
    page.set_default_timeout(30000)
    errors=[]
    calls=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script("localStorage.setItem('workhub_token','synthetic')")
    def route(r):
        u=urlsplit(r.request.url)
        if u.hostname!='127.0.0.1':return r.abort()
        path=u.path
        if not path.startswith('/api/'):
            file=dist/path[1:] if path.startswith('/assets/') else dist/'index.html'
            return r.fulfill(path=file,content_type=mimetypes.guess_type(file)[0] or 'text/plain')
        row=dict(id='item-1',version=4,objective='合成巡检',status='ACTIVE',reviewState='PENDING',scope=dict(businessLineCode='A',environmentCode='TEST'),window=dict(),assigneeAgentId='worker',reviewerAgentId='lead',requiredChecks=['FINAL_STATE'],attempts=[],activeArtifactId='v2',allowedActions=['reviews'] if role=='review' else [],artifacts=[dict(id='v'+str(n),version=n,hash=str(n)*64,gaps=[] if n==2 else ['FINAL_STATE'],snapshot=dict(checks={'FINAL_STATE':'PASS'} if n==2 else {},findingCount=0),decision=None if n==2 else 'RETURNED',reason='需核实') for n in [1,2]])
        data={'/api/auth/me':dict(userName=role,displayName=role,permissions=['agent:view','agent:task:operate'],roles=[]),
         '/api/agent-collaboration/capabilities':dict(enabled=role!='none',operate=role=='review',assistance=True),
         '/api/agent-collaboration/teams':dict(items=[],total=0),
         '/api/agent-collaboration/items/item-1':row,
         '/api/agent-collaboration/items':dict(items=[row],total=1),
         '/api/agents':dict(items=[],total=0),
         '/api/agents/options':dict(providers=[],scopes=[])}.get(path,dict(items=[],total=0))
        if r.request.method=='POST': calls.append((path,r.request.post_data_json))
        r.fulfill(json={'code':0,'message':'OK','data':data})
    page.route('**/*',route)
    root='http://127.0.0.1:31319/agents'
    page.goto(root)
    page.wait_for_selector(".header-actions")
    if role!="none": page.get_by_role("button",name="协作工作台").wait_for()
    page.wait_for_timeout(700)
    assert page.get_by_role("button",name="协作工作台").count()==int(role!='none'),page.locator("body").inner_text()
    page.goto(root+'/collaboration/items/item-1')
    page.wait_for_selector('.collab')
    page.wait_for_selector(".collab .el-empty" if role=="none" else ".collab .versions")
    print(role,page.locator('.collab').inner_text(),errors,flush=True)
    page.screenshot(path='evidence/'+role+'.png')
    if role=='none':assert '合成巡检' not in page.locator('.collab').inner_text()
    else:assert 'V2' in page.locator('.collab').inner_text()
    assert page.get_by_role('button',name='提交处理').count()==int(role=='review')
    if role=='review':
        page.locator('.collab textarea').fill('核对完整')
        page.get_by_role('button',name='提交处理').click()
        page.locator('.el-message-box__btns .el-button--primary').click()
        page.wait_for_timeout(1200)
        submitted=[v for k,v in calls if k.endswith('/reviews')]
        assert len(submitted)==1 and submitted[0]['artifactId']=='v2' and submitted[0]['expectedVersion']==4
        print('review submit',submitted)
    assert not errors
    page.close()
 browser.close()
