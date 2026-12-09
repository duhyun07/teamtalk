#!/usr/bin/env bash
# Windows 실행 파일(release/TeamTalk.exe) 만들기: 웹앱 빌드 → launcher/web 에 복사 → Go 크로스 컴파일
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
rm -rf launcher/web
cp -r dist launcher/web
mkdir -p release
(cd launcher && GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-H=windowsgui -s -w" -o ../release/TeamTalk.exe .)
ls -lh release/TeamTalk.exe
