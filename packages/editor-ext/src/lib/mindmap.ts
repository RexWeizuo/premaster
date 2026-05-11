import { Node, mergeAttributes } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";

export interface MindmapAttributes {
  content: string;
  align: "left" | "center" | "right";
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    mindmap: {
      setMindmap: (attributes?: Partial<MindmapAttributes>) => ReturnType;
      setMindmapAlign: (align: "left" | "center" | "right") => ReturnType;
      updateMindmapContent: (content: string) => ReturnType;
    };
  }
}

export const Mindmap = Node.create({
  name: "mindmap",
  inline: false,
  group: "block",
  isolating: true,
  atom: true,
  defining: true,
  draggable: true,

  addOptions() {
    return {
      HTMLAttributes: {},
      view: null,
    };
  },

  addAttributes() {
    return {
      content: {
        default:
          "# New Mind Map\n## Topic 1\n- Point 1\n- Point 2\n## Topic 2\n- Point A\n- Point B",
        parseHTML: (element) => element.getAttribute("data-content"),
        renderHTML: (attributes: MindmapAttributes) => ({
          "data-content": attributes.content,
        }),
      },
      align: {
        default: "center",
        parseHTML: (element) => element.getAttribute("data-align"),
        renderHTML: (attributes: MindmapAttributes) => ({
          "data-align": attributes.align,
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: `div[data-type="${this.name}"]` }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(
        { "data-type": this.name },
        this.options.HTMLAttributes,
        HTMLAttributes,
      ),
    ];
  },

  addCommands() {
    return {
      setMindmap:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({ type: "mindmap", attrs: attrs || {} }),
      setMindmapAlign:
        (align) =>
        ({ commands }) =>
          commands.updateAttributes("mindmap", { align }),
      updateMindmapContent:
        (content) =>
        ({ commands }) =>
          commands.updateAttributes("mindmap", { content }),
    };
  },

  addNodeView() {
    this.editor.isInitialized = true;
    return ReactNodeViewRenderer(this.options.view);
  },
});
