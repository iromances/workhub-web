import shutil
"""仅供 CollaborationMysqlTest 启动。静态资源取本地构建，协作请求全部发往本机 Tomcat。"""
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
import sys,mimetypes
port,key,user,token,team=sys.stdin.readline().strip().split()
root='http://127.0.0.1:'+str(int(port))
dist=Path(__file__).resolve().parents[1]/'dist'
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True,args=['--disable-background-networking','--disable-sync'])
    page=browser.new_page(viewport={'width':1400,'height':980},service_workers='block')
    page.set_default_timeout(30000)
    page.add_init_script("localStorage.setItem('workhub_token','"+token+"')")
    def intercept(route):
        u=urlsplit(route.request.url)
        if not route.request.url.startswith(root+'/'):return route.abort()
        if u.path.startswith('/api/agent-collaboration/'):return route.continue_()
        if u.path.startswith('/api/'):
            data=dict(userName=user,displayName='合成复查员',permissions=['demand:ticket:view','agent:view','agent:task:operate'],roles=[]) if u.path=='/api/auth/me' else {}
            return route.fulfill(json={'code':0,'data':data})
        file=dist/u.path[1:] if u.path.startswith('/assets/') else dist/'index.html'
        return route.fulfill(path=file,content_type=mimetypes.guess_type(file)[0] or 'text/plain')
    page.route('**/*',intercept)
    import time,datetime,hashlib
    print('dist',hashlib.sha256((dist/'index.html').read_bytes()).hexdigest(),flush=True)
    started=time.monotonic()
    requests={}
    def log(*data):
        print(datetime.datetime.now(datetime.timezone.utc).isoformat(),int((time.monotonic()-started)*1000),*data,flush=True)
    def track(req):
        if '/api/agent-collaboration/' in req.url:
            requests[req]=time.monotonic()
            log('SEND',req.method,req.url)
    def response(res):
        if res.request in requests:
            log('HTTP',res.status,res.url,'ms',round(1000*(time.monotonic()-requests[res.request])))
    page.on('request',track)
    page.on('response',response)
    page.on('requestfailed',lambda r:log('FAILED',r.url,r.failure))
    page.on('pageerror',lambda e: log('JS',str(e)[:100]))
    def visit(path):
        url=root+'/agents/collaboration'+path
        start=time.monotonic()
        def left():
            return max(1,30000-int((time.monotonic()-start)*1000))
        target=path or '/overview'
        log('NAV',url,'target',target)
        with page.expect_response(lambda r:urlsplit(r.url).path=='/api/agent-collaboration'+target,timeout=left()) as response:
            page.goto(url,wait_until='domcontentloaded',timeout=left())
            log('DOM',page.url)
        res=response.value
        assert page.url==url
        assert res.status==(400 if bad else 200),res.status
        if not bad:
            assert res.json()['code']==0
        if path=='/digests':
            assert res.json()['data']['total']==2 and all(x['teamId']==team for x in res.json()['data']['items'])
        selector='.collab .el-alert' if bad else '.versions article:nth-child(2)' if path.startswith('/items/') else '.collab article' if path else '.progress button strong'
        if bad:page.get_by_text('无法读取',exact=False).first.wait_for(timeout=left())
        elif path=='/digests':page.locator(selector).filter(has_text='库存中心').first.wait_for(timeout=left())
        else:page.locator(selector).first.wait_for(timeout=left())
        page.locator('.collab .el-loading-mask').first.wait_for(state='hidden',timeout=left())
        elapsed=int(1000*(time.monotonic()-start))
        log('READY',page.url,selector,'nav_ms',elapsed)
        assert elapsed<=30000
    bad=False
    visit('')
    assert page.locator('.progress button strong').all_inner_texts()==['4','2','1','2','2']
    page.screenshot(path='target/319-overview.png',full_page=True)
    with page.expect_response(lambda r:'metric=risk' in r.url) as filtered:
        page.locator('.progress button').last.click()
    assert filtered.value.json()['data']['total']==2
    page.wait_for_load_state('networkidle')
    assert page.locator('.collab .el-table__body tbody tr').count()==2
    print('C07 overview due=4 delivered=2 pending=1 missing=2 risk=2 drilldown=2',flush=True)
    visit('/digests')
    assert '库存中心' in page.locator('.collab').inner_text() and '订单退款' in page.locator('.collab').inner_text()
    page.screenshot(path='target/319-digests.png',full_page=True)
    assert '责任人 林悦' in page.locator('.collab').inner_text() and '检查失败 B' in page.locator('.collab').inner_text() and '责任人 周霖' in page.locator('.collab').inner_text()
    assert '相比，实交' in page.locator('.collab').inner_text() and 'V2' in page.locator('.collab').inner_text()
    log('ASSERT digest authorized team, 库存中心 + 订单退款')
    def empty_range(route):
        route.continue_(url=root+'/api/agent-collaboration/overview?from=2025-01-01T00:00:00Z&to=2025-01-02T00:00:00Z')
    page.route('**/api/agent-collaboration/overview*',empty_range)
    visit('')
    assert '未启用巡检计划' in page.locator('.collab').inner_text() and '本期零应交' not in page.locator('.collab').inner_text()
    assert page.locator('.progress button strong').all_inner_texts()==['0']*5
    assert '当前范围无事项' in page.locator('.collab').inner_text()
    page.screenshot(path='target/319-empty.png')
    page.unroute('**/api/agent-collaboration/overview*',empty_range)
    def bad_range(route):
        route.continue_(url=root+'/api/agent-collaboration/overview?from=2026-12-20T00:00:00Z&to=2026-12-01T00:00:00Z')
    bad=True
    page.route('**/api/agent-collaboration/overview*',bad_range)
    visit('')
    assert '无法读取' in page.locator('.collab').inner_text() and page.locator('.progress').count()==0
    page.screenshot(path='target/319-failure.png')
    page.unroute('**/api/agent-collaboration/overview*',bad_range)
    bad=False
    visit('')
    page.get_by_role('button',name='专项派工').click()
    dialog=page.get_by_role('dialog',name='专项派工')
    assert dialog.get_by_role('radio',name='普通').is_checked()
    dialog.get_by_text('高',exact=True).click()
    assert dialog.get_by_role('radio',name='高').is_checked()
    dialog.get_by_role('button',name='关闭此对话框').click()
    dialog.wait_for(state='hidden')
    page.get_by_role('link',name='收件箱',exact=True).click()
    notice=page.get_by_role('link',name='已使用审批授权',exact=True)
    notice.wait_for()
    page.locator('.collab .el-loading-mask').first.wait_for(state='hidden')
    with page.expect_response(lambda r:urlsplit(r.url).path=='/api/agent-collaboration/inbox' and r.request.method=='GET') as pending:
        page.get_by_text('仅待办理',exact=True).click()
    assert pending.value.status==200 and pending.value.json()['code']==0
    notice.wait_for(state='hidden')
    review=page.locator('.collab article').filter(has_text='成果待复查')
    review.wait_for()
    assert review.count()==1 and review.locator('a').first.get_attribute('href').endswith('/'+key)
    assert '已使用审批授权' not in page.locator('.collab').inner_text()
    review.get_by_role('button',name='标为已读').click()
    page.locator('.collab article').filter(has_text='待办理 · 已读').filter(has_text='成果待复查').wait_for()
    page.set_viewport_size({'width':1400,'height':1660})
    visit('/items/'+key)
    page.wait_for_selector('.versions article:nth-child(2)')
    assert 'V1' in page.locator('.versions').inner_text()
    assert 'V2' in page.locator('.versions').inner_text()
    page.locator('.collab textarea').last.fill('合成复查通过')
    page.screenshot(path='target/319-before.png',full_page=True)
    page.get_by_role('button',name='提交处理').click()
    page.get_by_text('复查 · 通过当前版',exact=False).wait_for()
    with page.expect_response(lambda r:r.url.endswith('/reviews')) as result:
        page.locator('.el-message-box__btns .el-button--primary').click()
    assert result.value.status==200 and result.value.json()['data']['status']=='ACCEPTED'
    page.get_by_text('已验收',exact=False).first.wait_for()
    assert '检查失败' in page.locator('.collab').inner_text()
    assert '工单跟进中' in page.locator('.collab').inner_text()
    assert page.locator('.collab a[href*="ticketId="]').count()==1
    page.locator('.collab .el-loading-mask').first.wait_for(state='hidden')
    page.set_viewport_size({'width':1400,'height':1080})
    page.screenshot(path='target/319-after.png',full_page=True)
    for title,path in [('收件箱','assists'),('企业治理','samples')]:
        with page.expect_response(lambda r:urlsplit(r.url).path=='/api/agent-collaboration/'+path and r.request.method=='GET') as response:
            page.get_by_role('link',name=title,exact=True).click()
        assert response.value.status==200 and response.value.json()['code']==0
        batch=response.value.json()['data']
        assert batch['page']==1 and batch['size']==20 and len(batch['items'])==min(batch['total'],20)
        page.wait_for_load_state('networkidle')
        assert '无法读取当前数据' not in page.locator('.collab').inner_text()
        page.locator('.collab .el-loading-mask').first.wait_for(state='hidden')
        page.screenshot(path='target/319-'+path+'.png',full_page=True)
        if path=='assists':
            assert '待办理 · 已读' not in page.locator('.collab').inner_text()
            page.get_by_role('button',name='接受并派工').click()
            for label,value in [('填写处理原因','合成授权交接'),('员工 ID','周霖')]:
                dialog=page.locator('.el-message-box').filter(has_text=label)
                dialog.locator('input').fill(value)
                dialog.locator('.el-message-box__btns .el-button--primary').click()
                dialog.wait_for(state='hidden')
            with page.expect_response(lambda r:r.url.endswith('/decisions')) as decision:
                page.locator('.el-message-box').filter(has_text='接受申请并创建一个子事项').locator('.el-message-box__btns .el-button--primary').click()
            assert decision.value.status==200 and decision.value.json()['data']['status']=='ACCEPT',decision.value.text()
            page.wait_for_load_state('networkidle')
        else:
            page.locator('.collab article:visible').filter(has_text='跨团队协助').first.wait_for()
            with page.expect_response(lambda r:r.url.endswith('/teams?size=100&mine=true')) as teams:
                page.get_by_role('button',name='刷新',exact=True).click()
            name=next(t['name'] for t in teams.value.json()['data']['items'] if t['id']==team)
            page.locator('.changes .el-select').first.click()
            page.locator('.el-select-dropdown__item:visible').filter(has_text=name).first.click()
            page.get_by_placeholder('IANA 时区').fill('Asia/Tokyo')
            page.get_by_placeholder('申请或审批理由').fill('合成组织时区校正')
            page.get_by_role('button',name='提交治理申请').click()
            with page.expect_response(lambda r:r.url.endswith('/changes') and r.request.method=='POST') as change:
                page.locator('.el-message-box__btns .el-button--primary').click()
            assert change.value.status==200 and change.value.json()['data']['status']=='PENDING',change.value.text()
            page.locator('.changes article').filter(has_text='Asia/Tokyo').first.wait_for()
            page.locator('.collab .el-loading-mask').first.wait_for(state='hidden')
            page.locator('.changes').scroll_into_view_if_needed()
            page.locator('.el-message-box:visible').first.wait_for(state='hidden')
            page.locator('.changes article').filter(has_text='待审批').first.wait_for()
            page.screenshot(path='target/319-changes.png',full_page=True,animations='disabled')
            page.get_by_role('button',name='导出 CSV').click()
            with page.expect_download() as download:
                page.locator('.el-message-box__btns .el-button--primary').click()
            assert b'trace_id' in download.value.path().read_bytes()
            print('C19 export audit CSV OK',flush=True)
    browser.close()
