import shutil
"""仅供 CollaborationMysqlTest 启动。静态资源取本地构建，协作请求全部发往本机 Tomcat。"""
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
import sys,mimetypes,json
cfg=json.loads(sys.stdin.readline())
port,user,token,stage,item,employee=[cfg[k] for k in ['port','user','token','stage','item','employee']]
number=str(cfg['number'])
root='http://127.0.0.1:'+str(int(port))
dist=Path(__file__).resolve().parents[1]/'dist'
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True,args=['--disable-background-networking','--disable-sync'])
    page=browser.new_page(viewport={'width':1400,'height':980},service_workers='block')
    page.set_default_timeout(10000)
    page.add_init_script("localStorage.setItem('workhub_token','"+token+"')")
    def intercept(route):
        u=urlsplit(route.request.url)
        if not route.request.url.startswith(root+'/'):return route.abort()
        if u.path.startswith(('/api/agent-collaboration/','/api/iteration-tickets')):return route.continue_()
        if u.path.startswith('/api/'):
            data=dict(userName=user,displayName='合成复查员',permissions=['demand:ticket:view','demand:ticket:operate','agent:view','agent:task:operate'],roles=[]) if u.path=='/api/auth/me' else {}
            return route.fulfill(json={'code':0,'data':data})
        file=dist/u.path[1:] if u.path.startswith('/assets/') else dist/'index.html'
        return route.fulfill(path=file,content_type=mimetypes.guess_type(file)[0] or 'text/plain')
    page.route('**/*',intercept)
    page.on('response',lambda r:print(r.status,r.request.method,r.url,flush=True) if '/api/' in r.url else None)

    def shot(name):
        page.screenshot(path='target/319-ticket-'+name+'.png')
    page.on('pageerror',lambda e:print(str(e)[:130],flush=True))
    page.goto(root+'/demands/tickets?ticketId='+number,wait_until='networkidle')
    shot('open-'+stage)
    drawer=page.locator('.drawer-body').first
    drawer.wait_for()
    if stage in ['ACCEPT_PASS','ACCEPT_REJECT','TAKEOVER','VERIFY_RESULT']:
        links=drawer.locator('a[href*="/collaboration/items/"]')
        assert links.count()>=3
        labels=links.all_inner_texts()
        assert any(label.startswith('研发交付') for label in labels)
        assert any(label.startswith('测试核查') for label in labels)
        if stage in ['ACCEPT_PASS','VERIFY_RESULT']:
            assert '证据已失效' in drawer.inner_text()
            assert sum(label.startswith('测试核查') for label in labels)==2
        if stage=='VERIFY_RESULT':
            assert '上线后核查' in drawer.locator('a[href$="'+item+'"]').first.inner_text()
            browser.close()
            sys.exit()
        if stage=='TAKEOVER':
            drawer.locator('a[href$="'+item+'"]').first.click()
            page.locator('.collab textarea').last.fill('责任人接管未结风险')
            page.get_by_role('button',name='提交处理').click()
            with page.expect_response(lambda r:r.url.endswith('/takeover')) as response:
                page.locator('.el-message-box__btns .el-button--primary').click()
            assert response.value.status==200
            page.wait_for_load_state('networkidle')
            shot('takeover')
            page.get_by_role('link',name='关联工单',exact=False).first.click()
            drawer.wait_for()
            print('C11c takeover and ticket backlink OK',flush=True)
            browser.close()
            sys.exit()
    else:
        assert drawer.locator('a[href*="/collaboration/items/"]').count()==0
    title=dict(START_DEV='开始开发',TEST_PASS='测试通过',ACCEPT_REJECT='验收打回',ACCEPT_PASS='验收通过')[stage]
    drawer.get_by_role('button',name=title,exact=True).click()
    dialog=page.locator('.el-dialog:visible')
    dialog.wait_for()
    if stage in ['START_DEV','TEST_PASS']:
        switch=dialog.locator('.el-switch').first
        assert 'is-checked' not in switch.get_attribute('class')
        if stage=='START_DEV':dialog.get_by_placeholder('如 fix/tk-12-elk-running',exact=False).fill('demo')
        else:
            conclusion=dialog.get_by_placeholder('测试范围、回归用例与验证结论')
            assert not conclusion.input_value()
            conclusion.fill('核查两个仓库，订单对账用例已验证')
        switch.click()
        sel=dialog.locator('.el-select').last
        sel.click()
        sel.locator('input').first.fill(employee)
        page.locator('.el-select-dropdown__item:visible').filter(has_text=employee).first.click()
    elif stage=='ACCEPT_REJECT':
        dialog.get_by_placeholder('请填写原因（写入流转日志）').fill('交付版本变化，退回研发重新核查')
    else:
        conclusion=dialog.get_by_placeholder('业务或产品验收确认意见')
        assert not conclusion.input_value()
        conclusion.fill('合成核查意见，停留待上线')
    shot('dialog-'+stage)
    with page.expect_response(lambda r:r.url.endswith('/transition')) as result:
        dialog.get_by_role('button',name='确认执行').click()
    print('C11 UI',stage,'HTTP',result.value.status,flush=True)
    assert result.value.status==200 and result.value.json()['code']==0
    assert result.value.json()['data']['status']==dict(START_DEV='DEVELOPING',TEST_PASS='PENDING_ACCEPTANCE',ACCEPT_REJECT='DEVELOPING',ACCEPT_PASS='PENDING_RELEASE')[stage]
    browser.close()
