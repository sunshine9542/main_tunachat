# 소리꼴라쥬 회사 사이트

`https://soricollage.com/` 화면에 보이는 내용을 옮겨 만든 정적 페이지입니다.

- `index.html` 첫 화면
- `maker.html` 만드는 사람들
- `playio.html` 플레이오
- `board.html` 게시판
- `admin.html` 비밀글 확인

로컬에서 보려면 저장소 루트에서 다음을 실행합니다.

```bash
php -S localhost:8090
```

그다음 `http://localhost:8090/company/` 을 엽니다.

카페24에 올릴 때는 `company` 폴더 안의 파일을 호스팅 루트에 올리면 됩니다.
게시판 비밀글은 `board-api.php`가 저장합니다. `data` 폴더는 웹에서 직접 열리지 않게 막아 두었습니다.
관리자 화면의 처음 비밀번호는 `SoriBoard!246` 입니다. 올린 뒤에는 `board-config.php`의 해시를 새 비밀번호로 바꾸는 것이 좋습니다.

도메인 연결은 이 파일만으로 바뀌지 않습니다. 카페24에서 화면을 확인한 뒤에 주소를 연결하면 됩니다.
