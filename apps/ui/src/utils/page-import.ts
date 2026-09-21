import type { DownloadTask } from "@mediago/shared-common";
import { isNativeQueueSource } from "./url";

type Task = Omit<DownloadTask, "id">;
export interface PageImportPlan {
  payload?: { tasks?: Task[] };
}

export async function resolvePageImportPlan<T extends PageImportPlan>(
  loadPlan: () => Promise<T>,
  loadLocalTasks: () => Promise<Task[]>,
  signal: AbortSignal,
): Promise<T | PageImportPlan> {
  signal.throwIfAborted();
  let plan: T;
  try {
    plan = await loadPlan();
  } catch {
    signal.throwIfAborted();
    const tasks = await loadLocalTasks();
    signal.throwIfAborted();
    if (
      tasks.length &&
      tasks.every((task) => isNativeQueueSource(task.url, task.type))
    ) {
      return { payload: { tasks } };
    }
    throw new Error(
      "未能连接 VDO 或读取下载计划。网页嗅探需要启动 VDO 服务；已识别的媒体直链和磁力可使用原队列。",
    );
  }
  signal.throwIfAborted();
  // A successful empty plan may be an intentional capability/safety rejection.
  if (!plan.payload?.tasks?.length) {
    throw new Error(
      "VDO 已连接，但没有可提交任务。请检查链接是否完整，或使用原始视频页面链接。",
    );
  }
  return plan;
}
