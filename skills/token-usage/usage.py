#!/usr/bin/env python3
"""Đếm token Claude Code đã dùng, đọc thẳng từ transcript ~/.claude/projects/**/*.jsonl."""

import argparse
import json
import os
import re
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

# $/1M token, giá API hạng nhất của Anthropic (input, output).
# Cache write 5m = 1.25x input, 1h = 2x input. Cache read mặc định 0.1x input,
# riêng các model ở CACHE_READ_MULT có hệ số khác (Opus/Sonnet 5.5: 0.05x, Fable 5.1+: 0.025x).
PRICES = {
    "claude-fable-5-2": (8.0, 40.0),
    "claude-mythos-5-2": (8.0, 40.0),
    "claude-fable-5-1": (10.0, 50.0),
    "claude-mythos-5-1": (10.0, 50.0),
    "claude-fable-5": (10.0, 50.0),
    "claude-opus-5-5": (4.0, 20.0),
    "claude-opus-5": (5.0, 25.0),
    "claude-opus-4-8": (5.0, 25.0),
    "claude-opus-4-7": (5.0, 25.0),
    "claude-opus-4-6": (5.0, 25.0),
    "claude-sonnet-5-5": (2.0, 10.0),
    "claude-sonnet-5": (2.0, 10.0),
    "claude-sonnet-4-6": (3.0, 15.0),
    # Haiku 5.5 có hai bậc: prompt <= 100K là 0.10/0.50, trên 100K là 0.50/2.50 — xem haiku_rate()
    "claude-haiku-5-5": (0.10, 0.50),
    "claude-haiku-4-5": (1.0, 5.0),
}
CACHE_READ_MULT = {
    "claude-fable-5-2": 0.025, "claude-mythos-5-2": 0.025,
    "claude-fable-5-1": 0.025, "claude-mythos-5-1": 0.025,
    "claude-opus-5-5": 0.05, "claude-sonnet-5-5": 0.05,
}
# fast mode (Opus 5.5 / 5 / 4.8) tính theo giá premium
FAST_PRICES = {"claude-opus-5-5": (8.0, 40.0), "claude-opus-5": (10.0, 50.0), "claude-opus-4-8": (10.0, 50.0)}


def rate_for(model, fast, prompt_tokens):
    if model == "claude-haiku-5-5" and prompt_tokens > 100_000:
        return (0.50, 2.50)
    return (FAST_PRICES if fast else {}).get(model) or PRICES.get(model)


LOCAL = datetime.now().astimezone().tzinfo


def day_start(d):
    return d.replace(hour=0, minute=0, second=0, microsecond=0)


def parse_range(tokens, now=None):
    """Trả (since, until, nhãn). Cả hai là datetime có tzinfo local; until là mốc loại trừ."""
    now = now or datetime.now(LOCAL)
    today = day_start(now)
    s = " ".join(tokens).strip().lower()

    if not s or s in ("today", "hôm nay", "hom nay", "nay", "ngày hôm nay"):
        return today, today + timedelta(days=1), "hôm nay"
    if s in ("yesterday", "hôm qua", "hom qua", "qua"):
        return today - timedelta(days=1), today, "hôm qua"
    if s in ("all", "tất cả", "tat ca", "toàn bộ", "toan bo", "forever"):
        return datetime.fromtimestamp(0, LOCAL), now, "toàn bộ"
    if s in ("week", "this week", "tuần này", "tuan nay"):
        start = today - timedelta(days=today.weekday())
        return start, now, "tuần này (từ thứ Hai)"
    if s in ("last week", "tuần trước", "tuan truoc"):
        end = today - timedelta(days=today.weekday())
        return end - timedelta(days=7), end, "tuần trước"
    if s in ("month", "this month", "tháng này", "thang nay"):
        return today.replace(day=1), now, "tháng này"
    if s in ("last month", "tháng trước", "thang truoc"):
        end = today.replace(day=1)
        start = (end - timedelta(days=1)).replace(day=1)
        return start, end, "tháng trước"

    # cửa sổ trượt: 30m / 6h / 7d / 2w
    m = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(m|min|phút|phut|h|giờ|gio|d|ngày|ngay|w|tuần|tuan)", s)
    if m:
        n = float(m.group(1))
        unit = m.group(2)
        if unit in ("m", "min", "phút", "phut"):
            delta, name = timedelta(minutes=n), f"{n:g} phút gần nhất"
        elif unit in ("h", "giờ", "gio"):
            delta, name = timedelta(hours=n), f"{n:g} giờ gần nhất"
        elif unit in ("w", "tuần", "tuan"):
            delta, name = timedelta(weeks=n), f"{n:g} tuần gần nhất"
        else:
            delta, name = timedelta(days=n), f"{n:g} ngày gần nhất"
        return now - delta, now, name

    # ISO: 2026-09-01  hoặc  2026-09-01..2026-09-15 (bao gồm cả hai đầu)
    iso = r"(\d{4}-\d{2}-\d{2})"
    m = re.fullmatch(iso + r"\s*(?:\.\.|to|đến|den|-)\s*" + iso, s)
    if m:
        a = datetime.strptime(m.group(1), "%Y-%m-%d").replace(tzinfo=LOCAL)
        b = datetime.strptime(m.group(2), "%Y-%m-%d").replace(tzinfo=LOCAL)
        return a, b + timedelta(days=1), f"{m.group(1)} → {m.group(2)}"
    m = re.fullmatch(iso, s)
    if m:
        a = datetime.strptime(m.group(1), "%Y-%m-%d").replace(tzinfo=LOCAL)
        return a, a + timedelta(days=1), m.group(1)

    raise SystemExit(
        f"Không hiểu khoảng thời gian {s!r}.\n"
        "Dùng: today | yesterday | 7d | 24h | week | month | 2026-09-01 | 2026-09-01..2026-09-15 | all"
    )


class Bucket:
    __slots__ = ("req", "inp", "out", "think", "cw5", "cw1h", "cr", "cost", "unpriced", "sessions")

    def __init__(self):
        self.req = self.inp = self.out = self.think = self.cw5 = self.cw1h = self.cr = 0
        self.cost = 0.0
        self.unpriced = False
        self.sessions = set()

    @property
    def total(self):
        return self.inp + self.out + self.cw5 + self.cw1h + self.cr

    def add(self, other):
        self.req += other.req
        self.inp += other.inp
        self.out += other.out
        self.think += other.think
        self.cw5 += other.cw5
        self.cw1h += other.cw1h
        self.cr += other.cr
        self.cost += other.cost
        self.unpriced |= other.unpriced
        self.sessions |= other.sessions


HOME = os.path.expanduser("~")


def tilde(path: str) -> str:
    if path == HOME:
        return "~"
    if path.startswith(HOME + "/"):
        return "~" + path[len(HOME):]
    return path


def scan(projects_dir, since, until, include_sidechain=True, dedupe=True):
    root = Path(projects_dir)
    # đệ quy: subagent nằm ở <project>/<session>/subagents/agent-*.jsonl
    files = sorted(root.rglob("*.jsonl"))
    seen = set()
    by = {k: defaultdict(Bucket) for k in ("day", "model", "project", "session", "hour")}
    total = Bucket()
    side = Bucket()
    adv = Bucket()
    proj_label = {}  # tên thư mục transcript → cwd ngắn nhất từng thấy (gốc project)
    sess_label = {}  # sessionId → cwd ngắn nhất từng thấy
    first_ts = last_ts = None

    for f in files:
        # bỏ nhanh file mà mtime đã cũ hơn đầu khoảng (transcript chỉ ghi thêm)
        try:
            if datetime.fromtimestamp(f.stat().st_mtime, LOCAL) < since:
                continue
        except OSError:
            continue
        fallback_proj = f.relative_to(root).parts[0]
        for line in f.open(errors="replace"):
            if '"usage"' not in line:
                continue
            try:
                d = json.loads(line)
            except ValueError:
                continue
            if d.get("type") != "assistant":
                continue
            msg = d.get("message") or {}
            u = msg.get("usage")
            if not isinstance(u, dict):
                continue
            model = msg.get("model") or "?"
            if model == "<synthetic>":
                continue
            if dedupe:
                key = (d.get("requestId"), msg.get("id"), d.get("sessionId"))
                if key in seen:
                    continue
                seen.add(key)
            ts_raw = d.get("timestamp")
            if not ts_raw:
                continue
            try:
                ts = datetime.fromisoformat(ts_raw.replace("Z", "+00:00")).astimezone(LOCAL)
            except ValueError:
                continue
            if not (since <= ts < until):
                continue
            is_side = bool(d.get("isSidechain"))
            if is_side and not include_sidechain:
                continue

            fast = u.get("speed") == "fast"
            # usage cấp trên chỉ cộng các iteration "message"; lượt advisor nằm riêng trong
            # iterations (type advisor_message) và không có trong số cấp trên. Phần chia cache
            # 5m/1h cấp trên cũng chỉ phản ánh iteration đầu, nên khi có iterations thì cộng từ đó.
            parts = []  # (nhãn model, model để tra giá, khối usage)
            for it in u.get("iterations") or [u]:
                if it.get("type") == "advisor_message":
                    m = it.get("model") or model
                    parts.append((m + " (advisor)", m, it))
                else:
                    parts.append((model, model, it))
            # thinking chỉ có ở cấp trên — gắn vào iteration message đầu tiên
            think_total = (u.get("output_tokens_details") or {}).get("thinking_tokens") or 0

            subs = []
            for label_model, price_model, x in parts:
                cc = x.get("cache_creation") or {}
                b = Bucket()
                b.inp = x.get("input_tokens") or 0
                b.out = x.get("output_tokens") or 0
                b.cw5 = cc.get("ephemeral_5m_input_tokens") or 0
                b.cw1h = cc.get("ephemeral_1h_input_tokens") or 0
                if not cc:
                    b.cw5 = x.get("cache_creation_input_tokens") or 0
                b.cr = x.get("cache_read_input_tokens") or 0
                rate = rate_for(price_model, fast, b.inp + b.cw5 + b.cw1h + b.cr)
                if rate:
                    inr, outr = rate
                    crr = inr * CACHE_READ_MULT.get(price_model, 0.1)
                    b.cost = (
                        b.inp * inr + b.cw5 * inr * 1.25 + b.cw1h * inr * 2.0 + b.cr * crr + b.out * outr
                    ) / 1_000_000
                else:
                    b.unpriced = True
                subs.append((label_model, b))
            # mỗi bản ghi assistant = 1 request; lượt advisor đếm riêng làm 1 request trong model của nó
            first_main = True
            for label_model, b in subs:
                if label_model.endswith(" (advisor)"):
                    b.req = 1
                elif first_main:
                    b.req = 1
                    b.think = think_total
                    first_main = False

            cwd = d.get("cwd") or ""
            best = proj_label.get(fallback_proj)
            if cwd and (best is None or len(cwd) < len(best)):
                proj_label[fallback_proj] = cwd
            proj = fallback_proj
            sid = d.get("sessionId") or "?"
            if cwd and len(cwd) < len(sess_label.get(sid, cwd + "x")):
                sess_label[sid] = cwd
            for label_model, b in subs:
                b.sessions = {sid}
                total.add(b)
                if is_side:
                    side.add(b)
                if label_model.endswith(" (advisor)"):
                    adv.add(b)
                by["day"][ts.strftime("%Y-%m-%d")].add(b)
                by["model"][label_model + (" (fast)" if fast else "")].add(b)
                by["project"][proj].add(b)
                by["session"][sid].add(b)
                by["hour"][ts.strftime("%Y-%m-%d %H:00")].add(b)
            first_ts = ts if first_ts is None or ts < first_ts else first_ts
            last_ts = ts if last_ts is None or ts > last_ts else last_ts

    # đổi khoá sang đường dẫn đọc được, gộp các khoá trùng nhãn
    def relabel(view, label_of):
        merged = defaultdict(Bucket)
        for k, v in view.items():
            merged[label_of(k)].add(v)
        return dict(merged)

    by["project"] = relabel(by["project"], lambda k: tilde(proj_label.get(k, k)) or k)
    by["session"] = relabel(
        by["session"], lambda k: f"{k[:8]}  {tilde(sess_label.get(k, ''))}"
    )
    return total, side, adv, by, first_ts, last_ts


def human(n):
    if n >= 1_000_000_000:
        return f"{n / 1_000_000_000:.2f}B"
    if n >= 1_000_000:
        return f"{n / 1_000_000:.2f}M"
    if n >= 1_000:
        return f"{n / 1_000:.1f}K"
    return str(n)


def table(title, buckets, limit=None):
    rows = sorted(buckets.items(), key=lambda kv: -kv[1].total)
    if limit:
        rows = rows[:limit]
    if not rows:
        return ""
    w = max(len(k) for k, _ in rows)
    w = min(max(w, len(title)), 46)
    out = [f"\n{title}", "─" * (w + 46)]
    out.append(f"{'':{w}}  {'tổng':>9} {'in':>8} {'cache W':>9} {'cache R':>9} {'out':>8} {'$':>8}")
    for k, b in rows:
        if len(k) <= w:
            label = k
        elif "  " in k:  # dòng session: giữ id ở đầu, cắt phần đuôi đường dẫn
            head, tail = k.split("  ", 1)
            keep = w - len(head) - 3
            label = f"{head}  …{tail[-keep:]}" if keep > 4 else k[:w]
        else:
            label = "…" + k[-(w - 1):]
        cost = "  n/a" if b.unpriced and b.cost == 0 else f"{b.cost:.2f}"
        out.append(
            f"{label:{w}}  {human(b.total):>9} {human(b.inp):>8} {human(b.cw5 + b.cw1h):>9} "
            f"{human(b.cr):>9} {human(b.out):>8} {cost:>8}"
        )
    return "\n".join(out)


def main():
    p = argparse.ArgumentParser(add_help=True)
    p.add_argument("range", nargs="*", help="today | yesterday | 7d | week | 2026-09-01..2026-09-15 | all")
    p.add_argument("--by", default="", help="day,model,project,session,hour (mặc định: tự chọn)")
    p.add_argument("--top", type=int, default=10, help="số dòng mỗi bảng (mặc định 10)")
    p.add_argument("--json", action="store_true")
    p.add_argument("--no-sidechain", action="store_true", help="bỏ token của subagent")
    p.add_argument("--no-dedupe", action="store_true",
                   help="đếm cả bản ghi trùng requestId — tái hiện con số phóng đại của stats-cache.json")
    p.add_argument("--projects-dir", default=os.path.expanduser("~/.claude/projects"))
    a = p.parse_args()

    since, until, label = parse_range(a.range)
    total, side, adv, by, first_ts, last_ts = scan(
        a.projects_dir, since, until,
        include_sidechain=not a.no_sidechain, dedupe=not a.no_dedupe,
    )

    if a.json:
        def dump(b):
            return {
                "requests": b.req, "sessions": len(b.sessions),
                "input": b.inp, "cache_write_5m": b.cw5, "cache_write_1h": b.cw1h,
                "cache_read": b.cr, "output": b.out, "thinking": b.think,
                "total": b.total, "cost_usd": round(b.cost, 4),
            }
        print(json.dumps({
            "range": {"label": label, "since": since.isoformat(), "until": until.isoformat()},
            "total": dump(total),
            "sidechain": dump(side),
            "advisor": dump(adv),
            "by": {k: {n: dump(b) for n, b in v.items()} for k, v in by.items()},
        }, ensure_ascii=False, indent=2))
        return

    print(f"Token Claude Code — {label}" + ("  [KHÔNG khử trùng lặp]" if a.no_dedupe else ""))
    print(f"{since:%Y-%m-%d %H:%M} → {until:%Y-%m-%d %H:%M}  ({LOCAL})")
    if total.req == 0:
        print("\nKhông có request nào trong khoảng này.")
        return
    print(f"Hoạt động thật: {first_ts:%Y-%m-%d %H:%M} → {last_ts:%Y-%m-%d %H:%M}")
    print()
    print(f"  Tổng token      {human(total.total):>10}   ({total.total:,})")
    print(f"    input mới     {human(total.inp):>10}")
    print(f"    cache write   {human(total.cw5 + total.cw1h):>10}   (5m {human(total.cw5)} · 1h {human(total.cw1h)})")
    print(f"    cache read    {human(total.cr):>10}")
    print(f"    output        {human(total.out):>10}   (trong đó thinking {human(total.think)})")
    print(f"  Request         {total.req:>10,}   ·  {len(total.sessions)} session")
    if side.req:
        print(f"    subagent      {side.req:>10,} req · {human(side.total)} token · ~${side.cost:,.2f}")
    if adv.req:
        print(f"    advisor       {adv.req:>10,} lượt · {human(adv.total)} token · ~${adv.cost:,.2f}")
    if total.unpriced:
        print(f"  Chi phí ước    ~${total.cost:,.2f}   (có model chưa có bảng giá — thiếu phần đó)")
    else:
        print(f"  Chi phí ước    ~${total.cost:,.2f}   (giá API, gói thuê bao không tính tiền này)")

    views = [v.strip() for v in a.by.split(",") if v.strip()]
    if not views:
        span_days = (until - since).days
        views = ["model", "project"] + (["day"] if span_days > 1 else ["hour"])
    names = {"day": "Theo ngày", "model": "Theo model", "project": "Theo project",
             "session": "Theo session", "hour": "Theo giờ"}
    for v in views:
        if v not in by:
            print(f"\n(bỏ qua --by {v}: không hợp lệ)", file=sys.stderr)
            continue
        print(table(names[v], by[v], limit=a.top))


if __name__ == "__main__":
    main()
