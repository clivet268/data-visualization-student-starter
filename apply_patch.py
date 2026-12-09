#!/usr/bin/env python3
"""Apply a patch file (JSON) to source files. Python 3.6+, standard library only.

Usage (run from the project root, the folder that contains src/):
    python apply_patch.py step2.patch.json            # ALWAYS dry-runs first, applies only if clean, then moves the patch + .bak files to ole/
    python apply_patch.py step2.patch.json --dry-run  # show what would happen, change nothing
    python apply_patch.py --list                      # list every applied patch: number, date, patch size, name, files, net bytes
    python apply_patch.py --list 7                    # files changed by patch number 7 (or give part of its name)
    python apply_patch.py --undo                      # UNDO the most recent patch that is not undone yet (restores the backups from ole/)
    python apply_patch.py --undo 7                    # undo patch number 7 (or part of its name); --dry-run shows what it would do
    python apply_patch.py --undo 7 --force            # undo even if a file was changed after the patch (see UNDO below)

UNDO (new):
  * Restores every file of the patch from its backup in ole/ (the ".bak-<name>" copies), deletes files the patch created, and puts
    back files the patch deleted. The patch file is copied back to the project root so it can be re-applied later.
  * SAFETY: it refuses if a file no longer matches what the patch wrote (a LATER patch or a hand edit changed it): undo the later
    patches first (newest first), or use --force. The check uses a sha256 stored in patchlog.json (patches applied by older versions
    of this script have none: it warns and trusts you; their backups are found by name in ole/).
  * Nothing is lost: the files it overwrites/removes are first backed up to ole/ as <file>.bak-undo-<name>.
  * The undo is logged as its own entry ("UNDO <name>", with "undoes": <number>) in patchlog.json / patchlog.txt.

Patch format:
    {"name": "...", "files": [
        {"path": "src/ants.rs", "edits": [ {"find": "...", "replace": "...", "note": "..."} ]},   # edit an existing file
        {"path": "src/new.rs", "create": "full file text\\n"},                                       # create a new file
        {"path": "src/new.rs", "create": "...", "overwrite": true},                                # ...replacing an existing one (backed up)
        {"path": "src/old.rs", "delete": true}                                                      # delete a file (backed up, backup goes to ole/)
    ]}

Rules (so it is safe to run twice and tolerant of Windows files):
  * EDIT: `find` must match EXACTLY ONE place. Whitespace is flexible: any run of spaces/tabs/newlines in `find` matches any run
    of whitespace in the file, so indentation and CRLF vs LF do not matter.
  * EDIT: `find` and `replace` start at the first non-space character of the first line (the file's own indentation before it is kept);
    later lines of `replace` carry their own indentation.
  * EDIT: if the `replace` text is already in the file, the edit counts as already applied and is skipped.
  * EDIT: a file is written only if ALL of its edits succeed (otherwise it is left untouched). Line endings (CRLF/LF) are preserved.
  * CREATE: parent folders are made. If the file already exists with identical text it counts as already applied; with different text
    it FAILS unless "overwrite": true (then the old file is backed up first). New files use LF; add "eol": "crlf" for CRLF.
  * DELETE: a file that is already gone counts as already applied. Otherwise it is backed up, then removed.
  * BACKUPS ARE NEVER CLOBBERED: every backup is <file>.bak-<name>; if that name is taken, a number is added (.bak-<name>.1, .2, ...).
    The same goes for anything moved into ole/ (a clash gets a number suffix, never an overwrite).
  * Paths must stay inside the project root.
Exit code 0 = everything applied or already applied (patch file + .bak files moved to <root>/ole), 1 = something failed (nothing changed).

SUMMARY (printed after every run): per file the action, bytes before -> after (net change), and how many bytes the edits removed and
inserted; then a total line. Sizes are the real file sizes on disk (CRLF counted).

PATCHLOG (project root, written after every SUCCESSFUL apply that changed something; never written by --dry-run or a failed run):
  patchlog.json  the data (append-only list; hand-editable, but this script only ever appends)
  patchlog.txt   readable copy, regenerated from the json each time: table of all patches (number, date, patch size, name) and, under
                 each, every file it changed with its byte numbers.
  `--list` / `--list <number|name>` print the same from the json. A corrupt patchlog.json is renamed patchlog.json.corrupt-<time>
  and a fresh one is started (nothing is lost).
"""
import argparse
import glob
import hashlib
import json
import os
import re
import shutil
import sys
import time

LOG_JSON = "patchlog.json"
LOG_TXT = "patchlog.txt"


def flexible(find):
    return re.compile(r"\s+".join(re.escape(t) for t in find.split()))


def unique_path(path):
    """`path` if free, else path.1, path.2, ... (first free). Never returns an existing path."""
    if not os.path.exists(path):
        return path
    n = 1
    while os.path.exists("%s.%d" % (path, n)):
        n += 1
    return "%s.%d" % (path, n)


def make_bak(path, tag):
    bak = unique_path("%s.bak-%s" % (path, tag))
    shutil.copyfile(path, bak)
    return bak


def inside_root(root, path):
    r, p = os.path.abspath(root), os.path.abspath(path)
    return p == r or p.startswith(r + os.sep)


def read_bytes(path):
    with open(path, "rb") as fh:
        return fh.read()


def read_text(path):
    return read_bytes(path).decode("utf-8")


def nb(text, eol="\n"):
    """Byte length of `text` as it would sit in a file with line ending `eol`."""
    return len(text.replace("\n", eol).encode("utf-8"))


def sha(b):
    return hashlib.sha256(b).hexdigest()


def fmt(n):
    return "{:,}".format(n)


def signed(n):
    return "{:+,}".format(n)


def process(spec, root, dry, quiet=False):
    """Run every entry of every file in memory; files are touched only when dry is False.
    Returns (number of failed files, the .bak files created by this run, stats).
    stats = one dict per file that changes (or would change): path, action, before, after, edits, removed, inserted (bytes)."""
    tag = spec.get("name", "patch")
    failed, baks, stats = 0, [], []
    say = (lambda *x: None) if quiet else print
    for f in spec["files"]:
        path = os.path.join(root, f["path"])
        if not inside_root(root, path):
            print("REFUSED   %s (outside the project root)" % f["path"])
            failed += 1
            continue

        # ---------------- DELETE ----------------
        if f.get("delete"):
            if not os.path.isfile(path):
                say("already   %s: deleted" % f["path"])
                continue
            size = os.path.getsize(path)
            stats.append({"path": f["path"], "action": "deleted", "before": size, "after": 0, "edits": 0, "removed": size, "inserted": 0})
            if dry:
                say("ok        %s: would delete (backup goes to ole/)" % f["path"])
                continue
            bk = make_bak(path, tag)
            baks.append(bk)
            stats[-1]["bak"] = bk
            os.remove(path)
            print("deleted   %s" % f["path"])
            continue

        # ---------------- CREATE ----------------
        if "create" in f:
            new = f["create"].replace("\r\n", "\n")
            eol = "\r\n" if str(f.get("eol", "lf")).lower() == "crlf" else "\n"
            exists = os.path.isfile(path)
            before = 0
            if exists:
                old_bytes = read_bytes(path)
                before = len(old_bytes)
                if old_bytes.decode("utf-8").replace("\r\n", "\n") == new:
                    say("already   %s: created" % f["path"])
                    continue
                if not f.get("overwrite"):
                    print("FAILED    %s: file exists with different text (add \"overwrite\": true to replace it)" % f["path"])
                    failed += 1
                    continue
            elif os.path.isdir(path):
                print("FAILED    %s: is a folder" % f["path"])
                failed += 1
                continue
            after = nb(new, eol)
            stats.append({"path": f["path"], "action": "overwrote" if exists else "created", "before": before, "after": after,
                          "edits": 0, "removed": before, "inserted": after})
            if dry:
                say("ok        %s: would %s" % (f["path"], "overwrite (old one backed up)" if exists else "create"))
                continue
            if exists:
                bk = make_bak(path, tag)
                baks.append(bk)
                stats[-1]["bak"] = bk
            d = os.path.dirname(path)
            if d and not os.path.isdir(d):
                os.makedirs(d)
            with open(path, "wb") as fh:
                fh.write(new.replace("\n", eol).encode("utf-8"))
            stats[-1]["sha"] = sha(new.replace("\n", eol).encode("utf-8"))
            print("%s %s" % ("overwrote" if exists else "created  ", f["path"]))
            continue

        # ---------------- EDIT ----------------
        if not os.path.isfile(path):
            print("MISSING   %s (run from the project root, or pass --root)" % f["path"])
            failed += 1
            continue
        raw_bytes = read_bytes(path)
        raw = raw_bytes.decode("utf-8")
        eol = "\r\n" if "\r\n" in raw else "\n"
        text = raw.replace("\r\n", "\n")
        file_ok, changed = True, False
        n_edits, removed, inserted = 0, 0, 0

        for e in f["edits"]:
            label = e.get("note") or e["find"][:50]
            if e["replace"] in text:
                say("already   %s: %s" % (f["path"], label))
                continue
            hits = list(flexible(e["find"]).finditer(text))
            if len(hits) != 1:
                print("FAILED    %s: %s  (found %d matches, need exactly 1)" % (f["path"], label, len(hits)))
                file_ok = False
                continue
            m = hits[0]
            removed += nb(m.group(0), eol)
            inserted += nb(e["replace"], eol)
            n_edits += 1
            text = text[:m.start()] + e["replace"] + text[m.end():]
            changed = True
            say("ok        %s: %s" % (f["path"], label))

        if not file_ok:
            failed += 1
            print("          -> %s %s (fix the failed edit(s), then run again)" % (f["path"], "would NOT be written" if dry else "NOT written"))
        elif changed:
            new_bytes = text.replace("\n", eol).encode("utf-8")
            stats.append({"path": f["path"], "action": "edited", "before": len(raw_bytes), "after": len(new_bytes),
                          "edits": n_edits, "removed": removed, "inserted": inserted})
            if not dry:
                bk = make_bak(path, tag)
                baks.append(bk)
                stats[-1]["bak"] = bk
                with open(path, "wb") as fh:
                    fh.write(new_bytes)
                stats[-1]["sha"] = sha(new_bytes)
                print("written   %s" % f["path"])
    return failed, baks, stats


def print_summary(stats, dry):
    print("\n== summary%s ==" % (" (would change)" if dry else ""))
    if not stats:
        print("no file changed (everything was already applied)")
        return
    tb = ta = tr = ti = 0
    for s in stats:
        extra = ""
        if s["action"] == "edited":
            extra = "  [%d edit%s: -%s removed, +%s inserted]" % (s["edits"], "" if s["edits"] == 1 else "s", fmt(s["removed"]), fmt(s["inserted"]))
        print("%-9s %s: %s -> %s bytes (%s)%s" % (s["action"], s["path"], fmt(s["before"]), fmt(s["after"]), signed(s["after"] - s["before"]), extra))
        tb += s["before"]; ta += s["after"]; tr += s["removed"]; ti += s["inserted"]
    print("TOTAL     %d file%s: %s -> %s bytes (%s); -%s removed, +%s inserted" %
          (len(stats), "" if len(stats) == 1 else "s", fmt(tb), fmt(ta), signed(ta - tb), fmt(tr), fmt(ti)))


# ---------------------------------------------------------------- patchlog

def log_path(root, name):
    return os.path.join(root, name)


def load_log(root):
    p = log_path(root, LOG_JSON)
    if not os.path.isfile(p):
        return {"patches": []}
    try:
        with open(p, "r", encoding="utf-8") as fh:
            d = json.load(fh)
        if not isinstance(d, dict) or not isinstance(d.get("patches"), list):
            raise ValueError("no patches list")
        return d
    except Exception as ex:
        bad = unique_path("%s.corrupt-%d" % (p, int(time.time())))
        os.replace(p, bad)
        print("patchlog.json was unreadable (%s); kept as %s, starting a new one" % (ex, os.path.basename(bad)))
        return {"patches": []}


def entry_net(e):
    return sum(f["after"] - f["before"] for f in e["files"])


def render_table(patches):
    lines = ["%4s  %-19s  %12s  %-6s  %12s  %s" % ("no.", "date", "patch bytes", "files", "net bytes", "name")]
    for i, e in enumerate(patches, 1):
        lines.append("%4d  %-19s  %12s  %-6d  %12s  %s" % (i, e["date"], fmt(e["patch_bytes"]), len(e["files"]), signed(entry_net(e)), e["name"]))
    return lines


def render_files(i, e):
    lines = ["patch %d: %s" % (i, e["name"]),
             "  date %s, patch file %s (%s bytes)%s" % (e["date"], e["patch_file"], fmt(e["patch_bytes"]),
                                                      (", archived as " + e["archived_as"]) if e.get("archived_as") else "")]
    for f in e["files"]:
        extra = ""
        if f["action"] == "edited":
            extra = "  [%d edit%s: -%s, +%s]" % (f["edits"], "" if f["edits"] == 1 else "s", fmt(f["removed"]), fmt(f["inserted"]))
        lines.append("    %-9s %s: %s -> %s bytes (%s)%s" % (f["action"], f["path"], fmt(f["before"]), fmt(f["after"]), signed(f["after"] - f["before"]), extra))
    lines.append("    net %s bytes" % signed(entry_net(e)))
    return lines


def write_txt(root, d):
    ps = d["patches"]
    out = ["PATCH LOG  (generated from patchlog.json by apply_patch.py; do not edit this file)", ""]
    out += render_table(ps) if ps else ["(no patches applied yet)"]
    out += ["", "-" * 100, ""]
    for i, e in enumerate(ps, 1):
        out += render_files(i, e) + [""]
    with open(log_path(root, LOG_TXT), "w", encoding="utf-8", newline="\n") as fh:
        fh.write("\n".join(out))


def append_log(root, entry):
    d = load_log(root)
    d["patches"].append(entry)
    p = log_path(root, LOG_JSON)
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(d, fh, indent=1)
    os.replace(tmp, p)
    write_txt(root, d)
    return len(d["patches"])


def cmd_list(root, which):
    ps = load_log(root)["patches"]
    if not ps:
        print("patchlog is empty (nothing applied yet)")
        return 0
    if not which:
        print("\n".join(render_table(ps)))
        print("\n(python apply_patch.py --list <no.|name> shows the files of one patch)")
        return 0
    hits = []
    if which.isdigit() and 1 <= int(which) <= len(ps):
        hits = [int(which)]
    else:
        hits = [i for i, e in enumerate(ps, 1) if which.lower() in e["name"].lower()]
    if not hits:
        print("no patch matches '%s'" % which)
        return 1
    for i in hits:
        print("\n".join(render_files(i, ps[i - 1])))
        print()
    return 0



# ---------------------------------------------------------------- undo

def find_bak(root, f, entry):
    """Backup file of one logged file entry: the recorded path, else (old log entries) ole/<path>.bak-<patch name>[.n] by name."""
    if f.get("bak") and os.path.isfile(os.path.join(root, f["bak"])):
        return os.path.join(root, f["bak"])
    rel = f["path"]
    pat = os.path.join(root, "ole", os.path.dirname(rel), glob.escape(os.path.basename(rel) + ".bak-" + entry["name"])) + "*"
    hits = sorted(glob.glob(pat), key=lambda p: (len(p), p))
    return hits[0] if hits else None


def cmd_undo(root, which, dry, force):
    d = load_log(root)
    ps = d["patches"]
    undone = set(e["undoes"] for e in ps if e.get("undoes"))
    if which:
        hits = [int(which)] if which.isdigit() and 1 <= int(which) <= len(ps) else [i for i, e in enumerate(ps, 1) if which.lower() in e["name"].lower() and not e.get("undoes")]
        if not hits:
            print("no patch matches '%s'" % which)
            return 1
        if len(hits) > 1:
            print("'%s' matches several patches (%s): give the number" % (which, ", ".join(str(h) for h in hits)))
            return 1
        n = hits[0]
    else:
        todo = [i for i, e in enumerate(ps, 1) if not e.get("undoes") and i not in undone]
        if not todo:
            print("nothing to undo")
            return 1
        n = todo[-1]
    e = ps[n - 1]
    if e.get("undoes"):
        print("patch %d is itself an undo; to redo, apply the patch file again" % n)
        return 1
    if n in undone:
        print("patch %d (%s) is already undone" % (n, e["name"]))
        return 1
    print("== undo patch %d: %s%s ==" % (n, e["name"], " (dry run)" if dry else ""))

    plan, problems = [], 0
    for f in reversed(e["files"]):   # newest change first
        rel = f["path"]
        path = os.path.join(root, rel)
        act = f["action"]
        if not inside_root(root, path):
            print("REFUSED   %s (outside the project root)" % rel)
            problems += 1
            continue
        cur = read_bytes(path) if os.path.isfile(path) else None
        if act == "created":
            if cur is None:
                print("already   %s: already gone" % rel)
                continue
            if f.get("sha") and sha(cur) != f["sha"] and not force:
                print("CHANGED   %s: differs from what the patch wrote (a later patch or hand edit); undo those first or use --force" % rel)
                problems += 1
                continue
            plan.append(("remove", rel, path, None, f))
            continue
        if act == "deleted":
            if cur is not None and not force:
                print("EXISTS    %s: the file is back; restoring would overwrite it (use --force)" % rel)
                problems += 1
                continue
        else:  # edited / overwrote
            if cur is None and not force:
                print("MISSING   %s: file is gone; restoring it needs --force" % rel)
                problems += 1
                continue
            if cur is not None and f.get("sha") and sha(cur) != f["sha"] and not force:
                print("CHANGED   %s: differs from what the patch wrote (a later patch or hand edit); undo those first or use --force" % rel)
                problems += 1
                continue
            if cur is not None and not f.get("sha"):
                print("warning   %s: no checksum in the log (old entry), cannot verify it is unchanged since the patch" % rel)
        bak = find_bak(root, f, e)
        if not bak:
            print("NO BACKUP %s: no .bak-%s copy found in ole/" % (rel, e["name"]))
            problems += 1
            continue
        plan.append(("restore", rel, path, bak, f))
    if problems:
        print("\nUNDO REFUSED: %d problem(s); nothing was changed." % problems)
        return 1
    for kind, rel, path, bak, f in plan:
        print("ok        %s: would %s" % (rel, "delete (the patch created it)" if kind == "remove" else "restore from " + os.path.relpath(bak, root)))
    if dry:
        print("\ndry run complete, nothing changed")
        return 0
    if not plan:
        print("nothing to change")
        return 0

    tag = "undo-%s" % e["name"]
    baks, stats = [], []
    for kind, rel, path, bak, f in plan:
        before = os.path.getsize(path) if os.path.isfile(path) else 0
        if os.path.isfile(path):
            baks.append(make_bak(path, tag))   # what we overwrite/remove is kept, never lost
        if kind == "remove":
            os.remove(path)
            stats.append({"path": rel, "action": "removed", "before": before, "after": 0, "edits": 0, "removed": before, "inserted": 0})
            print("removed   %s" % rel)
        else:
            data = read_bytes(bak)
            dd = os.path.dirname(path)
            if dd and not os.path.isdir(dd):
                os.makedirs(dd)
            with open(path, "wb") as fh:
                fh.write(data)
            stats.append({"path": rel, "action": "restored", "before": before, "after": len(data), "edits": 0, "removed": before,
                          "inserted": len(data), "sha": sha(data)})
            print("restored  %s" % rel)
    print_summary(stats, False)
    ole = os.path.join(root, "ole")
    for b in baks:
        print("moved     %s" % move_to_ole(b, root, ole))
    arch = e.get("archived_as")
    if arch and os.path.isfile(os.path.join(root, arch)) and e.get("patch_file"):
        back = unique_path(os.path.join(root, e["patch_file"]))
        shutil.copyfile(os.path.join(root, arch), back)
        print("patch file copied back to %s (re-apply it any time)" % os.path.relpath(back, root))
    try:
        k = append_log(root, {"name": "UNDO " + e["name"], "date": time.strftime("%Y-%m-%d %H:%M:%S"), "patch_file": "(undo)",
                              "patch_bytes": 0, "archived_as": "", "undoes": n, "files": stats})
        print("logged    undo as patch no. %d in %s / %s" % (k, LOG_JSON, LOG_TXT))
    except Exception as ex:
        print("WARNING   patchlog not written: %s (the undo itself was done)" % ex)
    print("\nDONE")
    return 0


# ---------------------------------------------------------------- main

def move_to_ole(src, root, ole):
    """Move a file into <root>/ole, keeping its path relative to the root. A clash gets a number suffix, never an overwrite."""
    src = os.path.abspath(src)
    try:
        rel = os.path.relpath(src, os.path.abspath(root))
        if rel.startswith(".."):
            rel = os.path.basename(src)
    except ValueError:  # different drive on Windows
        rel = os.path.basename(src)
    dest = unique_path(os.path.join(ole, rel))
    d = os.path.dirname(dest)
    if d and not os.path.isdir(d):
        os.makedirs(d)
    shutil.move(src, dest)
    return dest


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("patch", nargs="?")
    ap.add_argument("--root", default=".")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--list", nargs="?", const="", default=None, metavar="NO_OR_NAME")
    ap.add_argument("--undo", nargs="?", const="", default=None, metavar="NO_OR_NAME")
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args()

    if a.list is not None:
        sys.exit(cmd_list(a.root, a.list))
    if a.undo is not None:
        sys.exit(cmd_undo(a.root, a.undo, a.dry_run, a.force))
    if not a.patch:
        ap.error("give a patch file, --list, or --undo")

    with open(a.patch, encoding="utf-8") as fh:
        spec = json.load(fh)

    # 1. ALWAYS a dry run first. Any problem = nothing is changed and the patch file stays where it is.
    print("== dry run ==")
    failed, _, dstats = process(spec, a.root, True)
    if failed:
        print("\nDRY RUN FOUND PROBLEMS: nothing was changed, the patch file was not moved.")
        sys.exit(1)
    if a.dry_run:
        print_summary(dstats, True)
        print("\ndry run complete, nothing changed")
        sys.exit(0)

    # 2. The real run (only reached after a clean dry run).
    print("\n== applying ==")
    patch_bytes = os.path.getsize(a.patch)
    failed, baks, stats = process(spec, a.root, False, quiet=True)
    if failed:
        print("\nFAILED while applying (unexpected after a clean dry run): files with problems were left untouched, the patch file was not moved.")
        # backups made so far are left next to their files (nothing is lost)
        sys.exit(1)

    print_summary(stats, False)

    # 3. Success: the patch file and every .bak file this run made go to <root>/ole (numbered on clash, never overwritten).
    ole = os.path.join(a.root, "ole")
    moved = {}
    for b in baks:
        moved[b] = move_to_ole(b, a.root, ole)
        print("moved     %s" % moved[b])
    for st in stats:  # the log remembers where each backup ended up (used by --undo)
        if st.get("bak") in moved:
            st["bak"] = os.path.relpath(moved[st["bak"]], a.root).replace("\\", "/")
    patch_name = os.path.basename(a.patch)
    dest = move_to_ole(a.patch, a.root, ole)
    print("moved     %s" % dest)

    # 4. Patchlog (project root). Only when something actually changed; a log problem never fails the patch.
    if stats:
        try:
            n = append_log(a.root, {
                "name": spec.get("name", patch_name),
                "date": time.strftime("%Y-%m-%d %H:%M:%S"),
                "patch_file": patch_name,
                "patch_bytes": patch_bytes,
                "archived_as": os.path.relpath(dest, a.root).replace("\\", "/"),
                "files": stats,
            })
            print("logged    patch no. %d in %s / %s" % (n, LOG_JSON, LOG_TXT))
        except Exception as ex:
            print("WARNING   patchlog not written: %s (the patch itself was applied)" % ex)
    else:
        print("patchlog  not written (nothing changed: everything was already applied)")
    print("\nDONE (patch file and backups are in %s)" % ole)
    sys.exit(0)


if __name__ == "__main__":
    main()
