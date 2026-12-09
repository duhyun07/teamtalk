// 팀톡 실행기: 빌드된 정적 웹앱(web/)을 exe 안에 넣고, 127.0.0.1 에서만 제공한 뒤
// Chrome/Edge 앱 창으로 연다. 서버는 정적 파일만 제공하며 대화 내용을 받는 API 는 없다.
package main

import (
	"embed"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path"
	"strings"
	"time"
)

//go:embed all:web
var webFS embed.FS

// 고정 포트: 브라우저 캐시(모델 파일)는 출처(포트 포함)별로 저장되므로 포트가 바뀌면 모델을 다시 받게 된다.
const preferredPort = 47615
const healthPath = "/__teamtalk_health"

// 보안 헤더. connect-src 는 WebLLM 이 모델 가중치·wasm 을 받는 도메인만 허용.
// 확인: @mlc-ai/web-llm 0.2.89 — 가중치 huggingface.co (→ *.hf.co CDN 으로 302), 모델 wasm raw.githubusercontent.com
var securityHeaders = map[string]string{
	"Content-Security-Policy": strings.Join([]string{
		"default-src 'self'",
		"script-src 'self' 'wasm-unsafe-eval'",
		"worker-src 'self'",
		"style-src 'self' 'unsafe-inline'",
		"img-src 'self' data: blob:",
		"font-src 'self'",
		"connect-src 'self' https://huggingface.co https://*.hf.co https://raw.githubusercontent.com",
		"object-src 'none'",
		"base-uri 'none'",
		"form-action 'none'",
		"frame-ancestors 'none'",
	}, "; "),
	"Referrer-Policy":        "no-referrer",
	"X-Content-Type-Options": "nosniff",
	"Permissions-Policy":     "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
	"Cross-Origin-Opener-Policy": "same-origin",
}

// Windows 레지스트리의 잘못된 MIME 매핑(.js → text/plain 등)을 피하기 위해 직접 지정
var mimeTypes = map[string]string{
	".html": "text/html; charset=utf-8",
	".js":   "text/javascript; charset=utf-8",
	".mjs":  "text/javascript; charset=utf-8",
	".css":  "text/css; charset=utf-8",
	".json": "application/json",
	".wasm": "application/wasm",
	".svg":  "image/svg+xml",
	".png":  "image/png",
	".ico":  "image/x-icon",
	".txt":  "text/plain; charset=utf-8",
}

func handler(root fs.FS) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		for k, v := range securityHeaders {
			w.Header().Set(k, v)
		}
		if r.URL.Path == healthPath {
			w.Header().Set("Content-Type", "text/plain")
			_, _ = w.Write([]byte("teamtalk"))
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		p := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if p == "" {
			p = "index.html"
		}
		data, err := fs.ReadFile(root, p)
		if err != nil {
			// SPA: 알 수 없는 경로는 index.html
			p = "index.html"
			data, err = fs.ReadFile(root, p)
			if err != nil {
				http.NotFound(w, r)
				return
			}
		}
		if ct, ok := mimeTypes[path.Ext(p)]; ok {
			w.Header().Set("Content-Type", ct)
		} else {
			w.Header().Set("Content-Type", "application/octet-stream")
		}
		if strings.HasPrefix(p, "assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		if r.Method == http.MethodHead {
			return
		}
		_, _ = w.Write(data)
	})
}

// 이미 실행 중인 팀톡 서버가 있는지
func alreadyRunning(port int) bool {
	c := http.Client{Timeout: 700 * time.Millisecond}
	resp, err := c.Get(fmt.Sprintf("http://127.0.0.1:%d%s", port, healthPath))
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	buf := make([]byte, 8)
	n, _ := resp.Body.Read(buf)
	return string(buf[:n]) == "teamtalk"
}

func main() {
	noBrowser := flag.Bool("no-browser", false, "브라우저를 열지 않고 서버만 실행")
	port := flag.Int("port", preferredPort, "포트")
	flag.Parse()

	root, err := fs.Sub(webFS, "web")
	if err != nil {
		fatal("내장된 앱 파일을 찾지 못했습니다: " + err.Error())
	}

	if alreadyRunning(*port) {
		if !*noBrowser {
			openApp(fmt.Sprintf("http://127.0.0.1:%d/", *port))
		}
		return
	}

	// 127.0.0.1 에만 바인딩: 같은 네트워크의 다른 기기에서 접속 불가
	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", *port))
	if err != nil {
		fatal(fmt.Sprintf("포트 %d 를 사용할 수 없습니다. 다른 프로그램이 사용 중인지 확인해 주세요.\n%v", *port, err))
	}
	url := fmt.Sprintf("http://127.0.0.1:%d/", *port)
	srv := &http.Server{Handler: handler(root), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			fatal("서버 오류: " + err.Error())
		}
	}()

	if *noBrowser {
		fmt.Println("팀톡 서버 실행 중:", url)
		select {}
	}
	// 앱 창이 닫힐 때까지 기다렸다가 종료
	runAppAndWait(url)
	_ = srv.Close()
	os.Exit(0)
}
