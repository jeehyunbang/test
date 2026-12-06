#!/usr/bin/env python3
"""팀 업무 보드의 새 업무를 텔레그램으로 알립니다.

보드 데이터(tasks 컬렉션)를 JSON 파일로 받아, --since(밀리초) 이후에
등록된 업무마다 텔레그램 메시지를 한 건씩 보냅니다.

사용법:
  python3 telegram_notify.py tasks.json --since 1796537547000 [--dry-run]

환경 변수:
  TELEGRAM_BOT_TOKEN  BotFather에서 받은 봇 토큰
  TELEGRAM_CHAT_ID    알림을 받을 채팅(개인, 그룹) ID

마지막 줄에 다음 실행 때 --since로 넘길 값을 출력합니다:
  NEXT_SINCE=<밀리초>
보내기에 실패하면 그 업무 직전 시점을 NEXT_SINCE로 출력하고 종료 코드 1로
끝나므로, 다음 실행 때 실패한 업무부터 다시 보냅니다.
"""
import argparse
import json
import os
import sys
import urllib.parse
import urllib.request

BOARD_URL = "https://claude.ai/artifact/NJSwRRB9B6q53cSpLz77qD"
PRI = ["P0 긴급", "P1 높음", "P2 보통", "P3 낮음"]


def load_tasks(path):
    """db_list 파일(한 줄에 문서 하나), JSON 배열, {documents:[...]} 모두 받습니다."""
    with open(path, encoding="utf-8") as f:
        text = f.read()
    try:
        raw = json.loads(text)
    except json.JSONDecodeError:
        raw = [json.loads(l) for l in text.splitlines() if l.strip()]
    if isinstance(raw, dict) and "data" in raw and "id" in raw:
        raw = [raw]
    elif isinstance(raw, dict):
        raw = raw.get("documents") or raw.get("docs") or raw.get("results") or []
    tasks = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        body = item.get("data") if isinstance(item.get("data"), dict) else item
        tid = item.get("id") or str(item.get("path", "")).split("/")[-1]
        tasks.append({"id": tid, **body})
    return tasks


def new_tasks(tasks, since):
    out = [t for t in tasks if isinstance(t.get("created"), (int, float)) and t["created"] > since]
    return sorted(out, key=lambda t: t["created"])


def format_message(t):
    pri = t.get("pri")
    pri_label = PRI[pri] if isinstance(pri, int) and 0 <= pri < len(PRI) else "우선순위 없음"
    lines = ["[새 업무] " + str(t.get("title", "(제목 없음)")).strip(), f"우선순위: {pri_label}"]
    if t.get("tag"):
        lines.append(f"분야: {t['tag']}")
    desc = str(t.get("desc") or "").strip()
    if desc:
        lines.append("")
        lines.append(desc if len(desc) <= 300 else desc[:300] + "…")
    lines.append("")
    lines.append(f"보드에서 보기: {BOARD_URL}")
    return "\n".join(lines)


def send(token, chat_id, text):
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    data = urllib.parse.urlencode({"chat_id": chat_id, "text": text, "disable_web_page_preview": "true"}).encode()
    with urllib.request.urlopen(urllib.request.Request(url, data=data), timeout=20) as r:
        res = json.load(r)
    if not res.get("ok"):
        raise RuntimeError(res.get("description", "Telegram API error"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("tasks_json")
    ap.add_argument("--since", type=float, required=True, help="이 시각(밀리초) 이후 등록된 업무만 알림")
    ap.add_argument("--dry-run", action="store_true", help="보내지 않고 메시지만 출력")
    a = ap.parse_args()

    todo = new_tasks(load_tasks(a.tasks_json), a.since)
    print(f"새 업무 {len(todo)}건")
    if not todo:
        print(f"NEXT_SINCE={int(a.since)}")
        return 0

    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    if not a.dry_run and (not token or not chat_id):
        print("TELEGRAM_BOT_TOKEN 또는 TELEGRAM_CHAT_ID가 설정되지 않았습니다. 아무것도 보내지 않았습니다.", file=sys.stderr)
        print(f"NEXT_SINCE={int(a.since)}")
        return 2

    since = a.since
    for t in todo:
        msg = format_message(t)
        if a.dry_run:
            print("---\n" + msg)
        else:
            try:
                send(token, chat_id, msg)
            except Exception as e:  # 실패한 업무부터 다음에 다시 보냄
                print(f"보내기 실패 ({t.get('id')}): {e}", file=sys.stderr)
                print(f"NEXT_SINCE={int(since)}")
                return 1
            print(f"보냄: {t.get('id')} {t.get('title')}")
        since = t["created"]
    print(f"NEXT_SINCE={int(since)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
