import { NodeViewWrapper, NodeViewProps } from "@tiptap/react";
import { useRef, useState, useCallback, useEffect } from "react";
import {
  IconPencil,
  IconEraser,
  IconTrash,
  IconDeviceFloppy,
  IconEdit,
} from "@tabler/icons-react";
import { ActionIcon, Tooltip, ColorSwatch, Group, Stack, Paper } from "@mantine/core";

const PEN_COLORS = [
  "#000000", "#e11d48", "#d97706", "#ca8a04",
  "#16a34a", "#2563eb", "#9333ea", "#6b7280",
];

const PEN_WIDTHS = [2, 4, 6, 10];

export default function HandwritingView(props: NodeViewProps) {
  const { node, updateAttributes } = props;
  const { src, penColor, penWidth } = node.attrs;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [tool, setTool] = useState<"pen" | "eraser">("pen");
  const [color, setColor] = useState(penColor ?? "#000000");
  const [width, setWidth] = useState(penWidth ?? 3);
  const [hasContent, setHasContent] = useState(!!src);
  const [isEditing, setIsEditing] = useState(false);

  const getCtx = useCallback(() => canvasRef.current?.getContext("2d") ?? null, []);

  // Initialize canvas with saved drawing or blank
  useEffect(() => {
    if (!canvasRef.current || !isEditing) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (src) {
      const img = new Image();
      img.onload = () => {
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        ctx.drawImage(img, 0, 0);
        setHasContent(true);
      };
      img.src = src;
    } else {
      canvas.width = 800;
      canvas.height = 400;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      setHasContent(false);
    }
  }, [src, isEditing]);

  const getPos = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    let clientX: number, clientY: number;
    if ("touches" in e) {
      clientX = e.touches[0]?.clientX ?? 0;
      clientY = e.touches[0]?.clientY ?? 0;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  }, []);

  const startDrawing = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      const ctx = getCtx();
      if (!ctx) return;
      setIsDrawing(true);
      const pos = getPos(e);
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y);
      ctx.strokeStyle = tool === "eraser" ? "#ffffff" : color;
      ctx.lineWidth = tool === "eraser" ? width * 3 : width;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (tool === "eraser") {
        ctx.globalCompositeOperation = "source-over";
      } else {
        ctx.globalCompositeOperation = "source-over";
      }
    },
    [getCtx, getPos, tool, color, width],
  );

  const draw = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      if (!isDrawing) return;
      const ctx = getCtx();
      if (!ctx) return;
      e.preventDefault();
      const pos = getPos(e);
      ctx.lineTo(pos.x, pos.y);
      ctx.stroke();
    },
    [isDrawing, getCtx, getPos],
  );

  const stopDrawing = useCallback(() => {
    if (!isDrawing) return;
    setIsDrawing(false);
    setHasContent(true);
  }, [isDrawing]);

  const clearCanvas = useCallback(() => {
    const ctx = getCtx();
    const canvas = canvasRef.current;
    if (!ctx || !canvas) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setHasContent(false);
  }, [getCtx]);

  const saveDrawing = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL("image/png");
    updateAttributes({ src: dataUrl, penColor: color, penWidth: width });
    setIsEditing(false);
  }, [updateAttributes, color, width]);

  const startEdit = useCallback(() => {
    setIsEditing(true);
  }, []);

  if (!isEditing && src) {
    // Saved state - show the drawing
    return (
      <NodeViewWrapper>
        <Paper
          shadow="xs"
          radius="md"
          p="xs"
          withBorder
          style={{ maxWidth: "100%", display: "inline-block" }}
        >
          <img
            src={src}
            alt="handwriting"
            style={{
              maxWidth: "100%",
              borderRadius: "8px",
              cursor: "pointer",
            }}
            onClick={startEdit}
          />
          <Group gap="xs" mt="xs" justify="center">
            <Tooltip label="Edit drawing">
              <ActionIcon
                variant="light"
                size="sm"
                onClick={startEdit}
              >
                <IconEdit size={14} />
              </ActionIcon>
            </Tooltip>
          </Group>
        </Paper>
      </NodeViewWrapper>
    );
  }

  if (!isEditing && !src) {
    // New block - show placeholder
    return (
      <NodeViewWrapper>
        <Paper
          shadow="xs"
          radius="md"
          p="md"
          withBorder
          style={{ cursor: "pointer", textAlign: "center" }}
          onClick={startEdit}
        >
          <IconPencil size={24} style={{ opacity: 0.3 }} />
          <div style={{ color: "#adb5bd", fontSize: "14px", marginTop: "8px" }}>
            Click to start drawing
          </div>
        </Paper>
      </NodeViewWrapper>
    );
  }

  // Editing mode
  return (
    <NodeViewWrapper>
      <Paper shadow="sm" radius="md" withBorder>
        <Stack gap="xs" p="xs">
          {/* Toolbar */}
          <Group gap="xs" wrap="wrap">
            <Tooltip label="Pen">
              <ActionIcon
                variant={tool === "pen" ? "filled" : "light"}
                size="sm"
                color={tool === "pen" ? "blue" : "gray"}
                onClick={() => setTool("pen")}
              >
                <IconPencil size={14} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="Eraser">
              <ActionIcon
                variant={tool === "eraser" ? "filled" : "light"}
                size="sm"
                color={tool === "eraser" ? "blue" : "gray"}
                onClick={() => setTool("eraser")}
              >
                <IconEraser size={14} />
              </ActionIcon>
            </Tooltip>
            <div style={{ width: "1px", height: "20px", background: "#dee2e6" }} />
            {PEN_COLORS.map((c) => (
              <Tooltip key={c} label={c}>
                <ColorSwatch
                  color={c}
                  size={18}
                  style={{ cursor: "pointer" }}
                  onClick={() => { setColor(c); setTool("pen"); }}
                />
              </Tooltip>
            ))}
            <div style={{ width: "1px", height: "20px", background: "#dee2e6" }} />
            {PEN_WIDTHS.map((w) => (
              <Tooltip key={w} label={`${w}px`}>
                <ActionIcon
                  variant={width === w ? "filled" : "light"}
                  size="sm"
                  color={width === w ? "blue" : "gray"}
                  onClick={() => setWidth(w)}
                >
                  <div
                    style={{
                      width: Math.min(w * 2, 14),
                      height: Math.min(w * 2, 14),
                      borderRadius: "50%",
                      background: "currentColor",
                    }}
                  />
                </ActionIcon>
              </Tooltip>
            ))}
            <div style={{ flex: 1 }} />
            <Tooltip label="Clear">
              <ActionIcon
                variant="light"
                size="sm"
                color="red"
                onClick={clearCanvas}
              >
                <IconTrash size={14} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="Save">
              <ActionIcon
                variant="filled"
                size="sm"
                color="blue"
                onClick={saveDrawing}
              >
                <IconDeviceFloppy size={14} />
              </ActionIcon>
            </Tooltip>
          </Group>

          {/* Canvas */}
          <div
            ref={containerRef}
            style={{
              border: "1px solid #dee2e6",
              borderRadius: "8px",
              overflow: "hidden",
              cursor: tool === "pen" ? "crosshair" : "cell",
              touchAction: "none",
            }}
          >
            <canvas
              ref={canvasRef}
              style={{
                width: "100%",
                height: "400px",
                display: "block",
                background: "#ffffff",
              }}
              onMouseDown={startDrawing}
              onMouseMove={draw}
              onMouseUp={stopDrawing}
              onMouseLeave={stopDrawing}
              onTouchStart={startDrawing}
              onTouchMove={draw}
              onTouchEnd={stopDrawing}
            />
          </div>
        </Stack>
      </Paper>
    </NodeViewWrapper>
  );
}
