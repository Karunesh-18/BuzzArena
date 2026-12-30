# Optional UI smoke test against a fresh, disposable test server.
# Requires Python playwright and an installed Chromium browser.
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
base = os.environ.get("BUZZ_TEST_URL", "http://127.0.0.1:3034")
screens = Path(os.environ.get("BUZZ_SCREENSHOTS", "test-screenshots"))
screens.mkdir(exist_ok=True)
exe = os.environ.get("CHROMIUM_PATH")

with sync_playwright() as p:
 b=p.chromium.launch(executable_path=exe,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--disable-gpu','--no-proxy-server'])
 host=b.new_context(viewport={'width':1440,'height':1000}).new_page()
 herrors=[];host.on('pageerror',lambda e:herrors.append(str(e)))
 host.goto(base+'/host');host.get_by_role('button',name='Open buzzers').wait_for(); host.get_by_alt_text('QR code for',exact=False).wait_for()
 a=b.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True);c=b.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
 # Simulate a phone missing the first round-change packet.
 a.add_init_script("""window.WebSocket=class extends WebSocket {
   constructor(...args){
     super(...args);
     this.addEventListener('message',event=>{
       if(window.dropNext && !window.dropped && typeof event.data==='string' &&
          event.data.includes('"player:state"') && event.data.includes('"round":2,')){
         window.dropped=true;
         event.stopImmediatePropagation();
       }
     });
   }
 };""")
 errors=[]
 for page,name in [(a,'Alice'),(c,'Bob')]:
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(base+'/')
  page.get_by_label('Your name').fill(name)
  page.get_by_role('button',name='Join game').click()
  page.get_by_role('heading',name=name).wait_for()
  page.wait_for_timeout(550)
 assert a.get_by_role('button',name='Buzz now').is_enabled()
 host.get_by_label('Buzzer sound').select_option('duck')
 a.locator('input[type=file]').set_input_files('public/boing.wav')
 a.locator('option[value=custom]').wait_for(state='attached',timeout=5000)
 assert a.get_by_label('Buzzer sound').input_value()=='custom'
 a.get_by_role('button',name='Buzz now').click()
 c.get_by_role('button',name='Buzz now').click()
 c.get_by_placeholder('Type your answer…').fill('Jupiter')
 c.get_by_role('button',name='Submit answer').click()
 host.get_by_text('Jupiter',exact=True).wait_for()
 assert '+0.000 s' in host.locator('.queue-table').inner_text()
 assert not a.get_by_text('Jupiter',exact=True).count()
 c.get_by_text('Answer submitted to host',exact=False).wait_for()
 assert not c.get_by_text('Jupiter',exact=True).count()
 host.screenshot(path=str(screens/'buzz-host.png'),full_page=True)
 c.screenshot(path=str(screens/'buzz-player.png'),full_page=True)
 a.evaluate('window.dropNext=true')
 host.get_by_role('button',name='Next round').click()
 c.locator('button[aria-label="Buzz now"]:enabled').wait_for(timeout=2000)
 a.locator('button[aria-label="Buzz now"]:enabled').wait_for(timeout=5500)
 assert a.evaluate('window.dropped')
 a.get_by_role('button',name='Buzz now').click()
 a.get_by_text('You are first!',exact=False).wait_for(timeout=2000)
 host.get_by_role('button',name='Manual scoring').click()
 host.get_by_label('Scoring round').select_option('1')
 host.get_by_text('Jupiter',exact=False).wait_for()
 host.get_by_role('button',name='+5',exact=True).nth(0).click()
 host.get_by_role('button',name='+2.5',exact=True).nth(1).click()
 other=host.context.new_page()
 other.set_default_timeout(5000)
 other.goto(base+'/host')
 other.get_by_role('button',name='Manual scoring').click()
 other.get_by_label('Scoring round').select_option('1')
 other.get_by_label('Round points for Alice').fill('8')
 host.get_by_role('button',name='Save round points').click()
 host.get_by_text('Round 1 points saved.').wait_for()
 other.get_by_role('button',name='Save round points').click()
 other.get_by_text('Scores changed in another tab.',exact=False).wait_for()
 other.once('dialog',lambda dialog:dialog.accept())
 other.get_by_role('button',name='Reload saved points').click()
 other.wait_for_function("document.querySelector('input[type=number]').value === '5'")
 other.close()
 host.screenshot(path=str(screens/'buzz-score.png'),full_page=True)
 host.get_by_role('button',name='Leaderboard').click()
 assert host.locator('.standings .queue-row').first.inner_text().split()==['1','Alice','5']
 host.get_by_role('button',name='Manual scoring').click()
 host.get_by_role('button',name='Undo').click()
 host.get_by_text('Undo complete.').wait_for()
 a.reload();a.get_by_role('heading',name='Alice').wait_for()
 assert not herrors and not errors,(herrors,errors)
 print('Chromium desktop + two mobile sessions: passed (join, QR, buzz, answer, score, undo, reload)')
 b.close()


