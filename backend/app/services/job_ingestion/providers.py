"""India search adapters. Only search terms and location leave this layer."""
import hashlib
import os
import re
from datetime import datetime, timezone
from urllib.parse import urljoin, urlparse, parse_qsl, urlencode

import httpx
from bs4 import BeautifulSoup

from app.core.urls import public_link
from app.models.jobs import JobCreate
from app.services.skill_extractor import extract_skills


def identity_url(url):
    parts = urlparse(url)
    params = [(k,v) for k,v in parse_qsl(parts.query, keep_blank_values=True)
              if not k.lower().startswith("utm_") and k.lower() not in {"gclid","fbclid","trackingid"}]
    return parts._replace(netloc=parts.netloc.lower(), query=urlencode(sorted(params)), fragment="").geturl()


def listing(source, uid, title, company, location, url, description, posted=None, salary=None, remote=False):
    if not title or not url or not description or not str(url).startswith(("https://", "http://")):
        return
    if len(url)>2048 or not public_link(url):
        return
    text = BeautifulSoup(str(description), "html.parser").get_text("\n", strip=True)[:30000]
    if not text.strip() or "\0" in text:
        return
    required, preferred, tasks = [], [], []
    section = required
    for line in re.split(r"\n+|(?<=\.)\s+", text):
        if re.search(r"preferred|nice.to.have|bonus|a plus|desirable", line, re.I):
            target = preferred
        elif re.search(r"required|must.have|qualifications|responsibilit", line, re.I):
            target = required
        else:
            target = section
        if len(line) < 50 and line.endswith(":"):
            section = target
        target.extend(extract_skills(line).skills)
        if re.match(r"[\s*•-]*(build|develop|design|own|manage|implement|maintain|analy[sz]e|test|collaborate)\b", line, re.I):
            tasks.append(line[:400])
    try:
        date = datetime.fromisoformat(str(posted))
        if not date.tzinfo:
            date = date.replace(tzinfo=timezone.utc)
    except ValueError:
        date = None
    mode = re.search(r"\b(hybrid|remote|work from home|on-?site|work from office)\b",
                     f"{title} {location} {text[:500]}", re.I)
    work = None
    if mode:
        token = mode[0].lower()
        work = "hybrid" if token == "hybrid" else "remote" if token in ("remote", "work from home") else "onsite"
    return JobCreate(source=source, source_job_id=str(uid or hashlib.sha256(identity_url(url).encode()).hexdigest())[:255],
                     title=str(title)[:255], company=str(company)[:255] if company else None,
                     description=text, source_url=url, location=str(location)[:255] if location else None,
                     responsibilities=tasks[:8], required_skills=list(dict.fromkeys(required)),
                     preferred_skills=[s for s in dict.fromkeys(preferred) if s not in required],
                     posted_at=date, salary_text=salary, work_mode=work or ("remote" if remote else None),
                     experience_level="internship" if re.search(r"\bintern(ship)?\b", title, re.I) else None)


def salary_text(low, high, currency, interval):
    amounts = " – ".join(str(x) for x in (low, high) if x)
    return f"{currency or ''} {amounts} {interval or ''}".strip() if amounts else None


def jobspy(source, query, location):
    from jobspy import scrape_jobs
    frame = scrape_jobs(site_name=source, search_term=query, location=location, country_indeed="India",
                        results_wanted=6, hours_old=336, fetch_description=True, verbose=0)
    for r in frame.astype(object).where(frame.notna(), None).to_dict("records"):
        yield listing(source, r.get("id"), r.get("title"), r.get("company"), r.get("location"),
                      r.get("job_url"), r.get("description"), r.get("date_posted"),
                      salary_text(r.get("min_amount"), r.get("max_amount"), r.get("currency"),
                                  r.get("interval")), r.get("is_remote"))


def adzuna(source, query, location):
    params = dict(app_id=os.environ["ADZUNA_APP_ID"], app_key=os.environ["ADZUNA_APP_KEY"],
                  what=query, where=location, results_per_page=8, max_days_old=14)
    response = httpx.get("https://api.adzuna.com/v1/api/jobs/in/search/1", params=params, timeout=10)
    for r in response.raise_for_status().json()["results"]:
        yield listing(source, r.get("id"), r.get("title"), r.get("company", {}).get("display_name"),
                      r.get("location", {}).get("display_name"), r.get("redirect_url"),
                      r.get("description"), r.get("created"),
                      salary_text(r.get("salary_min"), r.get("salary_max"), "INR", "annual"))


def unstop(source, query, location):
    params = dict(opportunity="internships", page=1, per_page=8, oppstatus="open", searchTerm=query)
    response = httpx.get("https://unstop.com/api/public/opportunity/search-result", params=params, timeout=10)
    for r in response.raise_for_status().json()["data"]["data"]:
        path = r.get("seo_url") or r.get("public_url")
        city = str(r.get("city") or r.get("location") or "")
        if not path or (location.lower() != "india" and location.lower() not in city.lower()):
            continue
        url = urljoin("https://unstop.com/", path)
        if urlparse(url).hostname not in ("unstop.com", "www.unstop.com"):
            continue
        yield listing(source, r.get("id"), r.get("title"), (r.get("organisation") or {}).get("name"),
                      city, url, r.get("details") or r.get("description"), r.get("created_at"))


PROVIDERS = dict(linkedin=jobspy, naukri=jobspy, indeed=jobspy, unstop=unstop, adzuna=adzuna)
