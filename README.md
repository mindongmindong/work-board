# 작업 현황판

팀장 에이전트(사람과 이야기하는 창)와 팀원 에이전트들이 하는 일을 한 화면에 보여 주는 내 맥 전용 현황판입니다.

- 할 일마다 카드 한 장: 지금 어느 단계(조사 · 고치기 · 검사 · 병합 대기 · 합침)인지, 내가 정할 것이 있는지.
- 팀원이 알린 소식 · 질문 · 끝냄이 그 카드에 붙습니다.
- 오른쪽 대화 패널(늘 열림)에 쓴 말은 팀장에게 갑니다. 팀장의 답 · 팀원 소식도 여기에 붙고, 말 묶음마다 어느 카드 · 누구 말인지 보입니다.
- 「내 차례」(정할 것 · 직접 할 일, 오래 기다린 순)는 대화 패널 위 줄에서 열립니다. 사무실의 사장 책상을 눌러도 열립니다.
- 보기 세 가지: 사무실(처음) · 칸반 · 그래프. 마지막으로 고른 보기를 기억합니다. 그래프는 확대 · 화면에 맞추기 · 미니맵 · 끌어 옮기기가 됩니다.
- 위 줄에 Claude 사용량(5시간 · 주간 작은 막대와 %, 다시 차는 시각)이 보입니다. 누르면 계정마다 5시간 · 주간 · Fable 막대와 오늘 5시간 사용률 선 그래프가 열리고, 80%를 넘으면 막대가 노랗게 됩니다. Orca가 남기는 `orca-usage-readings.json`(숫자만 있음)을 읽고, 하루치를 `usage-history.json`(git 제외)에 쌓습니다.
- 사무실 사람을 그림으로 바꿀 수 있습니다. `art/local/manifest.json`이 있으면 책상은 정면에서 본 단순한 판이 되고, 사람 자리에 그 폴더의 그림이 앉습니다. 없으면 지금 그림 그대로입니다(`office.html?art=0`으로 비교). `art/`는 git에 들어가지 않습니다.
  `{"workers":["e/p1","e/p2"], "boss":"e/boss", "lead":"e/lead"}`: 일꾼은 카드 번호 순서로 돌아가며 고릅니다. 파일은 `art/local/<이름>-<상태>.gif`(움직임)와 같은 이름의 `.png`(첫 장, 움직임 줄이기 설정일 때)입니다.
  일꾼 상태 `work` · `rest` · `hand` · `check`(검사 단계), 사장 `idle` · `wait`(내 차례 있음), 팀장 `work` · `rest`. 그림은 정사각형 바탕 투명, 배 높이에서 잘린 모습이 아래 끝에 닿게 둡니다.
- Bitbucket 저장소를 넣으면 내 PR 의 검사 상태와 돌고 있는 파이프라인도 보입니다.

**맥 전용입니다.** 서버는 내 맥 안에서만 열립니다(127.0.0.1). 다른 사람이 망으로 내 현황판을 열 수 없습니다.
python3 표준 기능만 씁니다. 설치할 라이브러리가 없습니다.

## 구조

사람은 팀장 에이전트 하나와만 이야기합니다. 팀장이 할 일을 나눠 팀원 에이전트들에게 맡기고, 팀원은 저마다 자기 git 워크트리에서 일합니다.
현황판은 그 사이에서 오가는 소식을 모아 보여 주고, 사람이 쓴 말을 팀장에게 전합니다.

```mermaid
flowchart LR
  U["사람<br/>(브라우저로 현황판을 봄)"]
  subgraph B["현황판 서버 · 127.0.0.1"]
    S["카드 · 대화 기록<br/>status.json · feed.json"]
  end
  L["팀장 에이전트<br/>사람과 이야기하는 창"]
  W1["팀원 에이전트 1<br/>워크트리 A"]
  W2["팀원 에이전트 2<br/>워크트리 B"]
  P["Bitbucket PR · 파이프라인<br/>(넣었을 때만)"]

  U -- "채팅 칸에 쓴 말" --> S
  S -- "보여 줌: 단계 · 정할 것 · 답" --> U
  S -- "사람의 말 전달<br/>(hook · tmux · Orca)" --> L
  L -- "답 옮기기(Stop 훅)<br/>카드 고치기" --> S
  L -- "일 맡기기 · 지시" --> W1 & W2
  W1 & W2 -- "단계 · 질문 · 끝냄<br/>(board.sh 또는 Orca 메일)" --> S
  W1 & W2 -. "PR 올림" .-> P
  P -. "검사 상태 읽기" .-> S
```

- 사람 → 팀장: 현황판 채팅 칸 또는 팀장 창에 직접 씁니다.
- 팀장 → 팀원: 팀장이 팀원 창에 직접 지시합니다. plain 방식에서 현황판은 이 길을 거치지 않습니다.
- 팀원 → 현황판: 팀원이 단계가 바뀔 때마다 스스로 알립니다. 현황판은 그걸로 카드의 단계와 자리 그림을 바꿉니다.

## 워크트리

git 워크트리는 저장소 하나에서 가지(branch)마다 따로 꺼낸 작업 폴더입니다.
커밋 기록은 원래 저장소와 같이 쓰고, 파일이 놓인 폴더만 다릅니다.

**팀원마다 워크트리 하나를 줍니다.** 에이전트 여럿이 한 폴더에서 같이 고치면 서로의 고침을 덮어씁니다.
폴더와 가지를 팀원마다 따로 두면 서로 부딪치지 않고, 끝난 일은 그 가지에서 PR 로 올라갑니다.

```sh
# 팀원 하나 몫: 새 가지 login-fix 를 develop 에서 따서 ../login-fix 폴더에 꺼냄
git -C <저장소> worktree add -b login-fix ../login-fix origin/develop
# 그 폴더에서 팀원 에이전트를 띄움
cd ../login-fix && claude        # 또는 codex 등
# 일이 끝나 합쳐진 뒤 정리
git -C <저장소> worktree remove ../login-fix
git -C <저장소> worktree list    # 남은 워크트리 보기
```

현황판이 워크트리로 하는 일:

- **팀원 이름**: plain 방식에서 팀원 이름은 `board.sh` 를 부른 워크트리 폴더 이름입니다. 그래서 폴더 이름을 하는 일로 지으면 현황판에서 알아보기 쉽습니다.
- **폴더 찾기**: 설정의 `worktrees` 에 저장소(또는 저장소들이 있는 폴더)를 적으면, 서버가 `git worktree list` 로 팀원 이름에 맞는 폴더와 가지를 찾아 팀원 목록에 보여 줍니다.
- **PR 이어 붙이기**: Bitbucket `repo` 를 넣었으면, 팀원 워크트리의 가지에서 열린 PR 을 그 팀원의 카드에 저절로 붙입니다. 팀장이 PR 번호를 따로 적지 않아도 됩니다.
- orca 방식에서는 Orca 가 팀원 워크트리를 만들고 지웁니다. 현황판은 Orca 가 알려 준 폴더에서 가지만 읽습니다.

### 현황판 자체를 고칠 때

이 폴더가 지금 켜져 있는 현황판이기도 합니다. 큰 고침은 이 저장소의 워크트리를 따로 만들어 다른 포트로 띄워 시험합니다.

```sh
git -C <이 폴더> worktree add -b board-change ../board-change main
cd ../board-change
cp config.example.json config.json         # "port" 를 다른 값(예: 7051)으로, "agents" 는 "plain" 으로
cp status.example.json status.json         # 시험용 카드
python3 server.py                          # http://127.0.0.1:7051 에서 확인
```

켜져 있는 현황판의 `config.json` 을 그대로 베끼지 않습니다. 그러면 시험 서버도 진짜 팀장에게 말을 보내고 진짜 카드를 고칩니다.

다 되면 main 에 합치고, 켜져 있는 현황판 서버를 다시 켭니다. 카드 · 대화 · 설정 파일은 저장소에 올라가지 않습니다(`.gitignore` 가 코드 파일만 허용).

## 에이전트 연결 방식 두 가지

설정 파일(`config.json`)의 `"agents"` 로 고릅니다. 기본은 `plain` 입니다.

### plain: 어떤 에이전트든

- 팀원은 git 워크트리 하나에서 일하는 아무 에이전트입니다(Claude Code · Codex · 사람).
- 팀원은 작은 명령 하나로 현황판에 스스로 알립니다.

  ```sh
  board.sh status <카드> "[조사] 한 줄"   # 단계가 바뀔 때
  board.sh ask    <카드> "질문"           # 팀장에게 물을 때
  board.sh done   <카드> "결과"           # 끝났을 때
  ```

- 팀원 이름은 그 워크트리 폴더 이름입니다(`BOARD_WHO` 로 바꿀 수 있음).
- 마지막 소식 뒤로 `quiet_minutes`(기본 15분) 넘게 조용하면 쉬는 팀원으로 보입니다.
- 현황판에 쓴 말과 팀원의 질문 · 끝냄은 `inbox.jsonl` 에 쌓이고, 아래 두 방법 가운데 하나로 팀장에게 갑니다.

| 전달 방법(`"deliver"`) | 어떻게 | 못 하는 것 |
| --- | --- | --- |
| `hook`(기본) | 팀장 Claude Code 의 훅이 안 읽은 말을 꺼내 줍니다. 팀장이 일하는 중이면 그 차례가 끝날 때, 쉬는 중이면 다음에 말을 걸 때 받습니다. 말이 오면 맥 알림 「팀장에게 말 있음」이 뜹니다. | 쉬고 있는 팀장을 깨우지 못합니다. 알림을 보고 사람이 팀장 창에 아무 말이나 한 번 넣어야 합니다. Claude Code 가 아닌 팀장(Codex 등)은 훅이 없어 직접 `inbox.jsonl` 을 읽어야 합니다. |
| `tmux` | 팀장이 tmux 창에서 돌 때, 그 창(`tmux_target`)에 말을 바로 입력합니다. 쉬는 팀장도 바로 받습니다. | 팀장이 그 창에서 일하는 중이면 입력이 다음 차례로 밀리거나 쓰던 줄에 섞일 수 있습니다. tmux 가 없거나 창 이름이 틀리면 「팀장 창에 못 보냄」으로 표시됩니다. 창 안 화면이 Claude Code 가 아니어도 그대로 입력됩니다. |

plain 에서 현황판은 팀원에게 말을 전하지 않습니다. 팀장의 답은 팀장이 팀원 창에 직접 보냅니다.

### orca: Orca 를 쓸 때

팀원 목록 · 쉬는지, 팀장과 팀원의 메일, 현황판 말 전달을 모두 Orca 명령으로 합니다.
팀장이 팀원을 띄우면 그 dispatch ID 를 카드에 넣고, 팀원은 단계마다 `[조사]` 같은 제목으로 Orca 메일을 보냅니다.

## 준비물

- python3: 맥에 기본으로 있습니다. 없다고 나오면 터미널에서 `xcode-select --install` 을 실행하세요.
- plain · tmux 방식이면 tmux(`brew install tmux`).
- orca 방식이면 Orca 앱, 팀장이 쓰는 Orca 실행 ID(`run_…`), 팀장 창 주소(`orca_session_id:…`).
- PR 을 보려면 twg(Bitbucket 읽기)와 저장소 이름(`작업공간/저장소`), Bitbucket 에 보이는 내 이름. 없으면 PR 칸만 비고 나머지는 됩니다.

## 설치

1. 이 저장소를 계속 둘 곳에 받습니다. 이 폴더가 그대로 현황판이 됩니다. 나중에 옮기면 설치를 다시 해야 합니다.
2. 터미널에서 실행합니다.

   ```sh
   bash <이 폴더>/install.sh
   ```

3. 묻는 값을 넣습니다. 연결 방식(plain · orca), plain 이면 전달 방법(hook · tmux)을 먼저 묻습니다.
   대괄호 안 값이 기본값이고, Enter 만 누르면 그 값을 씁니다.
   어느 프로젝트를 볼지도 여기서 정합니다(아래 「어느 프로젝트를 보는지」).
4. 끝나면 `http://127.0.0.1:7050/` 을 브라우저로 엽니다.
5. 팀장 창에 한 번 말합니다: 「`<이 폴더>/AGENTS.md` 를 읽고 그대로 현황판을 관리해 줘」.

### 어느 프로젝트를 보는지

현황판 코드에는 프로젝트가 정해져 있지 않습니다. 설치 때 넣는 세 값이 현황판을 한 프로젝트에 잇습니다.

| 설치 때 묻는 것 | 넣는 값 | 쓰는 곳 |
| --- | --- | --- |
| 팀장 창이 일하는 프로젝트 폴더(`BOARD_PROJECT`) | 팀장 에이전트를 띄우는 폴더 | 그 폴더의 `.claude/settings.local.json` 에 훅을 넣습니다. 이 폴더에서 띄운 팀장만 현황판과 말을 주고받습니다. |
| 팀원 워크트리가 있는 곳(`BOARD_WORKTREES` → `worktrees`) | 팀원 워크트리를 만드는 git 저장소, 또는 저장소 여럿이 든 폴더 | 팀원 폴더와 가지를 찾습니다. |
| Bitbucket 저장소(`BOARD_REPO` → `repo`) | `작업공간/저장소` | 그 저장소의 PR 과 파이프라인을 읽어 카드에 붙입니다. 하나만 넣을 수 있습니다. |

- 현황판 하나는 팀장 창 하나를 봅니다. 프로젝트를 바꾸려면 설치를 다시 해서 위 값을 바꿉니다.
- 두 프로젝트를 동시에 보려면 이 저장소를 다른 폴더에 하나 더 받고, 다른 포트로 따로 설치합니다.
- 팀원에게는 팀장이 일을 맡길 때 어느 저장소의 어느 워크트리에서 일할지 정해 줍니다(「워크트리」).

설치 대본이 하는 일

- 필요한 도구가 있는지 봅니다. 없으면 무엇을 하라고 한 줄로 알려 줍니다.
- 넣은 값을 이 폴더의 `config.json` 에 씁니다. 있던 다른 값은 그대로 둡니다. 값을 바꾸려면 설치를 다시 하면 됩니다.
- 현황판 서버를 맥 서비스(launchd)로 켭니다. 맥에 로그인할 때마다 저절로 켜집니다.
- 팀장 프로젝트의 `.claude/settings.local.json` 에 훅을 더합니다.
  - 답 옮기기(`mirror-hook.py`, Stop): 팀장이 답을 마칠 때마다 그 답을 현황판에 붙입니다.
  - 받은 말(`inbox-hook.py`, UserPromptSubmit · Stop): plain · hook 방식일 때만. 현황판에서 온 말을 팀장에게 보여 줍니다.
  - 있던 설정은 지우지 않고 더하기만 합니다. 고치기 전에 사본(`settings.local.json.bak-날짜`)을 남깁니다.

여러 번 실행해도 서비스와 훅이 겹치지 않습니다.

묻지 않고 설치하려면 값을 앞에 붙입니다.

```sh
BOARD_YES=1 BOARD_AGENTS=plain BOARD_DELIVER=hook BOARD_WORKTREES=~/작업/프로젝트 \
BOARD_PROJECT=~/작업/프로젝트 BOARD_PORT=7050 bash install.sh
```

그 밖의 값: `BOARD_TMUX`(tmux 창), `BOARD_ORCA` · `BOARD_RUN` · `BOARD_LEAD`(orca), `BOARD_REPO` · `BOARD_NAME` · `BOARD_TWG`(PR), `BOARD_FEATURES`(시안 폴더).

## 설정(`config.json`)

`config.example.json` 이 보기입니다. 설치 대본이 묻지 않는 값은 직접 고친 뒤 서버를 다시 켜세요.

| 키 | 뜻 | 기본 |
| --- | --- | --- |
| `agents` | `plain` 또는 `orca` | `plain` |
| `deliver` | plain 의 전달 방법 `hook` 또는 `tmux` | `hook` |
| `tmux_target` | tmux 창 이름 | `lead` |
| `quiet_minutes` | 이만큼 소식이 없으면 쉬는 팀원 | 15 |
| `usage` | Claude 사용량을 읽을 파일. `""`이면 안 보임 | `~/Library/Application Support/orca/orca-usage-readings.json` |
| `notify` | hook 방식에서 맥 알림을 띄울지 | `true` |
| `worktrees` | 팀원 워크트리가 있는 git 저장소(또는 저장소들이 있는 폴더) | 없음 |
| `repo` · `me` · `twg` | Bitbucket 저장소 · 내 이름 · twg 위치 | 비면 PR 안 봄 |
| `envs` | 가지가 닿는 환경(그래프의 배포 환경 칸) | `develop → dev`, `release/ → staging(기다림)` |
| `features` | 현황판 `/f/` 로 보일 시안 · 캡처 폴더 | 이 폴더의 `features` |
| `orca` · `run` · `lead` | orca 방식의 명령 위치 · 실행 ID · 팀장 창 | |
| `port` | 서버 포트 | 7050 |

## 켜고 끄기

- 끄기: `launchctl bootout gui/$(id -u)/local.work-board`
- 켜기: `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.work-board.plist`
- 포트를 7050 이 아닌 값으로 했다면 이름이 `local.work-board.<포트>` 입니다.
- 서버가 멈추면 맥이 저절로 다시 켭니다. 문제가 있으면 이 폴더의 `server.log` 를 보세요.

## 새 판 받기

`git pull` 한 뒤 「끄기」 → 「켜기」 하세요. 카드 · 대화 · 설정(`status.json` · `feed.json` · `config.json` 등)은
`.gitignore` 로 저장소 밖에 있어 지워지지 않습니다.

## 지우기

```sh
bash <이 폴더>/uninstall.sh
```

서버와 자동 켜기를 지우고, 팀장 프로젝트에서 이 현황판의 훅만 뺍니다. 이 폴더는 남깁니다.
카드와 대화 자료까지 지우려면 그 뒤 폴더를 휴지통에 넣으세요.

## 파일

| 파일 | 하는 일 |
| --- | --- |
| `server.py` | 서버. 카드 · 대화 · 팀원 목록 · PR 을 읽고 씁니다 |
| `index.html` · `graph.*` · `office.*` · `chat.*` · `kinds.js` · `tip.js` | 화면(사무실 · 칸반 · 그래프 · 채팅 · 도움말 상자) |
| `kinds.json` | 일 종류와 단계 목록 |
| `board.sh` | 팀원이 현황판에 알리는 명령(plain) |
| `reply.sh` | 팀장이 카드에 답을 붙이는 명령 |
| `mirror-hook.py` · `inbox-hook.py` | 팀장 Claude Code 훅(답 옮기기 · 받은 말) |
| `install.sh` · `uninstall.sh` | 설치 · 지우기 |
| `AGENTS.md` | 팀장 에이전트가 읽는 안내 |
| `status.example.json` · `config.example.json` | 빈 카드 파일 · 설정 보기 |
