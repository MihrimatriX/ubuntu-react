// CodeMirror 6 setup for Text Editor: basicSetup (search/replace panel, history...) plus a language picked
// from the file extension, a theme compartment that follows Light/Dark and a prefs compartment for the
// View preferences (line numbers, current line, wrapping, right margin) — all switchable at runtime.
import { basicSetup } from "codemirror";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { openSearchPanel } from "@codemirror/search";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { oneDark } from "@codemirror/theme-one-dark";
import { extension } from "../../os/fs";

const LANGUAGES: Record<string, [string, () => Extension]> = {
  js: ["JavaScript", () => javascript()],
  jsx: ["JavaScript", () => javascript({ jsx: true })],
  ts: ["TypeScript", () => javascript({ typescript: true })],
  tsx: ["TypeScript", () => javascript({ typescript: true, jsx: true })],
  md: ["Markdown", () => markdown()],
  html: ["HTML", () => html()],
  css: ["CSS", () => css()],
  json: ["JSON", () => json()],
  py: ["Python", () => python()],
};

export const languageName = (path: string | null) => (path && LANGUAGES[extension(path)]?.[0]) || "Plain Text";

export const themeSlot = new Compartment();
export const prefsSlot = new Compartment();

export type EditorPrefs = { lineNumbers: boolean; highlightLine: boolean; wrap: boolean; rightMargin: boolean };

/** GNOME Text Editor's View preferences on top of basicSetup: hide gutters, current-line highlight, wrap, margin. */
export const prefsFor = ({ lineNumbers, highlightLine, wrap, rightMargin }: EditorPrefs): Extension => [
  wrap ? EditorView.lineWrapping : [],
  EditorView.theme({
    ...(lineNumbers ? {} : { ".cm-gutters": { display: "none" } }),
    ...(highlightLine ? {} : { ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "transparent" } }),
    ...(rightMargin && {
      ".cm-content": {
        backgroundImage:
          "linear-gradient(to right, transparent calc(80ch + 12px), var(--line) calc(80ch + 12px), var(--line) calc(80ch + 13px), transparent calc(80ch + 13px))",
      },
    }),
  }),
];
export const themeFor = (dark: boolean): Extension =>
  dark
    ? oneDark
    : EditorView.theme({
        "&": { backgroundColor: "var(--view)" },
        ".cm-gutters": { backgroundColor: "var(--window)", border: "none" },
      });

const base = EditorView.theme({
  "&": { height: "100%", fontSize: "14px" },
  ".cm-scroller": { fontFamily: '"Ubuntu Mono", monospace', lineHeight: "1.5" },
  ".cm-content": { padding: "12px 0" },
  ".cm-line": { padding: "0 12px" },
});

type Hooks = { onUpdate: (view: EditorView) => void; commands: Record<string, () => boolean> };

export function createEditor(
  parent: HTMLElement,
  text: string,
  path: string | null,
  dark: boolean,
  prefs: EditorPrefs,
  hooks: Hooks,
): EditorView {
  const language = path ? LANGUAGES[extension(path)]?.[1]() : undefined;
  return new EditorView({
    parent,
    state: EditorState.create({
      doc: text,
      extensions: [
        keymap.of([
          ...Object.entries(hooks.commands).map(([key, run]) => ({ key, run, preventDefault: true })),
          { key: "Mod-h", run: openSearchPanel },
        ]),
        basicSetup,
        base,
        themeSlot.of(themeFor(dark)),
        prefsSlot.of(prefsFor(prefs)),
        language ?? [],
        EditorView.updateListener.of(
          (update) => (update.docChanged || update.selectionSet) && hooks.onUpdate(update.view),
        ),
      ],
    }),
  });
}
