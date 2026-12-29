"""Bounded static syntax inspection. Never import, build or invoke repository code."""
import re
from pathlib import PurePosixPath
from tree_sitter import Language, Parser
import tree_sitter_python as python
import tree_sitter_javascript as javascript
import tree_sitter_typescript as typescript
import tree_sitter_java as java

LANGUAGES = {ext: Language(grammar()) for ext, grammar in {
    ".py":python.language, ".js":javascript.language, ".jsx":javascript.language,
    ".mjs":javascript.language, ".ts":typescript.language_typescript,
    ".tsx":typescript.language_tsx, ".java":java.language}.items()}
DECLARATIONS = {"class_definition":"class", "class_declaration":"class", "interface_declaration":"interface",
                "function_definition":"function", "function_declaration":"function", "method_definition":"method",
                "method_declaration":"method", "constructor_declaration":"constructor"}
IDENT = re.compile(r"[A-Za-z_$][\w$]{0,79}(?:\.[A-Za-z_$][\w$]{0,79}){0,5}$")
SENSITIVE = re.compile(r"gh[pousr]_|github_pat_|AKIA[A-Z0-9]|sk_live_|eyJ[A-Za-z0-9_-]{20}", re.I)
TOPICS = {
    "authentication": r"auth|login|logout|jwt|bcrypt|password|session|token|principal|permission|oauth",
    "database": r"model|schema|entity|column|mapped|repository|prisma|mongoose|declarativebase|sqlalchemy|sequelize|\.query|\.commit",
    "integration": r"requests\.|httpx|fetch|axios|stripe|boto3|openai|redis|webclient|resttemplate|smtp|websocket",
    "tests": r"^test|pytest|assert|expect|fixture|mock|describe|\.test\.",
    "algorithm": r"sort|search|travers|rank|score|heap|graph|cache|queue|filter|reduce|binary|dfs|bfs",
    "error handling": r"exception|error|catch|raise|throw",
}
ROUTE = re.compile(r"(?:^|\.)(get|post|put|patch|delete|route|requestmapping|getmapping|postmapping|putmapping|patchmapping|deletemapping)$",re.I)


def value(node):
    if node is None or node.end_byte-node.start_byte>160:
        return ""
    text=node.text.decode("utf8","replace")
    return text if IDENT.fullmatch(text) and not SENSITIVE.search(text) else ""


def inspect_file(path, text, private):
    language=LANGUAGES.get(PurePosixPath(path).suffix.lower())
    if not language:
        return [], "unsupported"
    root=Parser(language).parse(text.encode()).root_node
    rows=[]
    stack=[(root,None)]
    visited=0
    while stack and visited<18000 and len(rows)<60:
        node,parent=stack.pop()
        visited+=1
        kind=DECLARATIONS.get(node.type)
        if node.type=="variable_declarator":
            init=node.child_by_field_name("value")
            if init and init.type in ("arrow_function","function_expression"):
                kind="function"
        name=value(node.child_by_field_name("name"))
        if kind and name:
            origin=node.parent if node.parent and node.parent.type=="decorated_definition" else node
            entry=dict(kind=kind, symbol=name, start=origin.start_point.row+1, end=node.end_point.row+1,
                       calls=[], topics=[], file=path)
            if parent:
                entry["within"]=parent["symbol"]
            rows.append(entry)
            parent=entry
            if origin!=node:
                stack.extend((child,entry) for child in origin.named_children if child.type=="decorator")
        if node.type in ("call","call_expression","method_invocation","annotation","marker_annotation"):
            call=value(node.child_by_field_name("function")) or name
            if call:
                if parent and len(parent["calls"])<12 and call not in parent["calls"]:
                    parent["calls"].append(call)
                route=ROUTE.search(call)
                args=node.child_by_field_name("arguments")
                first=args.named_children[0] if args and args.named_child_count else None
                literal=first.text[:150].decode("utf8","replace").strip("'\"") if first else ""
                if route and (call.lower().endswith("mapping") or
                        (literal.startswith("/") and not call.startswith(("requests.","httpx.","axios.")))):
                    if parent is None:
                        parent=dict(kind="route", symbol=call, start=node.start_point.row+1, end=node.end_point.row+1,
                                    calls=[], topics=[], file=path)
                        rows.append(parent)
                    parent["endpoint"]=route[1].upper().replace("MAPPING","")
                    if not private and re.fullmatch(r"/[\w/:{}.-]{0,120}",literal) and not SENSITIVE.search(literal):
                        parent["endpoint"]+=" "+literal
        if parent:
            if node.type in ("if_statement", "conditional_expression", "switch_statement", "match_statement"):
                parent["topics"].append("conditional logic")
            if node.type in ("await", "await_expression"):
                parent["topics"].append("asynchronous call")
            if node.type in ("except_clause","catch_clause","raise_statement","throw_statement","try_statement"):
                parent["topics"].append("error handling")
            if node.type in ("for_statement","for_in_statement","while_statement","list_comprehension","enhanced_for_statement"):
                parent["topics"].append("iteration")
            if node.type in ("identifier","type_identifier","property_identifier","attribute"):
                word=value(node)
                for topic,pattern in TOPICS.items():
                    if word and re.search(pattern,word,re.I) and topic not in parent["topics"]:
                        parent["topics"].append(topic)
        stack.extend((c,parent) for c in reversed(node.named_children) if c.type not in
                     ("comment","string","string_literal","template_string","line_comment","block_comment"))
    for row in rows:
        if row["symbol"] in row["calls"] and row["kind"] != "route":
            row["topics"].append("possible recursion")
        if "endpoint" in row:
            row["topics"].insert(0,"API")
        row["topics"]=list(dict.fromkeys(row["topics"]))
    return rows, "partial" if root.has_error or stack else "parsed"


def build_index(files, paths, sha, private, truncated=False):
    symbols, coverage, definitions = [], {}, {}
    for path,text in files.items():
        rows,coverage[path]=inspect_file(path,text,private)
        for row in rows:
            definitions.setdefault(row["symbol"],[]).append(row)
        symbols.extend(rows)
    for row in symbols:
        links=[]
        for call in row["calls"]:
            matches=definitions.get(call.split(".")[-1],[])
            if len(matches)==1 and matches[0] is not row:
                target=matches[0]
                links.append(f"{call} → {target['file']}:{target['start']}")
        row["possible_links"]=links[:5]
    return dict(version=1,commit=sha,tree_truncated=truncated,eligible_files=len(paths),
                folders=sorted({str(PurePosixPath(p).parent) for p in paths})[:80],
                coverage=coverage,symbols=symbols)


def outline(row):
    parts=[row["kind"]+" "+row["symbol"]]
    if row.get("endpoint"):
        parts.append(row["endpoint"])
    if row["calls"]:
        parts.append("calls "+", ".join(row["calls"]))
    if row["topics"]:
        parts.append("signals "+", ".join(row["topics"]))
    if row["possible_links"]:
        parts.append("possible links "+", ".join(row["possible_links"]))
    return " | ".join(parts)
