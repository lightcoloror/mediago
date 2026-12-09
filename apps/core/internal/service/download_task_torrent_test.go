package service

import (
	"os"
	"path/filepath"
	"testing"
)

func TestTorrentTaskTitle(t *testing.T) {
	tests := []struct {
		name   string
		source string
		want   string
	}{
		{
			name:   "magnet display name",
			source: "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Fixture%20Course",
			want:   "Fixture Course",
		},
		{
			name:   "magnet hash fallback",
			source: "magnet:?XT=urn:btih:0123456789abcdef0123456789abcdef01234567",
			want:   "magnet-0123456789ab",
		},
		{
			name:   "remote torrent",
			source: "https://example.test/releases/fixture.torrent?download=1",
			want:   "fixture",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := torrentTaskTitle(tt.source); got != tt.want {
				t.Fatalf("torrentTaskTitle() = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestCheckFileExistsFindsExactTorrentOutputName(t *testing.T) {
	directory := t.TempDir()
	filename := "fixture.bin"
	fullPath := filepath.Join(directory, filename)
	if err := os.WriteFile(fullPath, []byte("fixture"), 0o600); err != nil {
		t.Fatal(err)
	}

	exists, found := CheckFileExists(filename, directory)
	if !exists || found != fullPath {
		t.Fatalf("CheckFileExists() = (%v, %q), want (true, %q)", exists, found, fullPath)
	}
}

func TestCheckTaskOutputFallsBackToTorrentDownloadDirectory(t *testing.T) {
	directory := t.TempDir()

	exists, found := CheckTaskOutput("magnet-hash-with-unknown-root", "torrent", directory)
	if !exists || found != directory {
		t.Fatalf("CheckTaskOutput() = (%v, %q), want (true, %q)", exists, found, directory)
	}
}

func TestCheckTaskOutputDoesNotFallbackForOtherTypes(t *testing.T) {
	directory := t.TempDir()

	exists, found := CheckTaskOutput("missing", "direct", directory)
	if exists || found != "" {
		t.Fatalf("CheckTaskOutput() = (%v, %q), want (false, empty)", exists, found)
	}
}
