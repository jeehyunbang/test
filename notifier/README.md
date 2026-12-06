# 새 업무 텔레그램 알림

팀 업무 보드에 새 업무가 등록되면 텔레그램으로 알려 줍니다.

보드는 claude.ai 페이지라서, 보안 규칙상 페이지에서 텔레그램으로 직접 요청을 보낼 수 없습니다.
그래서 Claude 예약 작업이 **1시간마다** 보드를 확인하고, 새 업무가 있으면 이 스크립트로 보냅니다.
알림은 최대 약 1시간 늦을 수 있습니다.

## 동작 순서 (예약 작업이 매번 실행)

1. 보드 데이터베이스의 `meta/telegram` 문서에서 마지막 확인 시각 `lastAt`(밀리초)을 읽습니다.
2. `tasks` 컬렉션 전체를 JSON 파일로 저장합니다.
3. `python3 notifier/telegram_notify.py tasks.json --since <lastAt>`를 실행합니다.
4. 출력 마지막 줄 `NEXT_SINCE=<값>`을 `meta/telegram`의 `lastAt`에 저장합니다.

보내기에 실패하면 `lastAt`이 실패한 업무 직전에 머무르므로, 다음 실행 때 그 업무부터 다시 보냅니다.

## 설정

1. 텔레그램에서 [@BotFather](https://t.me/BotFather)와 대화해 `/newbot`으로 봇을 만들고 **봇 토큰**을 받습니다.
2. 만든 봇에게 아무 메시지나 보냅니다. 그룹으로 받으려면 봇을 그룹에 초대한 뒤 그룹에 메시지를 보냅니다.
3. 브라우저에서 `https://api.telegram.org/bot<봇토큰>/getUpdates`를 열어 `"chat":{"id": ...}` 값을 확인합니다. 이것이 **채팅 ID**입니다. 그룹은 음수입니다.
4. Claude Code 클라우드 환경 설정(세션 제목 옆 환경 메뉴, Edit)에서 환경 변수 두 개를 추가합니다.
   - `TELEGRAM_BOT_TOKEN` = 봇 토큰
   - `TELEGRAM_CHAT_ID` = 채팅 ID
5. 같은 환경의 네트워크 허용 목록에 `api.telegram.org`가 있어야 합니다.

## 직접 시험해 보기

```bash
python3 notifier/telegram_notify.py notifier/sample_tasks.json --since 0 --dry-run
```
