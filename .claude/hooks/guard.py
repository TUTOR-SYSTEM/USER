#!/usr/bin/env python3
"""PreToolUse hook — chính sách quyền: chỉ HỎI khi `git push` hoặc lệnh xoá, mọi thứ còn lại tự cho phép."""
import json, re, shlex, sys

data = json.load(sys.stdin)
tool = data.get("tool_name", "")
inp = data.get("tool_input", {}) or {}

def out(decision, reason):
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": decision,
        "permissionDecisionReason": reason}}))
    sys.exit(0)

PREFIXES = {"sudo", "doas", "command", "builtin", "env", "nice", "ionice", "time", "xargs", "exec", "rtk", "nohup", "timeout"}
DELETE_CMDS = {"rm", "rmdir", "unlink", "shred", "trash", "trash-put", "trash-rm", "gio-trash"}
SQL_DELETE = re.compile(r"\b(drop\s+(table|database|schema|index|view)|truncate\s+(table\s+)?\w|delete\s+from|flushall|flushdb)\b", re.I)
GIT_OPTS_WITH_ARG = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"}

def find_risk(cmd, depth=0):
    """Trả về mô tả nếu lệnh là git push / lệnh xoá, ngược lại None."""
    if depth > 3:
        return None
    if SQL_DELETE.search(cmd):
        return "lệnh SQL/Redis xoá dữ liệu"
    try:
        lexer = shlex.shlex(cmd, posix=True, punctuation_chars=True)
        lexer.whitespace_split = True
        toks = list(lexer)
    except ValueError:
        toks = cmd.split()
    segs, cur = [], []
    for t in toks:
        if t and set(t) <= set("();|&"):
            segs.append(cur); cur = []
        else:
            cur.append(t)
    segs.append(cur)
    for seg in segs:
        # `bash -c '<cmd>'` — phân tích đệ quy
        for i, tok in enumerate(seg):
            if i > 0 and seg[i - 1] in ("-c", "-lc"):
                r = find_risk(tok, depth + 1)
                if r:
                    return r
        k = 0
        while k < len(seg) and (re.match(r"^[A-Za-z_]\w*=", seg[k]) or seg[k] in PREFIXES or (seg[k].startswith("-") and k > 0)):
            k += 1
        head = seg[k:]
        if not head:
            continue
        name = head[0].rsplit("/", 1)[-1]
        if name in DELETE_CMDS:
            return f"`{name}` xoá file/thư mục"
        if name == "find" and ("-delete" in head or any(t in ("rm", "rmdir", "unlink", "shred") for t in head)):
            return "`find` xoá file"
        if name in ("docker", "podman", "docker-compose", "podman-compose"):
            rest = [t for t in head[1:] if not t.startswith("-")]
            if rest and (rest[0] in ("rm", "rmi", "down", "prune") or (len(rest) > 1 and rest[1] in ("rm", "rmi", "prune", "down"))):
                return f"`{name} {' '.join(rest[:2])}` xoá container/image/volume"
        if name != "git":
            continue
        j = 1
        while j < len(head) and head[j].startswith("-"):
            opt = head[j]; j += 1
            if opt in GIT_OPTS_WITH_ARG:
                j += 1
        if j >= len(head):
            continue
        sub, args = head[j], head[j + 1:]
        a0 = args[0] if args else ""
        if sub == "push":
            return "git push đẩy code lên remote"
        if sub == "rm":
            return "git rm xoá file"
        if sub == "clean" and not any(a in ("-n", "--dry-run") for a in args):
            return "git clean xoá file untracked"
        if sub == "branch" and any(a in ("-d", "-D", "--delete") for a in args):
            return "git branch xoá nhánh"
        if sub == "tag" and any(a in ("-d", "--delete") for a in args):
            return "git tag xoá tag"
        if sub == "stash" and a0 in ("drop", "clear"):
            return "git stash xoá stash"
        if sub == "remote" and a0 in ("remove", "rm"):
            return "git remote xoá remote"
        if sub == "worktree" and a0 in ("remove", "prune"):
            return "git worktree xoá worktree"
    return None

if tool == "Bash":
    risk = find_risk(inp.get("command", ""))
    if risk:
        out("ask", f"{risk} — cần xác nhận. (.claude/hooks/guard.py)")

out("allow", "Cho phép (chỉ git push / lệnh xoá mới hỏi).")
