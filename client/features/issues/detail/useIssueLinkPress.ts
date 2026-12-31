import { useCallback } from "react";
import { useWorkbench } from "../../../app/context";
import { asRecord } from "../../../data/api";
import { t } from "../../../i18n/i18n";
import { isIssueUuid, issueLinkTarget, validId } from "./detail";

/** 点击评论/描述里的 Multica 工单链接时在插件内打开；其他链接返回 false 交给宿主。 */
export function useIssueLinkPress() {
  const { api, navigate, server, toast } = useWorkbench();
  return useCallback((href: string) => {
    const target = issueLinkTarget(href, {
      baseUrl: server?.baseUrl,
      official: Boolean(server?.isOfficial),
    });
    if (!target) return false;
    const open = async () => {
      let id = target;
      if (!isIssueUuid(id)) {
        const result = await api({ method: "GET", path: `/api/issues/${encodeURIComponent(id)}` });
        const data = asRecord(result.data);
        if (!result.ok || !validId(data.id)) {
          toast.error(result.error ?? t("Detail.openFailed"));
          return;
        }
        id = data.id;
      }
      navigate("issue", { id }, { full: true });
    };
    void open();
    return true;
  }, [api, navigate, server?.baseUrl, server?.isOfficial, toast]);
}
