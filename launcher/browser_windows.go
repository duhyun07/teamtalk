//go:build windows

package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"
)

func browserCandidates() []string {
	var out []string
	for _, env := range []string{"ProgramFiles", "ProgramFiles(x86)", "LocalAppData"} {
		base := os.Getenv(env)
		if base == "" {
			continue
		}
		out = append(out,
			filepath.Join(base, `Google\Chrome\Application\chrome.exe`),
			filepath.Join(base, `Microsoft\Edge\Application\msedge.exe`),
		)
	}
	return out
}

func findBrowser() string {
	for _, p := range browserCandidates() {
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			return p
		}
	}
	return ""
}

// 전용 프로필: 모델 캐시가 여기에 유지되고, 사용자의 평소 브라우저 프로필과 분리된다.
func profileDir() string {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		base = os.TempDir()
	}
	return filepath.Join(base, "TeamTalk", "browser-profile")
}

func appArgs(url string) []string {
	return []string{
		"--app=" + url,
		"--user-data-dir=" + profileDir(),
		"--no-first-run",
		"--no-default-browser-check",
		"--window-size=1400,900",
		// 외장/내장 GPU 가 둘 다 있는 노트북에서 외장 GPU 사용 요청.
		// 확인 필요: Chromium 스위치(force-high-performance-gpu)가 Windows 에서 적용되는지 실제 기기로 확인
		"--force-high-performance-gpu",
	}
}

func openApp(url string) {
	if b := findBrowser(); b != "" {
		_ = exec.Command(b, appArgs(url)...).Start()
		return
	}
	_ = exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
}

func runAppAndWait(url string) {
	b := findBrowser()
	if b == "" {
		msgBox("팀톡", "Chrome 또는 Edge를 찾지 못해 기본 브라우저로 엽니다.\nAI 분석에는 최신 Chrome/Edge(WebGPU)가 필요합니다.\n\n이 창을 닫으면 팀톡이 종료됩니다.")
		_ = exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
		msgBox("팀톡", "팀톡을 종료하려면 확인을 누르세요.")
		return
	}
	_ = os.MkdirAll(profileDir(), 0o755)
	start := time.Now()
	cmd := exec.Command(b, appArgs(url)...)
	if err := cmd.Start(); err != nil {
		msgBox("팀톡", "브라우저를 실행하지 못했습니다: "+err.Error())
		return
	}
	_ = cmd.Wait()
	// 전용 프로필 창이 이미 열려 있으면 브라우저가 기존 프로세스로 넘기고 즉시 종료한다.
	// 그 경우에는 서버를 계속 유지해야 하므로, 창이 모두 닫힐 때까지 프로필 잠금 파일을 지켜본다.
	if time.Since(start) < 5*time.Second {
		waitProfileClosed()
	}
}

// 프로필의 lockfile 이 사라질 때까지 대기 (Chromium 계열은 실행 중 user-data-dir\lockfile 을 잠근다)
func waitProfileClosed() {
	lock := filepath.Join(profileDir(), "lockfile")
	for {
		time.Sleep(2 * time.Second)
		if _, err := os.Stat(lock); os.IsNotExist(err) {
			return
		}
		// 잠금이 풀렸으면 삭제 가능 → 창이 모두 닫힌 것
		if err := os.Remove(lock); err == nil {
			return
		}
	}
}

func msgBox(title, text string) {
	user32 := syscall.NewLazyDLL("user32.dll")
	proc := user32.NewProc("MessageBoxW")
	t, _ := syscall.UTF16PtrFromString(title)
	m, _ := syscall.UTF16PtrFromString(text)
	_, _, _ = proc.Call(0, uintptr(unsafe.Pointer(m)), uintptr(unsafe.Pointer(t)), 0x40)
}

func fatal(msg string) {
	msgBox("팀톡 오류", msg)
	os.Exit(1)
}
