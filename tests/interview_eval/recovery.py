"""Browser media failures, restart continuity, and owned-session isolation checks."""
import asyncio
import json
import secrets
from pathlib import Path
from playwright.async_api import async_playwright
from run import API, UI, OUT, pdf

async def main():
    out = OUT.parent / "recovery-media.json"
    data = {}
    def save():
        out.write_text(json.dumps(data, indent=2), encoding="utf8")
    async with async_playwright() as pw:
        browser = await pw.chromium.launch()
        async def setup(i):
            ctx = await browser.new_context()
            await ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith("http://127.0.0.1:") else r.abort())
            req = ctx.request
            marker = f"interview-isolation-{i}"
            auth = await (await req.post(API+"/auth/register",data={"email":secrets.token_hex(10)+"@example.invalid","password":secrets.token_urlsafe(18),"name":marker})).json()
            h = {"Authorization":"Bearer "+auth["access_token"]}
            doc = await (await req.post(API+"/resume",headers=h,multipart={"file":{"name":"recovery.pdf","mimeType":"application/pdf","buffer":pdf(marker)}})).json()
            analysis = await req.get(API+"/resume/"+doc["stored_filename"]+"/analysis",headers=h)
            assert analysis.ok
            resp = await req.post(API+f"/interview-preparation/resumes/{doc['id']}/quick-start",headers=h,data={"question_count":5})
            assert resp.ok, await resp.text()
            session = await resp.json()
            url = API+f"/interview-preparation/sessions/{session['id']}"
            post = await req.post(url+"/answers",headers=h,data={"answer":marker,"session_question_id":session["next_question"]["id"]})
            assert post.ok,await post.text()
            return ctx, auth, h, url, marker
        owners = await asyncio.gather(*(setup(i) for i in range(10)))
        rows=[]
        for ctx, auth, h, url, marker in owners:
            own = await (await ctx.request.get(url,headers=h)).json()
            rows.append({"session":own["id"],"expected":marker,"actual":[a["answer"] for a in own["answers"]]})
        data["ten_concurrent"] = rows
        save()
        ctx, auth, h, url, marker = owners[0]
        for err in ["NotAllowedError","NotFoundError"]:
            page = await ctx.new_page()
            await page.add_init_script("Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{throw new DOMException('QA media failure','"+err+"')}})")
            await page.goto(UI)
            await page.evaluate("a=>{localStorage.setItem('careerlens_auth_token',a.access_token);localStorage.setItem('careerlens_auth_user',JSON.stringify(a.user))}",auth)
            await page.goto(UI+"/interviews")
            await page.get_by_role("button",name="Speak (camera & mic)",exact=False).press("Enter")
            await page.get_by_role("button",name="Start practice").click()
            entry = page.get_by_role("button",name="Enter AI Interview Room")
            await entry.wait_for()
            message = page.get_by_text("Camera and microphone access was denied" if err=="NotAllowedError" else "Hardware access notice",exact=False)
            await message.wait_for()
            data[err] = {"message":await message.inner_text(),"entry_enabled":await entry.is_enabled(),"origin":"Start voice practice"}
            save()
            await page.close()
        req = ctx.request
        pre = await (await req.get(url,headers=h)).json()
        data["restart"] = {"before":[pre["id"],pre["answered_questions"],pre["next_question"]["id"]],"state":"waiting for QA server restart"}
        save()
        for _ in range(240):
            try:
                await req.get(API+"/health",timeout=900)
            except Exception:
                break
            await asyncio.sleep(1)
        else:
            return
        for _ in range(100):
            try:
                post = await (await req.get(url,headers=h,timeout=1000)).json()
                data["restart"].update(after=[post["id"],post["answered_questions"],post["next_question"]["id"]],state="reconnected")
                save()
                break
            except Exception:
                await asyncio.sleep(1)
        await browser.close()

if __name__=="__main__":
    asyncio.run(main())
