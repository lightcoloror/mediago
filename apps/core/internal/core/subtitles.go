package core

import (
	"context"
	"time"
)

// Keep subtitle failures out of the primary media execution result.
func mediaOnlyArgs(kind DownloadType, args []string) []string {
	switch kind {
	case TypeBilibili:
		return append(args, "--skip-subtitle", "true")
	case TypeYoutube:
		return append(args, "--no-write-subs", "--no-write-auto-subs")
	default:
		return args
	}
}

func subtitleArgs(kind DownloadType, args []string) []string {
	switch kind {
	case TypeBilibili:
		return append(args, "--sub-only", "--skip-subtitle", "false", "--skip-ai", "false")
	case TypeYoutube:
		return append(args, "--skip-download", "--write-subs", "--write-auto-subs",
			"--sub-langs", "all,-live_chat", "--sub-format", "srt/vtt/best")
	default:
		return nil
	}
}

func (d *DownloaderSvc) archiveSubtitles(ctx context.Context, p DownloadParams, bin string, args []string, cb Callbacks) {
	args = subtitleArgs(p.Type, args)
	if args == nil || ctx.Err() != nil {
		return
	}
	emit := func(message string) {
		if cb.OnMessage != nil {
			cb.OnMessage(MessageEvent{ID: p.ID, Message: message})
		}
	}
	emit("视频已下载，正在尝试保存同名字幕（无字幕不影响视频）。")
	subCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	// Do not forward raw subtitle output: it may contain signed URLs or headers.
	if err := d.runner.Run(subCtx, bin, args, func(string) {}); err != nil {
		emit("字幕获取未完成，视频已保留；可稍后重试字幕。")
		return
	}
	emit("字幕检查结束：后端发现的可用字幕已尝试保存；无字幕时不生成文件。")
}
