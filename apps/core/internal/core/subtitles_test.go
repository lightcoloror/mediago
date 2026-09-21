package core

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"caorushizi.cn/mediago/internal/core/schema"
	"caorushizi.cn/mediago/internal/logger"
	"go.uber.org/zap"
)

type subtitleRunner struct {
	calls int
	args  []string
	err   error
}

type subtitleConfig struct{ dir string }

func (c subtitleConfig) GetLocalDir() string     { return c.dir }
func (c subtitleConfig) GetUseProxy() bool       { return false }
func (c subtitleConfig) GetProxy() string        { return "" }
func (c subtitleConfig) GetDeleteSegments() bool { return false }

type phaseRunner struct {
	calls  int
	failAt int
}

func (r *phaseRunner) Run(ctx context.Context, bin string, args []string, line func(string)) error {
	r.calls++
	if r.calls == r.failAt {
		return errors.New("synthetic backend error")
	}
	return nil
}

func TestDownloadSubtitleFailureDoesNotFailMedia(t *testing.T) {
	old := logger.Logger
	logger.Logger = zap.NewNop()
	defer func() { logger.Logger = old }()
	dir := t.TempDir()
	bin := filepath.Join(dir, "fake-backend")
	if err := os.WriteFile(bin, nil, 0600); err != nil {
		t.Fatal(err)
	}
	for _, failAt := range []int{0, 1, 2} {
		r := &phaseRunner{failAt: failAt}
		d := NewDownloader(map[DownloadType]string{TypeYoutube: bin}, r, schema.DefaultSchemas(), subtitleConfig{dir})
		err := d.Download(context.Background(), DownloadParams{Type: TypeYoutube, Name: "title", URL: "https://example.test/page"}, Callbacks{})
		if failAt == 1 {
			if err == nil || r.calls != 1 {
				t.Fatal("media failure must remain fatal and skip subtitles")
			}
		} else if err != nil || r.calls != 2 {
			t.Fatal("optional subtitle failure must not fail media", err, r.calls)
		}
	}
}

func (r *subtitleRunner) Run(ctx context.Context, bin string, args []string, line func(string)) error {
	r.calls++
	r.args = args
	line("https://example.test/sub?token=fixture-only")
	return r.err
}

func TestSubtitleDefaults(t *testing.T) {
	for _, kind := range []DownloadType{TypeBilibili, TypeYoutube} {
		base := []string{"--output", "video-title", "https://example.test/page"}
		media := mediaOnlyArgs(kind, slices.Clone(base))
		subs := subtitleArgs(kind, slices.Clone(base))
		if !slices.Equal(subs[:len(base)], base) {
			t.Fatal("subtitle naming/source changed")
		}
		if slices.Equal(media, base) {
			t.Fatal("media stage must exclude subtitles")
		}
		if slices.Contains(subs, "--ignore-errors") {
			t.Fatal("must not hide media errors")
		}
		if kind == TypeBilibili && !slices.Contains(subs, "--sub-only") {
			t.Fatal("missing subtitle-only")
		}
		if kind == TypeYoutube && !slices.Contains(subs, "--skip-download") {
			t.Fatal("media could redownload")
		}
	}
	if subtitleArgs(TypeDirect, nil) != nil {
		t.Fatal("direct URLs have no discoverable sidecar")
	}
}

func TestSubtitleOptionalAndSanitized(t *testing.T) {
	for _, failure := range []error{nil, errors.New("fixture subtitle failure")} {
		r := &subtitleRunner{err: failure}
		d := &DownloaderSvc{runner: r}
		var messages []string
		d.archiveSubtitles(context.Background(), DownloadParams{Type: TypeYoutube}, "fixture", nil,
			Callbacks{OnMessage: func(e MessageEvent) { messages = append(messages, e.Message) }})
		if r.calls != 1 {
			t.Fatal("expected one bounded attempt")
		}
		if strings.Contains(strings.Join(messages, ""), "token=") {
			t.Fatal("raw output leaked")
		}
	}
}

func TestSubtitleCancelledAndUnsupported(t *testing.T) {
	r := &subtitleRunner{}
	d := &DownloaderSvc{runner: r}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	d.archiveSubtitles(ctx, DownloadParams{Type: TypeYoutube}, "fixture", nil, Callbacks{})
	d.archiveSubtitles(context.Background(), DownloadParams{Type: TypeDirect}, "fixture", nil, Callbacks{})
	if r.calls != 0 {
		t.Fatal("cancelled/unsupported must not execute")
	}
}
