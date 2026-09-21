import {
  CloudDownloadOutlined,
  DockerOutlined,
  UnorderedListOutlined,
} from "@ant-design/icons";
import { useAsyncEffect, useMemoizedFn } from "ahooks";
import {
  App,
  Alert,
  AutoComplete,
  Button,
  Descriptions,
  Form,
  Input,
  Modal,
  Select,
  Switch,
} from "antd";
import { forwardRef, useImperativeHandle, useState } from "react";
import { useTranslation } from "react-i18next";
import { useShallow } from "zustand/react/shallow";
import { ADD_TO_LIST, DOWNLOAD_NOW } from "@/const";
import { usePlatform } from "@/hooks/use-platform";
import { createDownloadTasks, getDownloadFolders } from "@/api/download-task";
import { useDockerApi } from "@/hooks/use-docker-api";
import { appStoreSelector, useAppStore } from "@/store/app";
import { downloadFormSelector, useConfigStore } from "@/store/config";
import { tdApp, urlDownloadType } from "@/utils";
import { DownloadTask, DownloadType } from "@mediago/shared-common";
import { BatchUrlTextarea } from "./batchurl-textarea";
import { isM4sSource } from "@/utils/url";
import { resolvePageImportPlan } from "@/utils/page-import";

const { TextArea } = Input;
const ORCHESTRATOR_API_BASE = (
  import.meta.env.VITE_VIDEO_ORCHESTRATOR_API_BASE || "http://127.0.0.1:8921"
).replace(/\/$/, "");
const ORCHESTRATOR_MEDIAGO_PLAN_ENDPOINT = `${ORCHESTRATOR_API_BASE}/external-uis/mediago/plan`;
const AUTO_DOWNLOAD_TYPE = "auto" as const;
type DownloadFormType = DownloadType | typeof AUTO_DOWNLOAD_TYPE;

export interface DownloadFormItem {
  batch?: boolean;
  batchList?: string;
  name?: string;
  type?: DownloadFormType;
  headers?: string;
  url?: string;
  id?: number;
  folder?: string;
}

export interface DownloadFormProps {
  isEdit?: boolean;
  destroyOnClose?: boolean;
  onFormVisibleChange?: (open: boolean) => void;
  onConfirm?: (values: DownloadFormItem) => void;
  id: string;
}

export interface DownloadFormRef {
  setFieldsValue: (value: DownloadFormItem) => void;
  getFieldsValue: () => DownloadFormItem;
  openModal: (value: DownloadFormItem) => void;
}

export interface DownloadTaskForm extends DownloadTask {
  batch?: boolean;
  batchList?: string;
}

interface Options {
  label: string;
  value: string;
}

const formatSmartCountMap = (
  values?: Record<string, number>,
  labels?: Record<string, string>,
) => {
  const entries = Object.entries(values || {}).filter(([, count]) => count > 0);
  if (!entries.length) return "-";
  return entries
    .map(([key, count]) => `${labels?.[key] || key} ${count}`)
    .join("、");
};

interface OrchestratorMediaGoPlanResponse {
  payload?: {
    tasks?: Omit<DownloadTask, "id">[];
  };
  summary?: {
    label?: string;
    skipped_reason_labels?: Record<string, string>;
    skipped_reasons?: Record<string, number>;
    strategy_labels?: Record<string, string>;
    strategy_counts?: Record<string, number>;
    type_labels?: Record<string, string>;
    type_counts?: Record<string, number>;
    quality_gate?: string;
  };
  input_count?: number;
  item_count?: number;
  task_count?: number;
  skipped_count?: number;
}

export default forwardRef<DownloadFormRef, DownloadFormProps>(
  function DownloadForm(
    { isEdit, destroyOnClose, onFormVisibleChange, id, onConfirm },
    ref,
  ) {
    const { enableDocker } = useAppStore(useShallow(appStoreSelector));
    const [modalOpen, setModalOpen] = useState(false);
    const [form] = Form.useForm<DownloadFormItem>();
    const { t } = useTranslation();
    const { message } = App.useApp();
    const { setLastDownloadTypes, setLastIsBatch } = useConfigStore(
      useShallow(downloadFormSelector),
    );
    const [folders, setFolders] = useState<Options[]>([]);
    const [videoFolders, setVideoFolders] = useState<string[]>([]);
    const [smartPlannedTasks, setSmartPlannedTasks] = useState<
      Omit<DownloadTask, "id">[]
    >([]);
    const [smartPlanSummary, setSmartPlanSummary] =
      useState<OrchestratorMediaGoPlanResponse | null>(null);
    const { contextMenu } = usePlatform();
    const { addVideosToDocker } = useDockerApi();

    useAsyncEffect(async () => {
      if (modalOpen) {
        try {
          const fetchedFolders = await getDownloadFolders();
          if (Array.isArray(fetchedFolders)) {
            setVideoFolders(fetchedFolders);
            setFolders(() =>
              fetchedFolders.map((f) => ({
                value: f,
                label: f,
              })),
            );
          }
        } catch {
          // Go Core may not be ready yet, ignore
        }
      }
    }, [modalOpen]);

    useImperativeHandle(ref, () => {
      return {
        openModal: (value) => {
          setModalOpen(true);
          // Defer so the Form is mounted before setting values
          queueMicrotask(() =>
            form.setFieldsValue({
              ...value,
              batch: isEdit ? value.batch : (value.batch ?? true),
              type: value.type ?? AUTO_DOWNLOAD_TYPE,
            }),
          );
        },
        setFieldsValue: (value) => {
          form.setFieldsValue(value);
        },
        getFieldsValue: () => {
          return form.getFieldsValue();
        },
      };
    }, []);

    const handleValuesChange = useMemoizedFn(
      (values: Record<string, unknown>) => {
        const { type, batch } = values;
        if (Object.values(DownloadType).includes(type as DownloadType)) {
          setLastDownloadTypes(type as DownloadType);
        }
        if (typeof batch === "boolean") {
          setLastIsBatch(batch);
        }
      },
    );

    const afterOpenChange = useMemoizedFn((open: boolean) => {
      onFormVisibleChange?.(open);

      if (!open) {
        form.resetFields();
        setSmartPlannedTasks([]);
        setSmartPlanSummary(null);
      }
    });

    const handleSave = useMemoizedFn(async () => {
      try {
        await form.validateFields();
      } catch {
        return;
      }

      try {
        const tasks = await getFormItems();
        await createDownloadTasks(tasks);
        // Badge increments via the "download-create" SSE event
        // (apps/ui/src/api/events.ts); drives both the main window and
        // the overlay-dialog WebContents from a single source.
        setModalOpen(false);
        onConfirm?.(form.getFieldsValue());
        tdApp.onEvent(ADD_TO_LIST, { id });
      } catch (e: unknown) {
        message.error((e as Error)?.message || t("pleaseEnterCorrectFormInfo"));
      }
    });

    const handleAddToDocker = useMemoizedFn(async () => {
      try {
        await form.validateFields();
      } catch {
        return;
      }

      try {
        const tasks = await getFormItems();
        await addVideosToDocker({ items: tasks });

        message.success(t("addToDockerSuccess"));
      } catch (e: unknown) {
        message.error((e as Error)?.message || t("pleaseEnterCorrectFormInfo"));
      }
    });

    const handleDownloadNow = useMemoizedFn(async () => {
      try {
        await form.validateFields();
      } catch {
        return;
      }
      try {
        const tasks = await getFormItems();
        await createDownloadTasks(tasks, true);
        // Badge increments via the "download-create" SSE event; see
        // handleSave comment.
        setModalOpen(false);
        onConfirm?.(form.getFieldsValue());
        tdApp.onEvent(DOWNLOAD_NOW, { id });
      } catch (e: unknown) {
        message.error((e as Error)?.message || t("pleaseEnterCorrectFormInfo"));
      }
    });

    const getSmartCleanUrls = useMemoizedFn(async () => {
      const payload = await getSmartMediaGoPlan();
      const tasks = payload.payload?.tasks || [];
      const urls = tasks
        .map((item) => item.url)
        .filter((url): url is string => Boolean(url));

      if (!urls.length) {
        throw new Error(t("smartCleanNoLinks"));
      }

      return { payload, urls };
    });

    const getSmartMediaGoPlan = useMemoizedFn(async () => {
      const values = form.getFieldsValue();
      const rawText = values.batch ? values.batchList : values.url;

      if (!rawText?.trim()) {
        throw new Error(t("pleaseEnterVideoLink"));
      }

      const response = await fetch(ORCHESTRATOR_MEDIAGO_PLAN_ENDPOINT, {
        signal: AbortSignal.timeout(5000),
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text: rawText }),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const payload =
        (await response.json()) as OrchestratorMediaGoPlanResponse;
      return payload;
    });

    const handleSmartCleanError = useMemoizedFn((e: unknown) => {
      const detail = (e as Error)?.message;
      message.error(
        detail ? `${t("smartCleanFailed")}: ${detail}` : t("smartCleanFailed"),
      );
    });

    const handleSmartClean = useMemoizedFn(async () => {
      try {
        const { payload, urls } = await getSmartCleanUrls();
        form.setFieldsValue({
          batch: true,
          batchList: urls.join("\n"),
          type: AUTO_DOWNLOAD_TYPE,
        });
        setSmartPlannedTasks(payload.payload?.tasks || []);
        setSmartPlanSummary(payload);
        setLastIsBatch(true);
        message.success(
          t("smartCleanSuccess", {
            count: urls.length,
            skipped: payload.skipped_count ?? 0,
          }),
        );
      } catch (e: unknown) {
        handleSmartCleanError(e);
      }
    });

    const handleSmartCleanDownload = useMemoizedFn(async () => {
      try {
        const payload = (await resolvePageImportPlan(
          getSmartMediaGoPlan,
          () => getFormItems(false),
          new AbortController().signal,
        )) as OrchestratorMediaGoPlanResponse;
        const { headers, folder } = form.getFieldsValue();
        const tasks: Omit<DownloadTask, "id">[] = (
          payload.payload?.tasks || []
        ).map((task) => ({
          ...task,
          headers: headers || task.headers,
          folder: folder || task.folder,
        }));

        await createDownloadTasks(tasks, true);
        setSmartPlannedTasks(tasks);
        setSmartPlanSummary(payload);
        setModalOpen(false);
        onConfirm?.(form.getFieldsValue());
        tdApp.onEvent(DOWNLOAD_NOW, { id });
        message.success(
          t("smartCleanSuccess", {
            count: tasks.length,
            skipped: payload.skipped_count ?? 0,
          }),
        );
      } catch (e: unknown) {
        handleSmartCleanError(e);
      }
    });

    const handleSearchFolder = useMemoizedFn((val: string) => {
      return setFolders(() => {
        const videoOptions = videoFolders.map((f) => ({ value: f, label: f }));
        if (!val) return videoOptions;
        return [{ value: val, label: val }, ...videoOptions];
      });
    });

    const getFormItems = useMemoizedFn(
      async (preferPlan = true): Promise<Omit<DownloadTask, "id">[]> => {
        const values = form.getFieldsValue();
        const { batch } = values;

        if (preferPlan && values.type === AUTO_DOWNLOAD_TYPE) {
          const payload = (await resolvePageImportPlan(
            getSmartMediaGoPlan,
            () => getFormItems(false),
            new AbortController().signal,
          )) as OrchestratorMediaGoPlanResponse;
          const plannedTasks = payload.payload?.tasks || [];
          setSmartPlannedTasks(plannedTasks);
          setSmartPlanSummary(payload);

          if (batch) {
            return plannedTasks.map((task) => ({
              ...task,
              headers: values.headers || task.headers,
              folder: values.folder || task.folder,
            }));
          }

          const task = plannedTasks[0];
          if (task) {
            return [
              {
                ...task,
                name: values.name || task.name,
                headers: values.headers || task.headers,
                folder: values.folder || task.folder,
              },
            ];
          }
        }
        if (batch) {
          const {
            batchList = "",
            headers,
            type = AUTO_DOWNLOAD_TYPE,
          } = form.getFieldsValue();
          const plannedTaskByUrl = new Map(
            smartPlannedTasks.map((task) => [task.url, task]),
          );

          const tasks: Omit<DownloadTask, "id">[] = await Promise.all(
            batchList.split("\n").map(async (line: string) => {
              const [url, customName, folder] = line.trim().split(" ");
              const plannedTask = plannedTaskByUrl.get(url.trim());
              return {
                url: url.trim(),
                name: customName?.trim() || plannedTask?.name || "",
                headers: headers || plannedTask?.headers,
                type:
                  plannedTask?.type ||
                  (type === AUTO_DOWNLOAD_TYPE ? urlDownloadType(url) : type),
                folder: folder || plannedTask?.folder,
              };
            }),
          );

          return tasks;
        } else {
          const {
            name = "",
            url = "",
            headers,
            type = AUTO_DOWNLOAD_TYPE,
            folder,
          } = form.getFieldsValue();

          const task: Omit<DownloadTask, "id"> = {
            name,
            url,
            headers,
            type: type === AUTO_DOWNLOAD_TYPE ? urlDownloadType(url) : type,
            folder,
          };

          return [task];
        }
      },
    );

    return (
      <Modal
        open={modalOpen}
        key={isEdit ? "edit" : "new"}
        title={isEdit ? t("editDownload") : t("newDownload")}
        width={500}
        onCancel={() => setModalOpen(false)}
        afterOpenChange={afterOpenChange}
        destroyOnHidden={destroyOnClose}
        footer={[
          <Button key="cancel" onClick={() => setModalOpen(false)}>
            {t("cancel")}
          </Button>,
          !isEdit && (
            <Button key="smart-clean" onClick={handleSmartClean}>
              {t("smartClean")}
            </Button>
          ),
          !isEdit && (
            <Button
              key="smart-clean-download"
              onClick={handleSmartCleanDownload}
            >
              {t("smartCleanDownload")}
            </Button>
          ),
          enableDocker && (
            <Button
              key="docker"
              onClick={handleAddToDocker}
              icon={<DockerOutlined />}
            >
              {t("addToDocker")}
            </Button>
          ),
          <Button
            key="submit"
            onClick={handleSave}
            icon={<UnorderedListOutlined />}
          >
            {t("addToList")}
          </Button>,
          <Button
            key="link"
            type="primary"
            onClick={handleDownloadNow}
            icon={<CloudDownloadOutlined />}
          >
            {t("downloadNow")}
          </Button>,
        ]}
      >
        <Form
          form={form}
          autoFocus
          labelCol={{ span: 5 }}
          layout="horizontal"
          colon={false}
          onValuesChange={handleValuesChange}
        >
          <Form.Item name="id" hidden>
            <Input />
          </Form.Item>
          <Form.Item noStyle shouldUpdate>
            {(formInstance) => {
              const value = formInstance.getFieldValue("batch")
                ? formInstance.getFieldValue("batchList")
                : formInstance.getFieldValue("url");
              const hasM4s = String(value || "")
                .split(/\r?\n/)
                .some((line) => isM4sSource(line.trim().split(/\s+/)[0]));
              return hasM4s ? (
                <Alert
                  type="warning"
                  showIcon
                  title="检测到 M4S 音视频轨或分片"
                  description="可按直链下载此文件，但不保证包含完整音视频，可能无声或无法单独播放。需要完整视频请使用原始视频页面链接。"
                  style={{ marginBottom: 12 }}
                />
              ) : null;
            }}
          </Form.Item>
          {smartPlanSummary && (
            <Descriptions
              size="small"
              column={1}
              bordered
              style={{ marginBottom: 16 }}
              items={[
                {
                  key: "summary",
                  label: t("smartCleanResult"),
                  children:
                    smartPlanSummary.summary?.label ||
                    t("smartCleanSuccess", {
                      count: smartPlanSummary.item_count ?? 0,
                      skipped: smartPlanSummary.skipped_count ?? 0,
                    }),
                },
                {
                  key: "types",
                  label: t("smartCleanTypeCounts"),
                  children: formatSmartCountMap(
                    smartPlanSummary.summary?.type_counts,
                    smartPlanSummary.summary?.type_labels,
                  ),
                },
                {
                  key: "skipped",
                  label: t("smartCleanSkippedReasons"),
                  children: formatSmartCountMap(
                    smartPlanSummary.summary?.skipped_reasons,
                    smartPlanSummary.summary?.skipped_reason_labels,
                  ),
                },
                {
                  key: "strategies",
                  label: t("smartCleanStrategies"),
                  children: formatSmartCountMap(
                    smartPlanSummary.summary?.strategy_counts,
                    smartPlanSummary.summary?.strategy_labels,
                  ),
                },
                {
                  key: "quality-gate",
                  label: t("smartCleanQualityGate"),
                  children:
                    smartPlanSummary.summary?.quality_gate ||
                    t("smartCleanQualityGateDefault"),
                },
              ]}
            />
          )}
          <Form.Item hidden={isEdit} label={t("batchDownload")} name={"batch"}>
            <Switch />
          </Form.Item>
          <Form.Item
            key="type"
            name="type"
            label={t("videoType")}
            rules={[
              {
                required: true,
                message: t("pleaseSelectVideoType"),
              },
            ]}
          >
            <Select
              disabled={isEdit}
              options={[
                {
                  label: t("autoDetectMedia"),
                  value: AUTO_DOWNLOAD_TYPE,
                },
                {
                  label: t("streamMedia"),
                  value: "m3u8",
                },
                {
                  label: t("bilibiliMedia"),
                  value: "bilibili",
                },
                {
                  label: t("youtubeMedia"),
                  value: "youtube",
                },
                {
                  label: t("direct"),
                  value: "direct",
                },
                {
                  label: t("mediagoMedia"),
                  value: "mediago",
                },
              ]}
              placeholder={t("pleaseSelectVideoType")}
            />
          </Form.Item>
          <Form.Item noStyle shouldUpdate>
            {(formInstance) => {
              const isBatch = formInstance.getFieldValue("batch");
              if (isBatch) {
                return null;
              }

              return (
                <Form.Item shouldUpdate name="name" label={t("videoName")}>
                  <Input
                    placeholder={t("pleaseEnterVideoName")}
                    onContextMenu={() =>
                      contextMenu.show([
                        { key: "copy", label: t("copy") },
                        { key: "paste", label: t("paste") },
                      ])
                    }
                  />
                </Form.Item>
              );
            }}
          </Form.Item>
          <Form.Item noStyle shouldUpdate>
            {(formInstance) => {
              if (isEdit || !formInstance.getFieldValue("batch")) {
                return null;
              }
              return (
                <Form.Item
                  label={t("videoLink")}
                  name="batchList"
                  required
                  rules={[
                    {
                      required: true,
                      message: t("pleaseEnterVideoLink"),
                    },
                    {
                      validator: (_, value) => {
                        const lines = value.split("\n");
                        for (const line of lines) {
                          const params = line.trim().split(" ");
                          if (params.length > 3) {
                            return Promise.reject(
                              new Error(t("pleaseEnterCorrectBatchList")),
                            );
                          }
                          const [url] = params;
                          if (!/^(https?):\/\/.+/.test(url)) {
                            return Promise.reject(
                              new Error(t("pleaseEnterCorrectBatchList")),
                            );
                          }
                        }
                        return Promise.resolve();
                      },
                    },
                  ]}
                >
                  <BatchUrlTextarea
                    autoFocus
                    rows={5}
                    placeholder={t("videoLikeDescription")}
                  />
                </Form.Item>
              );
            }}
          </Form.Item>
          <Form.Item noStyle shouldUpdate>
            {(formInstance) => {
              if (formInstance.getFieldValue("batch") && !isEdit) {
                return null;
              }
              return (
                <Form.Item
                  name="url"
                  label={t("videoLink")}
                  required
                  rules={[
                    {
                      required: true,
                      message: t("pleaseEnterOnlineVideoUrl"),
                    },
                    {
                      pattern: /^(file|https?):\/\/.+/,
                      message: t("pleaseEnterCorrectVideoLink"),
                    },
                  ]}
                >
                  <Input
                    placeholder={t("pleaseEnterOnlineVideoUrlOrDragM3U8Here")}
                    onDrop={(e) => {
                      const file = e.dataTransfer.files[0] as File & {
                        path: string;
                      };
                      formInstance.setFieldValue("url", `file://${file.path}`);
                      formInstance.validateFields(["url"]);
                    }}
                  />
                </Form.Item>
              );
            }}
          </Form.Item>
          <Form.Item noStyle shouldUpdate>
            {(formInstance) => {
              if (formInstance.getFieldValue("batch")) {
                return null;
              }
              return (
                <Form.Item name="folder" label={t("folder")}>
                  <AutoComplete
                    placeholder={t("pleaseInputVideoFolder")}
                    optionFilterProp="label"
                    options={folders}
                    onSearch={handleSearchFolder}
                  />
                </Form.Item>
              );
            }}
          </Form.Item>
          <Form.Item noStyle shouldUpdate>
            {(formInstance) => {
              if (
                formInstance.getFieldValue("type") !== "m3u8" &&
                formInstance.getFieldValue("type") !== "mediago" &&
                !formInstance.getFieldValue("batch")
              ) {
                return null;
              }
              return (
                <Form.Item label={t("additionalHeaders")} name="headers">
                  <TextArea
                    rows={4}
                    placeholder={t("additionalHeadersDescription")}
                    onContextMenu={() =>
                      contextMenu.show([
                        { key: "copy", label: t("copy") },
                        { key: "paste", label: t("paste") },
                      ])
                    }
                  />
                </Form.Item>
              );
            }}
          </Form.Item>
        </Form>
      </Modal>
    );
  },
);
