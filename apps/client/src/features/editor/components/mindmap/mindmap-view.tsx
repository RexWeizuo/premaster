import { NodeViewProps, NodeViewWrapper } from "@tiptap/react";
import { useEffect, useRef, useState, useCallback } from "react";
import { ActionIcon, Card, Text, Textarea, Group, Button } from "@mantine/core";
import { IconEdit } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import clsx from "clsx";
import type { Markmap } from "markmap-view";

export default function MindmapView(props: NodeViewProps) {
  const { t } = useTranslation();
  const { node, updateAttributes, editor, selected } = props;
  const { content, align } = node.attrs as {
    content: string;
    align: "left" | "center" | "right";
  };

  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState(content);
  const svgRef = useRef<SVGSVGElement>(null);
  const mmRef = useRef<Markmap | null>(null);

  const renderMarkmap = useCallback(async () => {
    if (!svgRef.current || isEditing || !content) return;

    try {
      const [{ Transformer: T }, { Markmap: MM }] = await Promise.all([
        import("markmap-lib"),
        import("markmap-view"),
      ]);

      const transformer = new T();
      const { root } = transformer.transform(content);
      if (!root) return;

      if (!mmRef.current) {
        mmRef.current = MM.create(svgRef.current, {
          duration: 500,
          maxWidth: 600,
          fitRatio: 1,
        }, root);
      } else {
        mmRef.current.setData(root);
        mmRef.current.fit();
      }
    } catch (err) {
      console.error("Failed to render mindmap:", err);
    }
  }, [content, isEditing]);

  useEffect(() => {
    renderMarkmap();
  }, [renderMarkmap]);

  useEffect(() => {
    return () => {
      mmRef.current?.destroy();
      mmRef.current = null;
    };
  }, []);

  const handleStartEdit = useCallback(() => {
    if (!editor.isEditable) return;
    setEditContent(content);
    setIsEditing(true);
  }, [editor.isEditable, content]);

  const handleSaveEdit = useCallback(() => {
    updateAttributes({ content: editContent });
    setIsEditing(false);
  }, [editContent, updateAttributes]);

  const handleCancelEdit = useCallback(() => {
    setEditContent(content);
    setIsEditing(false);
  }, [content]);

  return (
    <NodeViewWrapper data-drag-handle>
      <Card
        radius="md"
        p="xs"
        withBorder
        style={{ width: "100%", position: "relative" }}
        className={clsx(selected ? "ProseMirror-selectednode" : "")}
      >
        {isEditing ? (
          <div style={{ padding: "8px" }}>
            <Textarea
              value={editContent}
              onChange={(e) => setEditContent(e.currentTarget.value)}
              minRows={8}
              maxRows={20}
              autosize
              styles={{
                input: {
                  fontFamily: "monospace",
                  fontSize: "13px",
                },
              }}
            />
            <Group justify="flex-end" mt="xs" gap="xs">
              <Button
                size="compact-sm"
                variant="default"
                onClick={handleCancelEdit}
              >
                {t("Cancel")}
              </Button>
              <Button size="compact-sm" onClick={handleSaveEdit}>
                {t("Save")}
              </Button>
            </Group>
          </div>
        ) : (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              overflow: "hidden",
              justifyContent:
                align === "left"
                  ? "flex-start"
                  : align === "right"
                    ? "flex-end"
                    : "center",
            }}
          >
            {content ? (
              <div style={{ width: "100%", overflow: "auto" }}>
                <svg
                  ref={svgRef}
                  style={{ width: "100%", minHeight: "300px" }}
                />
              </div>
            ) : (
              <Text c="dimmed" size="sm">
                {t("Empty mind map")}
              </Text>
            )}
          </div>
        )}

        {editor.isEditable && !isEditing && (
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            onClick={handleStartEdit}
            style={{ position: "absolute", top: 8, right: 8 }}
          >
            <IconEdit size={16} />
          </ActionIcon>
        )}
      </Card>
    </NodeViewWrapper>
  );
}
