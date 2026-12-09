package runner

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"
)

func TestAria2UsesPipeOutput(t *testing.T) {
	for _, name := range []string{"aria2c", "aria2c.exe", "ARIA2C.EXE"} {
		if !usesPipeOutput(name) {
			t.Fatalf("expected pipe for %s", name)
		}
	}
	for _, name := range []string{"yt-dlp.exe", "BBDown.exe", "not-aria2c.exe"} {
		if usesPipeOutput(name) {
			t.Fatalf("unexpected pipe for %s", name)
		}
	}
}

func TestExecDrainsFinalFailure(t *testing.T) {
	if os.Getenv("MEDIAGO_RUNNER_FIXTURE") == "1" {
		fmt.Fprintln(os.Stdout, "progress fixture")
		fmt.Fprintln(os.Stderr, "final failure fixture")
		os.Exit(22)
	}
	t.Setenv("MEDIAGO_RUNNER_FIXTURE", "1")
	var lines []string
	err := NewExecRunner().Run(context.Background(), os.Args[0], []string{"-test.run=^TestExecDrainsFinalFailure$"}, func(line string) { lines = append(lines, line) })
	if err == nil {
		t.Fatal("failure was lost")
	}
	joined := strings.Join(lines, "\n")
	if !strings.Contains(joined, "progress fixture") || !strings.Contains(joined, "final failure fixture") {
		t.Fatalf("missing diagnostics: %s", joined)
	}
}
