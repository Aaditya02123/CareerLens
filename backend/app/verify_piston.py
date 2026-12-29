"""Run from a trusted operations environment with an already isolated private gateway."""
import argparse
import json
import os
import re
import secrets
from urllib.parse import urlsplit

from app.models.interview_execution import CodeRunRequest
from app.services.code_execution_service import execute_cases, Case

PROGRAMS = {
    "python": "print(int(input()) + 1)",
    "javascript": "console.log(Number(require('fs').readFileSync(0,'utf8')) + 1)",
    "java": ("import java.util.Scanner; public class Main { public static void main(String[] args) {"
             "System.out.println(new Scanner(System.in).nextInt()+1); }}"),
    "c++": "#include <iostream>\nint main(){int n; std::cin>>n; std::cout<<n+1;}",
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("language", choices=PROGRAMS)
    parser.add_argument("version")
    args = parser.parse_args()
    url = os.getenv("PISTON_URL", "")
    parts = urlsplit(url)
    if (parts.scheme != "https" or not parts.hostname or parts.username or parts.query or parts.fragment
            or parts.path not in ("","/") or len(os.getenv("PISTON_TOKEN","")) < 32
            or not re.fullmatch(r"\d+\.\d+\.\d+", args.version)):
        parser.error("Require the private HTTPS gateway, bearer token and exact x.y.z runtime version.")
    request = CodeRunRequest(language=args.language, source_code=PROGRAMS[args.language])
    n = secrets.randbelow(10000)
    cases = [Case(stdin=str(n), expected=str(n+1)), Case(stdin=str(n), expected=str(n+2))]
    result = execute_cases(request, cases, url, samples=2, version=args.version)
    if [item["verdict"] for item in result["samples"]] != ["Passed", "Wrong answer"]:
        raise SystemExit("Verification failed. Leave this language disabled.")
    print(json.dumps({args.language:args.version}))


if __name__ == "__main__":
    main()
