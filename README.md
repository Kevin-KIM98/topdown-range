# topdown-range

탑다운 3D 슈터의 사격·파괴 효과를 검증하는 브라우저 프로토타입.
이후 Unity 또는 Unreal로 이전할 예정이다.

- 기획서: [design/plan.md](design/plan.md)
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

기획서 6번 완료 기준 11개와 7번 성능 상한을 실제 브라우저(폰 세로 화면 터치 + PC 키보드·마우스)로
하나씩 확인하고 표로 보여 준다. Playwright(크로미움)가 설치된 환경에서 돈다.
결과와 스크린샷은 `check-out/`에 저장된다(저장소에는 올리지 않는다).

## 조작

| | 폰 | PC |
|---|---|---|
| 이동 | 왼쪽 스틱 | WASD |
| 조준·사격 | 오른쪽 스틱(밀면 조준, 끝까지 밀면 사격) | 마우스 조준, 좌클릭 사격 |
| 재장전 | 재장전 버튼 | R |

## 진행 상황

- [x] 저장소·작업 환경 구성
- [x] 1단계: 사격장 (이동·조준, 사격·궤적, 상자 파괴, 탄흔) — 확인 기록: [design/progress.md](design/progress.md)
- [ ] 2단계: 수류탄, 연쇄 폭발, 크레이터
- [ ] 3단계: 좀비, 무기 교체, 야간 맵
