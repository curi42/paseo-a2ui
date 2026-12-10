# paseo-a2ui

[Paseo](https://paseo.sh) 채팅에서 에이전트가 글 대신 **버튼, 입력 폼, 카드 같은 화면**으로 답할 수 있게 해 주는 플러그인입니다.
[A2UI (Agent-to-User Interface) v1.0](https://github.com/a2ui-project/a2ui) 규약의 기본 부품(basic catalog)을 따릅니다.

- 데스크톱, 웹, iOS, Android Paseo 앱에서 모두 보입니다. 부품을 React Native로 직접 그리기 때문입니다.
- 버튼을 누르면 입력한 값이 그 에이전트에게 메시지로 바로 전달됩니다.
- 외부 서버로 아무것도 보내지 않습니다. 화면 상태는 Paseo를 실행하는 컴퓨터에만 저장됩니다.

## 필요한 것

- Paseo **0.18.0 이상** (데몬과 앱 모두)
- Paseo 설정에서 플러그인 사용이 켜져 있을 것 (Settings → Plugins)
- Node.js와 npm (설치할 때 한 번 `npm install`)

## 설치

```bash
git clone https://github.com/curi42/paseo-a2ui.git
cd paseo-a2ui
npm install
paseo plugin install "$(pwd)"
paseo plugin ls          # a2ui 가 running 이면 성공
```

업데이트할 때:

```bash
cd paseo-a2ui
git pull
npm install
paseo plugin reload a2ui
```

지우려면 `paseo plugin remove a2ui`.

> 플러그인은 격리 없이 실행되는 코드입니다. 회사 PC라면 보안 정책을 먼저 확인하세요.

## 사용법

설치하면 모든 에이전트에게 `a2ui_show` 도구가 생깁니다. 열려 있던 에이전트는 다음 메시지를 보낼 때 한 번 다시 연결된 뒤 도구를 받습니다.

에이전트에게 이렇게 요청하면 됩니다.

- "오늘 식단을 기록하는 입력 폼 띄워줘"
- "선택지로 물어봐줘"
- "이번 주 할 일을 체크리스트 카드로 보여줘"

플러그인은 에이전트 시스템 프롬프트에 "언제 쓸지"도 넣습니다. 그래서 시키지 않아도 이럴 때 카드를 띄웁니다.

- 답 끝에 선택지(2~5개, 예/아니요, "진행할까요?")를 물을 때 → 버튼
- 여러 값을 한꺼번에 받아야 할 때 → 짧은 폼, 체크리스트

설명, 긴 글, 코드, 표는 지금처럼 글로 답합니다.

도구를 쓸 때마다 허가를 묻는다면 `~/.claude/settings.json`의 `permissions.allow`에 `mcp__paseo__a2ui_show`를 넣으세요. 화면만 보여 주는 도구라 안전합니다.

버튼을 누르면 에이전트는 이런 메시지를 받습니다.

```
식단 기록할게

<a2ui-action>{"version":"1.0","action":{"name":"log_meal","surfaceId":"meal_log","sourceComponentId":"submit","timestamp":"…","context":{"meal":["lunch"],"protein":30}}}</a2ui-action>
```

## 지원하는 부품

Text, Image, Icon, Video, AudioPlayer, Row, Column, List, Card, Tabs, Modal, Divider, Button, TextField, CheckBox, ChoicePicker, Slider, DateTimeInput

메시지: `createSurface`, `updateComponents`, `updateDataModel`, `deleteSurface`. 같은 `surfaceId`로 다시 보내면 그 카드가 그 자리에서 바뀝니다.

### 규격과 다른 점

- 영상과 오디오는 채팅 안에서 재생하지 않고 브라우저로 엽니다.
- 슬라이더는 눌러서 맞추는 막대와 −/+ 버튼입니다. `steps`는 칸 수입니다(0~100을 5씩이면 20).
- 날짜·시간 입력은 ISO 8601 형식 글자 입력칸입니다.
- 아이콘은 자주 쓰는 이름만 기호로 바꾸고, 모르는 이름은 점으로 보입니다.
- 글자는 굵게, 기울임, 인라인 코드만 지원합니다. 확장으로 `h1`~`h3` 제목을 받습니다.
- 렌더러 함수는 `formatString`, `@index`, `openUrl`만 처리합니다.
- 화면 하나는 60KiB까지입니다.

## 구조

| 파일 | 역할 |
|---|---|
| `index.server.ts` | `a2ui_show` 도구 정의, 모든 에이전트에 붙이는 `agent.open.before` 훅 |
| `server/surfaces.ts` | 메시지 검사, 화면 상태 저장(`~/.paseo/plugin-data/a2ui/surfaces.json`, 최근 300개) |
| `index.client.tsx` | 카드 렌더러 등록, 도구 호출 줄 숨김 |
| `client/surface.tsx` | 18개 부품 React Native 렌더러, 버튼 동작 전송 |
| `client/values.ts` | 데이터 연결(`{"@path"}`), 미디어 주소 검사, 아이콘, 간단한 마크다운 |
| `shared/` | 공용 스키마와 JSON Pointer 도우미 |

## 참고한 자료

- Paseo 플러그인 문서: [Reference](https://paseo.sh/docs/plugins/reference.md) (Timeline items, Theme and layout), [Hooks](https://paseo.sh/docs/plugins/hooks.md) (Attach tools to agents), [SDK](https://paseo.sh/docs/sdk/reference.md) (Agent handle)
- A2UI: [프로토콜 v1.0](https://github.com/a2ui-project/a2ui/blob/main/specification/v1_0/docs/a2ui_protocol.md), [기본 카탈로그](https://github.com/a2ui-project/a2ui/blob/main/catalogs/basic/v1/catalog.json), [구현 가이드](https://github.com/a2ui-project/a2ui/blob/main/catalogs/basic/v1/basic_catalog_implementation_guide.md)

A2UI 코드를 가져다 쓰지 않고 위 규격을 보고 새로 구현했습니다. 이 저장소는 A2UI 프로젝트나 Paseo의 공식 저장소가 아닙니다.

## 라이선스

[Apache License 2.0](LICENSE)
