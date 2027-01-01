#!/usr/bin/env python3
"""从飞书表格「收藏夹」拉取 Read Later / Watch Later / 网站 三张子表，生成 data/library.json。

用法：
    python3 scripts/sync_feishu.py

前置：本机已安装并登录 lark-cli（lark-cli auth status 可查看登录态）。
运行后把 data/library.json 一起 commit + push，GitHub Pages 即更新。
"""

import csv
import io
import json
import re
import subprocess
import sys
import urllib.parse
from datetime import datetime, timezone, timedelta
from pathlib import Path

SHEET_URL = "https://my.feishu.cn/sheets/C6eGsgeUdhiS0ItuNWOcAGPFnMd"
SHEET_RANGE = "A1:R2000"
SHEET_NAMES = ["Read Later", "Watch Later", "网站"]
OUT_PATH = Path(__file__).resolve().parent.parent / "data" / "library.json"

# 类型 -> 站点一级分类
KIND_GROUP = {
    "文章": "article",
    "播客": "podcast",
    "播客/访谈": "podcast",
    "TED": "video",
    "其他": "video",
    "纪录片": "video",
    "课程": "video",
    "电影": "video",
    "综艺": "video",
    "网站": "site",
}

# 域名 -> 来源平台（用于行首字标与筛选）
PLATFORM_BY_HOST = {
    "mp.weixin.qq.com": "公众号",
    "www.youtube.com": "YouTube",
    "youtube.com": "YouTube",
    "youtu.be": "YouTube",
    "movie.douban.com": "豆瓣",
    "www.douban.com": "豆瓣",
    "www.xiaoyuzhoufm.com": "小宇宙",
    "xyzfm.link": "小宇宙",
    "x.com": "X",
    "twitter.com": "X",
    "substack.com": "Substack",
    "www.substack.com": "Substack",
    "www.xiaohongshu.com": "小红书",
    "xhslink.cn": "小红书",
    "github.blog": "GitHub",
    "github.com": "GitHub",
    "www.bilibili.com": "Bilibili",
    "www.tiktok.com": "TikTok",
    "www.zhihu.com": "知乎",
}


def fetch_sheet(name: str) -> list[list[str]]:
    """调用 lark-cli 读取一张子表，返回去掉 [row=N] 前缀后的 CSV 二维数组。"""
    cmd = [
        "lark-cli", "sheets", "+csv-get",
        "--url", SHEET_URL,
        "--sheet-name", name,
        "--range", SHEET_RANGE,
        "--max-chars", "4000000",
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        sys.exit(f"[{name}] lark-cli 调用失败：\n{proc.stderr.strip() or proc.stdout.strip()}")

    payload = json.loads(proc.stdout)
    if not payload.get("ok"):
        sys.exit(f"[{name}] 读取失败：{json.dumps(payload.get('error'), ensure_ascii=False)}")

    data = payload["data"]
    if data.get("has_more"):
        sys.exit(f"[{name}] 数据被截断（has_more=true），请把 SHEET_RANGE 调大后重试")

    # 保留行号：annotated_csv 的 [row=N] 是唯一可信的行号来源
    rows = []
    for raw in data["annotated_csv"].split("\n"):
        match = re.match(r"^\[row=(\d+)\] ", raw)
        row_no = int(match.group(1)) if match else 0
        rows.append((row_no, raw[match.end():] if match else raw))

    parsed = list(csv.reader(io.StringIO("\n".join(text for _, text in rows))))
    result = [(rows[i][0], parsed[i]) for i in range(len(parsed))]
    if result:
        result[0] = (result[0][0], [h.strip() for h in result[0][1]])
    return result


def host_of(url: str) -> str:
    try:
        parsed = urllib.parse.urlparse(url)
    except ValueError:
        return ""
    if parsed.scheme not in ("http", "https", ""):
        # 自定义 scheme（如 weread://），没有域名，保留 scheme 便于辨认
        return f"{parsed.scheme}://"
    return (parsed.hostname or "").lower()


def platform_of(url: str) -> str:
    host = host_of(url)
    if host.endswith("://"):
        return "App 链接"
    if host in PLATFORM_BY_HOST:
        return PLATFORM_BY_HOST[host]
    if host.endswith(".substack.com"):
        return "Substack"
    return host.replace("www.", "") or "链接"


def split_tags(raw: str) -> list[str]:
    return [t.strip() for t in re.split(r"[,，]", raw or "") if t.strip()]


def normalize_status(raw: str) -> dict:
    """把 未读/已读/已读+收藏/未看/在看 归一成 state + starred。"""
    text = (raw or "").strip()
    if not text:
        # 网站类没有状态列，不能默认算已读
        return {"state": "none", "starred": False, "raw": ""}
    starred = "收藏" in text
    if text.startswith("未"):
        state = "todo"
    elif text in ("在看", "在听"):
        state = "doing"
    else:
        state = "done"
    return {"state": state, "starred": starred, "raw": text}


def build_items(sheet_name: str, rows: list[tuple[int, list[str]]]) -> list[dict]:
    if not rows:
        return []
    header = rows[0][1]
    index = {name: i for i, name in enumerate(header)}

    def cell(row: list[str], *names: str) -> str:
        for name in names:
            i = index.get(name)
            if i is not None and i < len(row):
                return row[i].strip()
        return ""

    items = []
    for row_no, row in rows[1:]:
        title = cell(row, "标题", "网站名")
        url = cell(row, "链接")
        if not title and not url:
            continue
        kind = cell(row, "类型") or "网站"
        status = normalize_status(cell(row, "状态"))
        slug = re.sub(r"[^a-z0-9]+", "-", sheet_name.lower()).strip("-")
        items.append({
            "id": f"{slug}-{row_no}",
            "pos": row_no,
            "title": title or url,
            "url": url,
            "source": cell(row, "作者/频道", "频道/up主"),
            "kind": kind,
            "group": KIND_GROUP.get(kind, "video"),
            "savedAt": cell(row, "保存时间"),
            "note": cell(row, "评论和备注"),
            "tags": split_tags(cell(row, "标签")),
            "status": status["raw"] or "未读",
            "state": status["state"],
            "starred": status["starred"],
            "platform": platform_of(url),
            "host": host_of(url),
            "sheet": sheet_name,
        })
    return items


def main() -> None:
    items = []
    for name in SHEET_NAMES:
        rows = fetch_sheet(name)
        items.extend(build_items(name, rows))
        print(f"  {name}: {len(rows) - 1} 行", file=sys.stderr)

    items.sort(key=lambda x: (x["savedAt"] or "", x["id"]), reverse=True)
    counts = {"total": len(items)}
    for key in ("article", "video", "podcast", "site"):
        counts[key] = sum(1 for x in items if x["group"] == key)
    counts["todo"] = sum(1 for x in items if x["state"] == "todo")
    counts["done"] = sum(1 for x in items if x["state"] == "done")
    counts["starred"] = sum(1 for x in items if x["starred"])

    payload = {
        "generatedAt": datetime.now(timezone(timedelta(hours=8))).strftime("%Y-%m-%d %H:%M"),
        "source": SHEET_URL,
        "counts": counts,
        "items": items,
    }
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"写入 {OUT_PATH} · {counts}", file=sys.stderr)


if __name__ == "__main__":
    main()
