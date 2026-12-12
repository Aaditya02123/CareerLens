"""Exercise input, recovery and duplicate handling using only synthetic local records."""
import asyncio
import io
import json
import secrets
from PIL import Image, ImageDraw
from reportlab.lib.utils import ImageReader
from playwright.async_api import async_playwright
from run import API, UI, OUT, pdf, Canvas

async def main():
    evidence = {}
    out = OUT.parent / f"robustness-{OUT.name}.json"
    def save():
        out.write_text(json.dumps(evidence, indent=2, ensure_ascii=False), encoding="utf8")
    async with async_playwright() as pw:
        browser = await pw.chromium.launch()
        ctx = await browser.new_context()
        await ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith("http://127.0.0.1:") else r.abort())
        req = ctx.request
        user = await (await req.post(API+"/auth/register",data={"name":"QA Recovery","email":secrets.token_hex(8)+"@example.invalid","password":secrets.token_urlsafe(20)})).json()
        headers = {"Authorization":"Bearer "+user["access_token"]}
        for kind in ["malformed","zero_bytes","blank","scanned","long","spanish","valid"]:
            buf = io.BytesIO()
            canvas = Canvas(buf)
            if kind == "long":
                for i in range(120):
                    canvas.drawString(40,750,f"Inventory API project {i}. Python and PostgreSQL.")
                    canvas.showPage()
            elif kind == "scanned":
                im = Image.new("RGB",(550,100),"white")
                ImageDraw.Draw(im).text((5,25),"Skills: Python and PostgreSQL",fill="black")
                canvas.drawImage(ImageReader(im),40,620,550,100)
            elif kind == "spanish":
                canvas.drawString(40,750,"Experiencia profesional: diseñé una base de datos para gestión de inventarios.")
            else:
                canvas.showPage()
            canvas.save()
            data = {"malformed":b"broken pdf", "zero_bytes":b"", "valid":pdf("QA Recovery")}.get(kind,buf.getvalue())
            up = await req.post(API+"/resume",headers=headers,multipart={"file":{"name":kind+".pdf","mimeType":"application/pdf","buffer":data}})
            row = {"upload":up.status}
            if up.ok:
                doc = await up.json()
                path = API+"/resume/"+doc["stored_filename"]
                raw = await req.get(path+"/text",headers=headers)
                analysis = await req.get(path+"/analysis",headers=headers)
                row.update(text_status=raw.status,analysis_status=analysis.status)
                if raw.ok:
                    content = (await raw.json())["text"]
                    row.update(chars=len(content),sample=content[:120])
                if kind == "valid":
                    resume = doc["id"]
            evidence[kind] = row
            save()
        page = await ctx.new_page()
        await page.goto(UI)
        await page.evaluate("a=>{localStorage.setItem('careerlens_auth_token',a.access_token);localStorage.setItem('careerlens_auth_user',JSON.stringify(a.user))}",user)
        await page.goto(UI+"/interviews")
        await page.get_by_role("button",name="valid.pdf").click()
        await page.get_by_role("button",name="Start practice").click()
        answer = page.get_by_label("Your interview answer")
        await answer.wait_for(timeout=90000)
        await answer.fill("Synthetic recovery check")
        await ctx.set_offline(True)
        await page.get_by_role("button",name="Submit Answer").press("Enter")
        await page.get_by_text("Failed to fetch",exact=True).wait_for()
        evidence["offline_retained_draft"] = await answer.input_value()
        await ctx.set_offline(False)
        async with page.expect_response(lambda r:r.url.endswith("/answers") and r.request.method=="POST") as submitted:
            await page.get_by_role("button",name="Submit Answer").dblclick()
        saved = await (await submitted.value).json()
        sid = saved["id"]
        evidence["session_id"] = sid
        endpoint = API+f"/interview-preparation/sessions/{sid}"
        await page.wait_for_timeout(800)
        evidence["double_click_count"] = (await (await req.get(endpoint,headers=headers)).json())["answered_questions"]
        await page.reload()
        await page.get_by_role("button",name="Continue interview").wait_for()
        evidence["refresh"] = {"room":await answer.is_visible(),"saved_count":(await (await req.get(endpoint,headers=headers)).json())["answered_questions"]}
        await page.close()
        page = await ctx.new_page()
        await page.goto(UI+"/interviews")
        await page.get_by_role("button",name="Continue interview").wait_for()
        evidence["reopen_in_room"] = await page.get_by_label("Your interview answer").is_visible()
        await page.get_by_role("button",name="View Scorecard").first.wait_for()
        await page.get_by_role("button",name="Continue interview").click()
        await page.get_by_label("Your interview answer").wait_for()
        current = await (await req.get(endpoint,headers=headers)).json()
        evidence["resumed_next"] = current["next_question"]["question"] in await page.locator("h3 .sr-only").first.inner_text()
        await page.goto(UI)
        await page.go_back()
        evidence["back_room"] = await page.get_by_label("Your interview answer").is_visible()
        evidence["back_url"] = page.url
        original = saved["answers"][0]
        replay = await req.post(endpoint+"/answers",headers=headers,data={"session_question_id":original["session_question_id"],"question_order":1,"answer":"Synthetic recovery check"})
        evidence["retry"]={"status":replay.status,"first_question":original["session_question_id"]}
        if replay.ok:
            evidence["retry"]["stored_questions"]=[a["session_question_id"] for a in (await replay.json())["answers"]]
        save()
        role = "QA missing role "+secrets.token_hex(4)
        fresh = await req.post(API+f"/interview-preparation/resumes/{resume}/quick-start",headers=headers,data={"target_role":role})
        evidence["new_role"] = fresh.status
        assert fresh.ok
        oversized = await req.post(endpoint+"/answers",headers=headers,data={"answer":"x"*12001})
        evidence["oversized_answer"] = oversized.status
        assert oversized.status == 422
        assert evidence["resumed_next"] and evidence["double_click_count"] == 1
        assert evidence["retry"]["stored_questions"] == [original["session_question_id"]]
        save()
        await browser.close()
if __name__ == "__main__":
    asyncio.run(main())
