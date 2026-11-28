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

## 테스트

```
node --test
```

## 진행 상황

- [x] 저장소·작업 환경 구성
- [ ] 1단계: 사격장 (이동·조준, 사격·궤적, 상자 파괴, 탄흔)
- [ ] 2단계: 수류탄, 연쇄 폭발, 크레이터
- [ ] 3단계: 좀비, 무기 교체, 야간 맵
