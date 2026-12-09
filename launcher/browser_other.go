//go:build !windows

package main

import (
	"fmt"
	"os"
)

// Windows 외 환경(개발·테스트용): 브라우저를 직접 열지 않고 주소만 출력
func openApp(url string) { fmt.Println("열기:", url) }

func runAppAndWait(url string) {
	fmt.Println("팀톡 서버 실행 중:", url, "(Ctrl+C 로 종료)")
	select {}
}

func fatal(msg string) {
	fmt.Fprintln(os.Stderr, msg)
	os.Exit(1)
}
