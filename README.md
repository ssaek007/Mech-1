# Micro Mech — 빌드 & 배포 가이드

## 게임 소개
- 메카 4종(오리온/헤르메스/아틀라스/콜로서스) 중 선택 → 난이도(하/중/상) 선택 → 스테이지 1~3(각 60초) → 보스전(거대 우주선) → 승리
- 조작: 왼쪽 화면 = 이동, 오른쪽 화면 = 조준 및 사격 (트윈스틱)
- 수익화(광고/결제) 없는 순수 게임플레이 버전입니다.

---

## PWA로 폰에서 바로 테스트하기 (컴퓨터 불필요)

### 1. GitHub에 프로젝트 업로드 — 폴더 구조 주의!
브라우저에서 여러 파일을 한 번에 올리면 폴더 구조가 깨지기 쉽습니다. **"폴더 안에 들어간 상태"에서 Upload files를 눌러야** 경로가 유지됩니다.

1. 새 저장소 생성
2. 저장소 루트 파일 업로드: `package.json`, `vite.config.js`, `tailwind.config.js`, `postcss.config.js`, `capacitor.config.json`, `index.html`, `README.md`
3. `Add file` → `Create new file` → `src/App.jsx` 입력해서 `src` 폴더 생성 → 내용 붙여넣기 → Commit
4. `src` 폴더로 들어가서 `Add file` → `Upload files`로 `main.jsx`, `index.css` 업로드
5. `Add file` → `Create new file` → `public/manifest.json` 입력해서 `public` 폴더 생성 → Commit
6. `public` 폴더로 들어가서 `manifest.json`(덮어쓰기), `sw.js`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` 업로드

### 2. Vercel과 연결
1. https://vercel.com → GitHub 계정으로 로그인 (가입 시 `Personal` 선택)
2. `Add New` → `Project` → 저장소 선택 → `Import`
3. Framework Preset `Vite` 확인 후 `Deploy`
4. 1~2분 후 `https://xxxx.vercel.app` 주소 발급

### 3. 폰에서 설치
- 안드로이드 크롬: 메뉴 → `홈 화면에 추가`
- iOS 사파리: 공유 버튼 → `홈 화면에 추가`

---

## 네이티브 APK로 만들기 (Android Studio 필요)

### 사전 준비
- Node.js 18 이상, Android Studio

### 순서
```
npm install
npm run build
npx cap add android
npx cap sync
npx cap open android
```
Android Studio에서 ▶ 실행. APK 파일이 필요하면 `Build → Generate Signed Bundle / APK`.

코드 수정 후 반영:
```
npm run build
npx cap sync
```

---

## 다음에 추가하면 좋은 것들
- 사운드 이펙트 / BGM (OGG 압축 권장)
- 무기·메카 업그레이드 시스템 (골드 보상)
- 생존 모드 등 추가 스테이지 타입
- 광고(AdMob) 또는 인앱결제로 수익화
