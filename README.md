# 팀 업무 보드

팀의 모든 업무를 한 화면에서 보고, 원하는 업무를 가져가 진행 상황을 공유하는 사내 커뮤니케이션 툴입니다.
새 업무가 등록되면 **즉시 텔레그램으로 알림**을 보냅니다.

- 우선순위 P0 긴급 / P1 높음 / P2 보통 / P3 낮음. 배지를 눌러 바꾸거나 ↑↓, 드래그로 순서 변경
- 할 일 / 진행 중 / 완료 세 칸으로 팀 전체 업무 보기, 내 업무·담당자 없음·긴급만 보기, 분야 필터, 검색
- **가져가기**로 업무를 맡으면 "지금 누가 무엇을 하고 있나"에 진행률과 메모가 실시간으로 공유됨
- 최근 활동 기록

## 구성

| 파일 | 역할 |
|---|---|
| `server.js` | 서버. 화면 제공, 데이터 저장, 실시간 전송, 텔레그램 알림. 외부 라이브러리 없음 (Node.js 18 이상) |
| `public/index.html` | 보드 화면 |
| `seed.json` | 처음 실행할 때 넣는 시작 데이터 (예시 업무 포함) |
| `artifact/index.html` | 이전 claude.ai 버전 |

## Railway 환경 변수

| 이름 | 필수 | 설명 |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | 알림에 필요 | BotFather에서 받은 봇 토큰 |
| `TELEGRAM_CHAT_ID` | 알림에 필요 | 알림 받을 채팅 ID |
| `DATA_DIR` | 권장 | `/data` (Railway 볼륨을 이 경로에 연결). 없으면 다시 배포할 때마다 데이터가 초기화됨 |
| `BOARD_PASSWORD` | 선택 | 설정하면 접속할 때 팀 비밀번호를 물음 (아이디 칸은 아무거나) |
| `PUBLIC_URL` | 선택 | 알림 메시지에 넣을 보드 주소. 없으면 Railway 도메인을 자동으로 사용 |

## Railway 배포

1. Railway에서 **New Project → Deploy from GitHub repo → `jeehyunbang/test`**
2. 서비스의 **Variables**에 위 환경 변수 입력
3. 서비스를 우클릭하거나 **+ New → Volume**으로 볼륨을 만들고 Mount path를 `/data`로 지정
4. **Settings → Networking → Generate Domain**으로 주소 발급
5. 발급된 주소로 접속해 이름을 입력하고, 새 업무를 하나 등록해 텔레그램 알림 확인

배포 기록(Deploy Logs)에 `텔레그램 알림: 켜짐`이 보이면 환경 변수가 제대로 들어간 것입니다.

## 로컬 실행

```bash
node server.js
```

http://localhost:3000 에서 열립니다.
