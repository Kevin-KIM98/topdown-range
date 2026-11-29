# topdown-range

탑다운 3D 슈터의 사격·파괴 효과를 검증하는 브라우저 프로토타입.
이후 Unity 또는 Unreal로 이전할 예정이다.

- 기획서: [1단계 design/plan.md](design/plan.md), [2단계 design/plan-stage2.md](design/plan-stage2.md), [3단계 design/plan-stage3.md](design/plan-stage3.md)
- 작업 규칙: [CLAUDE.md](CLAUDE.md)

## 실행

```
python3 -m http.server 8000
```

브라우저에서 `http://localhost:8000` 을 연다.

폰에서는 서버 없이 바로 열 수 있다: https://claude.ai/artifact/5aczfh5Gk961oCYq23oCqR (비공개 — 저장소 주인만 열림)

## 테스트

```
node --test
```

게임 규칙(js/sim)만 Node에서 돌려 확인한다. 브라우저가 필요 없다.

## 완료 기준 자동 점검

```
node tools/check.cjs
```

1단계(완료 기준 11개)·2단계(14개)·3단계 3-A(10개)와 각 성능 상한을 실제 브라우저(폰 세로 화면 터치 +
PC 키보드·마우스)로 하나씩 확인하고 표로 보여 준다. Playwright(크로미움)가 설치된 환경에서 돌고 40분쯤 걸린다.
한 단계만 빨리 보려면 `CHECK_ONLY=3 node tools/check.cjs`처럼 실행한다(납품 판정은 전체 실행으로 한다).
결과와 스크린샷은 `check-out/`에 저장된다(저장소에는 올리지 않는다).

## 조작

| | 폰 | PC |
|---|---|---|
| 이동 | 왼쪽 스틱 | WASD |
| 조준·사격 | 오른쪽 스틱(밀면 조준, 끝까지 밀면 사격) | 마우스 조준, 좌클릭 사격 |
| 재장전 | 재장전 버튼 | R |
| 수류탄 | 수류탄 버튼을 누른 채 끌어 조준, 떼면 투척(톡 누르면 정면 8m) | 우클릭 또는 G를 누르고 있다가 떼면 투척 |
| 좀비 웨이브 | 화면 위 "웨이브 시작" 버튼 | 같음 |

## 진행 상황

- [x] 저장소·작업 환경 구성
- [x] 1단계: 사격장 (이동·조준, 사격·궤적, 상자 파괴, 탄흔) — 확인 기록: [design/progress.md](design/progress.md)
- [x] 2단계: 수류탄, 연쇄 폭발, 크레이터, 가스 누출
- [ ] 3단계: 좀비·체력(3-A 완료) → 무기 교체·부착물 휠(3-B) → 야간 네온 맵(3-C)
