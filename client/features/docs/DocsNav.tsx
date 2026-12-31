import { t } from "../../i18n/i18n";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { asList, useQuery } from "../../data/api";
import { Btn, Empty, ErrorNote, IconBtn, LoadingRow, useUi, type Ui } from "../../ui/bits";
import { useWorkbench } from "../../app/context";
import { useAction } from "../projects/useAction";
import {
  reorderDocTree, sortDocItems, supportsDocVisibility, validDocItem,
  type DocFolder, type DocSearchHit, type DocSort, type DocSummary, type DocTarget, type DocVisibility,
} from "./docs";
import { DocDeleteDialog, DocMoveDialog, DocNameDialog, type DocNameForm } from "./DocsDialogs";

export function useDocsTree() {
  const { api, scopeKey, workspaceId } = useWorkbench();
  return useQuery(
    api,
    "/api/docs",
    {
      select: (data) => ({
        folders: asList<DocFolder>(data, "folders").filter((item) => validDocItem(item, workspaceId)),
        docs: asList<DocSummary>(data, "docs").filter((item) => validDocItem(item, workspaceId)),
      }),
    },
    scopeKey,
  );
}

export function DocsNav() {
  return (
    <View style={{ paddingTop: 2 }}>
      <DocsTreePanel variant="sidebar" />
    </View>
  );
}

/** 知识库树：侧栏与窄屏首页共用；所有写操作都在这里收口。 */
export function DocsTreePanel({ variant }: { variant: "sidebar" | "page" }) {
  const { scopeKey } = useWorkbench();
  return <DocsTree key={scopeKey} variant={variant} />;
}

function DocsTree({ variant }: { variant: "sidebar" | "page" }) {
  const ctx = useWorkbench();
  const { theme, compact, api, scopeKey, workspaceId, page, params, navigate } = ctx;
  const ui = useUi(theme, compact);
  const [sort, setSort] = useState<DocSort>("manual");
  const [sortOpen, setSortOpen] = useState(false);
  const { run, busy: ordering, dialog } = useAction(ui);
  const [search, setSearch] = useState("");
  const [needle, setNeedle] = useState("");
  const [offset, setOffset] = useState(0);
  const [nameForm, setNameForm] = useState<DocNameForm | null>(null);
  const [menuFor, setMenuFor] = useState<DocTarget | null>(null);
  const [moveFor, setMoveFor] = useState<DocTarget | null>(null);
  const [deleteFor, setDeleteFor] = useState<DocTarget | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setOffset(0);
      setNeedle(search.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const tree = useDocsTree();
  const hits = useQuery<DocSearchHit[]>(
    api,
    needle ? "/api/docs/search" : null,
    {
      query: { q: needle, limit: 50, offset },
      select: (data) => asList<DocSearchHit>(data, "docs").filter((item) => validDocItem(item, workspaceId)),
    },
    `${scopeKey}:${needle}:${offset}`,
  );
  const folders = tree.data?.folders ?? [];
  const docs = tree.data?.docs ?? [];
  const grouped = useMemo(() => groupTree(folders, docs, sort), [folders, docs, sort]);
  const supportsVisibility = folders.length || docs.length
    ? folders.some((folder) => folder.visibility) || docs.some((doc) => doc.visibility)
    : supportsDocVisibility(ctx.capabilities?.version);
  useEffect(() => {
    if (variant !== "page" || params.create !== "doc" || !tree.data) return;
    setNameForm({ mode: "create-doc", parentId: null, visibility: supportsVisibility ? "workspace" : undefined });
    const { create: _create, ...rest } = params;
    navigate("docs", rest);
  }, [variant, params.create, tree.data, supportsVisibility]);
  const up = menuFor && sort === "manual" ? reorderDocTree(menuFor, folders, docs, -1) : null;
  const down = menuFor && sort === "manual" ? reorderDocTree(menuFor, folders, docs, 1) : null;

  const reorder = (body: NonNullable<typeof up>, label: string) => {
    if (ordering || !menuFor) return;
    const title = menuFor.item.title || t("Docs.12");
    setMenuFor(null);
    run({
      request: { method: "POST", path: "/api/docs/reorder", body },
      confirm: { label, message: t("Docs.reorderConfirm", { a: title, b: label }) },
      success: t("Docs.96"),
    });
  };

  const startCreate = (mode: "create-doc" | "create-folder", parentId: string | null, visibility?: DocVisibility) => {
    setNameForm({ mode, parentId, visibility: visibility ?? (supportsVisibility ? "workspace" : undefined) });
  };

  const menuAction = (action: "new-doc" | "new-folder" | "rename" | "move" | "delete") => {
    if (ordering) return;
    const target = menuFor;
    setMenuFor(null);
    if (!target) return;
    const parentId = target.kind === "folder" ? target.item.id : target.item.folder_id;
    if (action === "new-doc") return startCreate("create-doc", parentId, target.item.visibility);
    if (action === "new-folder") return startCreate("create-folder", parentId, target.item.visibility);
    if (action === "rename") {
      return setNameForm({
        mode: target.kind === "doc" ? "rename-doc" : "rename-folder",
        target,
      });
    }
    if (action === "move") return setMoveFor(target);
    setDeleteFor(target);
  };

  const header = (
    <View style={{ gap: 8 }}>
      <View style={[ui.s.row, { gap: 4 }]}>
        <Text style={{ flex: 1, color: ui.c.fg, fontSize: variant === "page" ? 20 : 15, fontWeight: "600" }}>
          {t("Docs.1")}
        </Text>
        <IconBtn ui={ui} icon="ArrowUpDown" label={t("Docs.sort")} size={15} onPress={() => setSortOpen(true)} />
        {tree.data ? (
          <>
            <IconBtn ui={ui} icon="FolderPlus" label={t("Docs.3")} size={15} onPress={() => startCreate("create-folder", null)} />
            <IconBtn ui={ui} icon="Plus" label={t("Docs.2")} size={16} onPress={() => startCreate("create-doc", null)} />
          </>
        ) : null}
      </View>
      <View
        style={[
          ui.s.row,
          {
            gap: 7,
            paddingHorizontal: 9,
            borderRadius: 9,
            borderWidth: 1,
            borderColor: ui.c.border,
            backgroundColor: ui.c.surface1,
            minHeight: 34,
          },
        ]}
      >
        <Icon name="Search" size={14} color={ui.c.muted} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          accessibilityLabel={t("Docs.7")}
          maxLength={250}
          placeholder={t("Docs.7")}
          placeholderTextColor={ui.c.muted}
          style={{ flex: 1, color: ui.c.fg, fontSize: 12.5, paddingVertical: 6 }}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {search ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t("Docs.15")} onPress={() => setSearch("")}>
            <Icon name="X" size={13} color={ui.c.muted} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );

  const body = needle ? (
    <View style={{ paddingTop: 6, gap: 2 }}>
      {hits.loading && !hits.data ? <LoadingRow ui={ui} label={t("Docs.37")} /> : null}
      {hits.error ? <ErrorNote ui={ui} message={hits.error} onRetry={hits.refresh} /> : null}
      {!hits.loading && hits.data && hits.data.length === 0 ? (
        <Text style={[ui.s.tiny, { padding: 10 }]}>{t("Docs.32")}</Text>
      ) : null}
      {(!hits.loading && !hits.error && needle === search.trim() ? hits.data ?? [] : []).map((hit) => (
        <Pressable
          key={hit.id}
          accessibilityRole="button"
          accessibilityLabel={hit.title || t("Docs.12")}
          onPress={() => {
            setSearch("");
            navigate("docs", { id: hit.id });
          }}
          style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
            { paddingHorizontal: 8, paddingVertical: 6, borderRadius: 7, gap: 2 },
            hovered && { backgroundColor: ui.c.fillHover },
            pressed && ui.s.pressed,
            page === "docs" && params.id === hit.id && { backgroundColor: ui.c.fillStrong },
          ]}
        >
          <View style={[ui.s.row, { gap: 6 }]}>
            <Icon name={hit.visibility === "private" ? "Lock" : "FileText"} size={13} color={ui.c.muted} />
            <Text numberOfLines={1} style={{ flex: 1, color: ui.c.fg, fontSize: 12.5 }}>
              {hit.title || t("Docs.12")}
            </Text>
            <Text style={{ color: ui.c.faint, fontSize: 10 }}>
              {hit.match_source === "content" ? t("Docs.34") : t("Docs.33")}
            </Text>
          </View>
          {hit.matched_snippet ? (
            <Text numberOfLines={2} style={{ color: ui.c.muted, fontSize: 11, paddingLeft: 19 }}>
              {hit.matched_snippet}
            </Text>
          ) : null}
        </Pressable>
      ))}
      {offset > 0 || hits.data?.length === 50 ? (
        <View style={[ui.s.row, { gap: 4, flexWrap: "wrap" }]}>
          <Btn ui={ui} label={t("Docs.previous")} disabled={offset === 0 || hits.loading} onPress={() => setOffset(offset - 50)} />
          <Btn ui={ui} label={t("Docs.next")} disabled={hits.data?.length !== 50 || hits.loading} onPress={() => setOffset(offset + 50)} />
        </View>
      ) : null}
    </View>
  ) : tree.loading && !tree.data ? (
    <LoadingRow ui={ui} label={t("Docs.37")} />
  ) : tree.error ? (
    <View style={{ paddingTop: 8 }}>
      <ErrorNote ui={ui} message={tree.error} onRetry={tree.refresh} />
    </View>
  ) : folders.length === 0 && docs.length === 0 ? (
    variant === "page" ? (
      <Empty
        ui={ui}
        icon="FileText"
        title={t("Docs.8")}
        description={t("Docs.9")}
        action={<Btn ui={ui} label={t("Docs.2")} icon="Plus" tone="primary" onPress={() => startCreate("create-doc", null)} />}
      />
    ) : (
      <View style={{ padding: 10, gap: 4 }}>
        <Text style={ui.s.body}>{t("Docs.8")}</Text>
        <Text style={ui.s.tiny}>{t("Docs.9")}</Text>
      </View>
    )
  ) : (
    (["workspace", "private"] as const).map((scope) => (
      scope === "private" && !supportsVisibility ? null : (
        <View key={scope} style={{ gap: 2 }}>
          {supportsVisibility ? (
            <View style={[ui.s.row, { paddingHorizontal: 5, gap: 5 }]}>
              <Icon name={scope === "private" ? "Lock" : "Users"} color={ui.c.faint} size={12} />
              <Text style={[ui.s.tiny, ui.s.grow]}>{scope === "private" ? t("Docs.private") : t("Docs.workspace")}</Text>
              <IconBtn ui={ui} icon="Plus" label={t("Docs.2")} size={13} onPress={() => startCreate("create-doc", null, scope)} />
            </View>
          ) : null}
          <TreeRows ui={ui} grouped={grouped} parent={scope} depth={0} onMenu={setMenuFor} />
        </View>
      )
    ))
  );

  const content = (
    <View style={{ gap: 8, paddingTop: variant === "page" ? 2 : 0 }}>
      {header}
      {body}
    </View>
  );

  return (
    <>
      {content}
      {dialog}
      <DocNameDialog form={nameForm} onClose={() => setNameForm(null)} />
      <DocMoveDialog target={moveFor} folders={folders} onClose={() => setMoveFor(null)} />
      <DocDeleteDialog target={deleteFor} onClose={() => setDeleteFor(null)} />
      <Modal title={t("Docs.sort")} open={sortOpen} onOpenChange={setSortOpen}>
        <Modal.Content>
          {(["manual", "name", "updated", "created"] as const).map((mode) => (
            <MenuRow
              key={mode}
              ui={ui}
              label={{ manual: t("Docs.manual"), name: t("Docs.33"), updated: t("Docs.updated"), created: t("Docs.created") }[mode]}
              icon={sort === mode ? "Check" : "ArrowUpDown"}
              onPress={() => { setSort(mode); setSortOpen(false); }}
            />
          ))}
        </Modal.Content>
      </Modal>
      <Modal
        title={t("Docs.18")}
        icon={<Icon name="MoreHorizontal" size={16} color={ui.c.muted} />}
        open={Boolean(menuFor)}
        onOpenChange={(next) => {
          if (!next && !ordering) setMenuFor(null);
        }}
      >
        <Modal.Content>
          <View style={{ gap: 2 }}>
            <MenuRow
              ui={ui}
              icon="FilePlus2"
              label={menuFor?.kind === "folder" ? t("Docs.19") : t("Docs.106")}
              onPress={() => menuAction("new-doc")}
            />
            {menuFor?.kind === "folder" ? (
              <MenuRow ui={ui} icon="FolderPlus" label={t("Docs.20")} onPress={() => menuAction("new-folder")} />
            ) : null}
            <MenuRow ui={ui} icon="Pencil" label={t("Docs.4")} onPress={() => menuAction("rename")} />
            <MenuRow ui={ui} icon="FolderInput" label={menuFor?.item.visibility ? t("Docs.moveAccess") : t("Docs.5")} onPress={() => menuAction("move")} />
            {up ? <Btn ui={ui} icon="ArrowUp" label={t("Docs.up")} busy={ordering} onPress={() => reorder(up, t("Docs.up"))} /> : null}
            {down ? <Btn ui={ui} icon="ArrowDown" label={t("Docs.down")} busy={ordering} onPress={() => reorder(down, t("Docs.down"))} /> : null}
            <MenuRow ui={ui} icon="Trash2" label={t("Docs.6")} tone="danger" onPress={() => menuAction("delete")} />
          </View>
        </Modal.Content>
      </Modal>
    </>
  );
}

export function MenuRow({
  ui,
  icon,
  label,
  tone,
  onPress,
}: {
  ui: Ui;
  icon: string;
  label: string;
  tone?: "danger";
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        ui.s.menuItem,
        hovered && { backgroundColor: ui.c.fillHover },
        pressed && ui.s.pressed,
      ]}
    >
      <Icon name={icon} size={15} color={tone === "danger" ? ui.c.danger : ui.c.muted} />
      <Text style={{ flex: 1, color: tone === "danger" ? ui.c.danger : ui.c.fg, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

function groupTree(folders: DocFolder[], docs: DocSummary[], sort: DocSort) {
  const grouped = new Map<string, DocTarget[]>();
  const seen = new Set<string>();
  const add = (target: DocTarget, parent: string | null) => {
    if (seen.has(target.item.id)) return;
    seen.add(target.item.id);
    const key = parent ? `folder:${parent}` : target.item.visibility ?? "workspace";
    const children = grouped.get(key) ?? [];
    children.push(target);
    grouped.set(key, children);
  };
  for (const item of sortDocItems(folders, sort)) add({ kind: "folder", item }, item.parent_id);
  for (const item of sortDocItems(docs, sort)) add({ kind: "doc", item }, item.folder_id);
  return grouped;
}

interface TreeProps {
  ui: Ui;
  grouped: Map<string, DocTarget[]>;
  parent: string;
  depth: number;
  onMenu(target: DocTarget): void;
}

function TreeRows(props: TreeProps) {
  return (
    <View>
      {props.grouped.get(props.parent)?.map((target) => (
        <TreeRow key={target.item.id} {...props} target={target} />
      ))}
    </View>
  );
}

function TreeRow({ target, ...props }: TreeProps & { target: DocTarget }) {
  const { ui, depth, onMenu } = props;
  const { navigate, page, params } = useWorkbench();
  const [open, setOpen] = useState(true);
  const folder = target.kind === "folder";
  const { id, title } = target.item;
  const selected = page === "docs" && id === (folder ? params.folderId : params.id);
  return (
    <View>
      <View style={[ui.s.row, { minHeight: ui.compact ? 44 : 32, paddingLeft: 2 + Math.min(depth, 10) * 12, borderRadius: 7 }, selected && { backgroundColor: ui.c.fillStrong }]}>
        {folder ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={open ? t("Docs.36") : t("Docs.35")}
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen((value) => !value)}
            hitSlop={4}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              { width: ui.compact ? 32 : 20, height: ui.compact ? 40 : 28, alignItems: "center", justifyContent: "center", borderRadius: 6 },
              hovered && { backgroundColor: ui.c.fillHover },
              pressed && ui.s.pressed,
            ]}
          >
            <Icon name={open ? "ChevronDown" : "ChevronRight"} size={12} color={ui.c.faint} />
          </Pressable>
        ) : <View style={{ width: ui.compact ? 32 : 20 }} />}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={title || t("Docs.12")}
          accessibilityState={{ selected }}
          onPress={() => navigate("docs", folder ? { folderId: id } : { id })}
          style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
            { flex: 1, minWidth: 0, minHeight: ui.compact ? 40 : 32, flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 5, borderRadius: 6 },
            hovered && !selected && { backgroundColor: ui.c.fillHover },
            pressed && ui.s.pressed,
          ]}
        >
          <Icon name={folder ? open ? "FolderOpen" : "Folder" : "FileText"} size={14} color={selected ? ui.c.fg : ui.c.muted} />
          <Text numberOfLines={1} style={{ flex: 1, color: ui.c.fg, fontSize: 12.5, fontWeight: selected ? "500" : "400" }}>
            {title || t("Docs.12")}
          </Text>
        </Pressable>
        <IconBtn ui={ui} icon="MoreHorizontal" label={t("Docs.18")} size={14} onPress={() => onMenu(target)} />
      </View>
      {folder && open ? <TreeRows {...props} parent={`folder:${id}`} depth={depth + 1} /> : null}
    </View>
  );
}
