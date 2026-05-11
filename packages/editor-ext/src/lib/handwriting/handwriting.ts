import { Node, mergeAttributes } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";

export interface HandwritingOptions {
  HTMLAttributes: Record<string, any>;
  view: any;
}

export interface HandwritingAttributes {
  src?: string;
  penColor?: string;
  penWidth?: number;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    handwriting: {
      setHandwriting: (attributes?: HandwritingAttributes) => ReturnType;
      updateHandwritingSrc: (src: string) => ReturnType;
    };
  }
}

export const Handwriting = Node.create<HandwritingOptions>({
  name: "handwriting",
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
      src: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-src"),
        renderHTML: (attributes) => ({
          "data-src": attributes.src,
        }),
      },
      penColor: {
        default: "#000000",
        parseHTML: (element) => element.getAttribute("data-pen-color"),
        renderHTML: (attributes) => ({
          "data-pen-color": attributes.penColor,
        }),
      },
      penWidth: {
        default: 3,
        parseHTML: (element) => {
          const v = element.getAttribute("data-pen-width");
          return v ? parseInt(v, 10) : 3;
        },
        renderHTML: (attributes) => ({
          "data-pen-width": attributes.penWidth,
        }),
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: `div[data-type="${this.name}"]`,
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    const src = HTMLAttributes["data-src"];
    return [
      "div",
      mergeAttributes(
        { "data-type": this.name },
        this.options.HTMLAttributes,
        HTMLAttributes,
      ),
      src
        ? [
            "img",
            {
              src,
              alt: "handwriting",
              style: "max-width:100%; border-radius:8px;",
            },
          ]
        : ["div", {}, "✏️ Handwriting block"],
    ];
  },

  addCommands() {
    return {
      setHandwriting:
        (attrs?: HandwritingAttributes) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs: attrs ?? {},
          });
        },
      updateHandwritingSrc:
        (src: string) =>
        ({ commands }) =>
          commands.updateAttributes(this.name, { src }),
    };
  },

  addNodeView() {
    this.editor.isInitialized = true;
    return ReactNodeViewRenderer(this.options.view);
  },
});
